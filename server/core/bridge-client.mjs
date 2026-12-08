/**
 * Deploy 本机能力桥（127.0.0.1:13991）客户端封装
 * 负责读取 Deploy 真实运营项目、同步项目工件池、调用 MCP 工具及无头编排随包业务模型。
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT, resolveCredentialsDir } from './paths.mjs';

const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:13991';
const BRIDGE_FILE = '.deploy-bridge.json';

// NOTE: 记住上一次鉴权成功的凭据，避免每次请求都逐个尝试
let lastGoodAuth = null;

function readPersistedSystemRoot() {
  const candidates = [];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(join(process.env.LOCALAPPDATA, 'cizhenyu_deploy', 'ops', 'work_root.json'));
  } else if (process.platform === 'darwin') {
    candidates.push(join(homedir(), 'Library', 'Application Support', 'cizhenyu_deploy', 'ops', 'work_root.json'));
  } else {
    candidates.push(join(homedir(), '.local', 'share', 'cizhenyu_deploy', 'ops', 'work_root.json'));
  }
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      const sr = String(parsed?.systemRoot || parsed?.system_root || '').trim();
      if (sr) return resolve(sr);
    } catch {
      // 忽略损坏配置
    }
  }
  return '';
}

function bridgeFileCandidates() {
  const files = new Set();
  const addDir = (d) => {
    if (d) files.add(join(resolve(d), BRIDGE_FILE));
  };
  const authDir = String(process.env.CIZHENYU_AUTH_DIR || '').trim();
  if (authDir) addDir(authDir);
  const sysRoot = String(process.env.CIZHENYU_SYSTEM_ROOT || '').trim();
  if (sysRoot) {
    addDir(join(sysRoot, 'credentials'));
    files.add(join(resolve(sysRoot), 'agents', 'dsh_agent', 'home', '.cizhenyu', 'deploy-bridge.json'));
  }
  const persistedSys = readPersistedSystemRoot();
  if (persistedSys) {
    addDir(join(persistedSys, 'credentials'));
    files.add(join(persistedSys, 'agents', 'dsh_agent', 'home', '.cizhenyu', 'deploy-bridge.json'));
  }
  addDir(resolveCredentialsDir());
  // 工具安装在 {systemRoot}/scripts/geo 时，上两级即系统根
  addDir(resolve(ROOT, '..', '..', 'credentials'));
  return [...files];
}

/**
 * 汇总所有可用的能力桥凭据：
 * Deploy 每次重启都会生成新 Token 并重写凭据文件，而工具进程环境变量可能仍是旧值，
 * 因此优先使用最新写入的凭据文件，环境变量作为兜底。
 */
export function resolveBridgeCandidates() {
  const fromFiles = [];
  for (const file of bridgeFileCandidates()) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      const token = String(parsed?.token || '').trim();
      if (!token) continue;
      fromFiles.push({
        baseUrl: String(parsed?.baseUrl || parsed?.url || DEFAULT_BRIDGE_URL).replace(/\/$/, ''),
        token,
        mtime: statSync(file).mtimeMs,
      });
    } catch {
      // 忽略损坏的凭据文件，继续尝试其他候选
    }
  }
  fromFiles.sort((a, b) => b.mtime - a.mtime);

  const list = fromFiles.map(({ baseUrl, token }) => ({ baseUrl, token }));
  const envToken = String(process.env.CIZHENYU_DEPLOY_BRIDGE_TOKEN || '').trim();
  if (envToken) {
    list.push({
      baseUrl: String(process.env.CIZHENYU_DEPLOY_BRIDGE_URL || DEFAULT_BRIDGE_URL).replace(/\/$/, ''),
      token: envToken,
    });
  }

  const seen = new Set();
  return list.filter((c) => {
    if (seen.has(c.token)) return false;
    seen.add(c.token);
    return true;
  });
}

async function sendOnce(auth, method, path, body, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { Authorization: `Bearer ${auth.token}`, Accept: 'application/json' };
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${auth.baseUrl}${path}`, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`磁帧鱼客户端返回了无法识别的数据 (${res.status})`);
    }
    return { status: res.status, data };
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('连接磁帧鱼客户端超时，请稍后重试');
    if (String(err?.cause?.code || '').includes('ECONNREFUSED')) {
      throw new Error('磁帧鱼客户端未运行，请先打开磁帧鱼客户端');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function requestBridge(method, path, body = undefined, timeoutMs = 25000) {
  const candidates = lastGoodAuth
    ? [lastGoodAuth, ...resolveBridgeCandidates().filter((c) => c.token !== lastGoodAuth.token)]
    : resolveBridgeCandidates();
  if (!candidates.length) {
    throw new Error('未找到磁帧鱼客户端的连接凭据，请先打开磁帧鱼客户端');
  }

  for (const auth of candidates) {
    const { status, data } = await sendOnce(auth, method, path, body, timeoutMs);
    if (status === 401) {
      if (lastGoodAuth?.token === auth.token) lastGoodAuth = null;
      continue;
    }
    if (status >= 400 || data?.ok === false) {
      const mcpErrText = Array.isArray(data?.rawResult?.content)
        ? data.rawResult.content.find((c) => c?.type === 'text')?.text
        : '';
      throw new Error(data?.message || data?.error || mcpErrText || `磁帧鱼客户端请求失败 (${status})`);
    }
    lastGoodAuth = auth;
    return data;
  }
  throw new Error('磁帧鱼客户端连接凭据已过期，请重启磁帧鱼客户端后再试');
}

/**
 * 读取 Deploy 中真实的运营项目列表（同时作为连接状态探测）
 */
export async function fetchDeployProjects() {
  try {
    const data = await requestBridge('GET', '/v1/projects', undefined, 6000);
    return { connected: true, error: '', projects: Array.isArray(data?.projects) ? data.projects : [] };
  } catch (err) {
    return { connected: false, error: String(err?.message || err), projects: [] };
  }
}

/**
 * 读取 Deploy 环境摘要（CMS/CRM/CF 登录与授权态，不含凭据明文）。
 * 失败时返回 bridgeOffline，供工作台顶栏展示真实底座状态。
 */
export async function getBridgeContextSafe(projectId = '') {
  try {
    const q = projectId ? `?projectId=${encodeURIComponent(String(projectId).trim())}` : '';
    const data = await requestBridge('GET', `/v1/context${q}`, undefined, 8000);
    return {
      ok: true,
      bridgeOffline: false,
      message: '',
      workRoot: data?.workRoot || '',
      systemRoot: data?.systemRoot || '',
      sitesDir: data?.sitesDir || '',
      objectDir: data?.objectDir || '',
      cms: data?.cms || { loggedIn: false, origin: null, sites: [] },
      crm: data?.crm || { loggedIn: false, origin: null },
      cf: data?.cf || { authorized: false, accountId: null, zones: [] },
      capabilities: data?.capabilities || null,
      bizModels: Array.isArray(data?.bizModels) ? data.bizModels : [],
      project: data?.project || null,
      projectId: data?.projectId || projectId || null,
    };
  } catch (err) {
    return {
      ok: false,
      bridgeOffline: true,
      message: String(err?.message || err),
      workRoot: '',
      systemRoot: '',
      sitesDir: '',
      objectDir: '',
      cms: { loggedIn: false, origin: null, sites: [] },
      crm: { loggedIn: false, origin: null },
      cf: { authorized: false, accountId: null, zones: [] },
      capabilities: null,
      bizModels: [],
      project: null,
      projectId: projectId || null,
    };
  }
}

export async function listBridgeToolsSafe() {
  try {
    const data = await requestBridge('GET', '/v1/tools', undefined, 5000);
    return Array.isArray(data?.tools) ? data.tools : [];
  } catch {
    return [];
  }
}

export async function listBizModelsSafe() {
  try {
    const data = await requestBridge('GET', '/v1/biz-models', undefined, 8000);
    return Array.isArray(data?.models) ? data.models : [];
  } catch {
    return [];
  }
}

export async function getBizModelDetail(modelId) {
  return requestBridge('POST', '/v1/biz-models/detail', { modelId });
}

export async function listProjectArtifacts(projectId, options = {}) {
  const data = await requestBridge('POST', '/v1/projects/artifacts/list', {
    projectId,
    tag: options.tag || undefined,
    latestOnly: Boolean(options.latestOnly),
  });
  return Array.isArray(data?.artifacts) ? data.artifacts : [];
}

export async function readProjectArtifact(projectId, artifactId, jsonPointer = undefined) {
  return requestBridge('POST', '/v1/projects/artifacts/read', { projectId, artifactId, jsonPointer });
}

export async function upsertProjectArtifact(payload) {
  return requestBridge('POST', '/v1/projects/artifacts/upsert', payload);
}

function detectWindowsSystemProxy() {
  if (process.platform !== 'win32') return '';
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) return '';
  try {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    const enableOut = execFileSync('reg.exe', ['query', key, '/v', 'ProxyEnable'], { encoding: 'utf8', windowsHide: true, timeout: 2000 });
    if (!enableOut.includes('0x1')) return '';
    const srvOut = execFileSync('reg.exe', ['query', key, '/v', 'ProxyServer'], { encoding: 'utf8', windowsHide: true, timeout: 2000 });
    const line = srvOut.split(/\r?\n/).find((l) => l.includes('ProxyServer')) || '';
    const raw = (line.split('REG_SZ')[1] || '').trim();
    if (!raw) return '';
    const picked = raw.includes('=')
      ? (raw.split(';').map((s) => s.trim()).find((s) => s.startsWith('https=') || s.startsWith('http=')) || raw).replace(/^https?=/i, '').trim()
      : raw;
    return /^(?:https?|socks\d?):\/\//i.test(picked) ? picked : `http://${picked}`;
  } catch {
    return '';
  }
}

/**
 * 兜底直连本地 MCP（如 ga-mcp / google-ads / gsc）：
 * 1. 当旧版 Deploy 客户端因过早关闭 stdin 返回 -32000 Connection closed 时，保持 stdin 开启直至收到响应；
 * 2. 当旧版 Deploy 未向 Python gRPC/urllib 子进程注入 Windows 系统代理导致 503 UNAVAILABLE / SSL EOF 时，自动读取系统代理并注入。
 */
function callLocalStdioMcpFallback(toolId, mcpToolName, args, timeoutMs = 30000) {
  return new Promise((resolvePromise, rejectPromise) => {
    const sysRoot = String(process.env.CIZHENYU_SYSTEM_ROOT || '').trim() || readPersistedSystemRoot();
    if (!sysRoot) return rejectPromise(new Error('未定位到 systemRoot，无法执行本地 MCP 兜底'));
    const scriptDir = join(sysRoot, 'scripts', toolId);
    const launcher = existsSync(join(scriptDir, 'mcp_launcher.py'))
      ? join(scriptDir, 'mcp_launcher.py')
      : join(scriptDir, 'server.py');
    const venvPy = process.platform === 'win32'
      ? join(scriptDir, '.venv', 'Scripts', 'python.exe')
      : join(scriptDir, '.venv', 'bin', 'python');
    const pyBin = existsSync(venvPy) ? venvPy : 'python';
    if (!existsSync(launcher)) return rejectPromise(new Error(`未找到本地 MCP 入口：${launcher}`));

    const authDir = join(sysRoot, 'credentials');
    const sysProxy = detectWindowsSystemProxy();
    const proxyEnv = sysProxy
      ? {
          HTTP_PROXY: sysProxy,
          HTTPS_PROXY: sysProxy,
          http_proxy: sysProxy,
          https_proxy: sysProxy,
          NO_PROXY: 'localhost,127.0.0.1,::1',
          no_proxy: 'localhost,127.0.0.1,::1',
        }
      : {};
    const child = spawn(pyBin, [launcher], {
      cwd: scriptDir,
      windowsHide: true,
      env: {
        ...process.env,
        ...proxyEnv,
        PYTHONUTF8: '1',
        CIZHENYU_AUTH_DIR: authDir,
        SEOGEO_AUTH_DIR: authDir,
        GOOGLE_ADS_CONFIGURATION_FILE_PATH: existsSync(join(authDir, 'google-ads.yaml'))
          ? join(authDir, 'google-ads.yaml')
          : join(scriptDir, 'google-ads.yaml'),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let settled = false;
    let buf = '';
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.stdin?.end(); } catch { /* ignore */ }
      try { child.kill(); } catch { /* ignore */ }
      if (err) rejectPromise(err);
      else resolvePromise(val);
    };

    const timer = setTimeout(() => finish(new Error(`本地调用 ${toolId}.${mcpToolName} 超时`)), timeoutMs);
    child.on('error', (err) => finish(err));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.id === 2) {
            if (msg.error) return finish(new Error(`MCP RPC 错误: ${JSON.stringify(msg.error)}`));
            let parsedData = msg.result?.structuredContent?.result ?? msg.result?.structuredContent ?? msg.result;
            if (parsedData === msg.result && Array.isArray(msg.result?.content)) {
              const txt = msg.result.content.find((c) => c?.type === 'text')?.text;
              if (typeof txt === 'string') {
                try { parsedData = JSON.parse(txt); } catch { parsedData = txt; }
              }
            }
            return finish(null, { ok: true, data: parsedData, rawResult: msg.result });
          }
        } catch {
          // 忽略非 JSON 日志行
        }
      }
    });
    child.on('close', () => finish(new Error(`${toolId} MCP 进程已退出且未返回结果`)));

    const payload = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'cizhenyu-geo', version: '2.0.0' } } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: mcpToolName, arguments: args || {} } }),
    ].join('\n') + '\n';
    child.stdin.write(payload);
  });
}

/**
 * 调用已安装在磁帧鱼工具箱中的任意 MCP 工具（如 dataforseo / gsc / ga-mcp / google-ads / crawl4ai）
 */
export async function callMcpTool(toolId, mcpTool, args = {}, timeoutMs = 45000) {
  try {
    const res = await requestBridge(
      'POST',
      '/v1/tools/call',
      { toolId, toolName: mcpTool, mcpTool, arguments: args },
      timeoutMs,
    );
    // 兼容旧版 Deploy 桥接（历史工具内部 ok:false 时外层可能仍返回 ok:true）
    const innerErr = String(res?.data?.error || res?.error || '');
    if (res?.data?.ok === false && /UNEXPECTED_EOF_WHILE_READING|UNAVAILABLE|Handshake read failed/i.test(innerErr)) {
      return callLocalStdioMcpFallback(toolId, mcpTool, args, timeoutMs);
    }
    return res;
  } catch (err) {
    const msg = String(err?.message || '');
    if (/Connection closed|UNAVAILABLE|Handshake read failed|UNEXPECTED_EOF_WHILE_READING/i.test(msg)) {
      return callLocalStdioMcpFallback(toolId, mcpTool, args, timeoutMs);
    }
    throw err;
  }
}

export async function startBizModelRun(payload) {
  return requestBridge('POST', '/v1/biz-models/runs/start', payload, 30000);
}

export async function getBizModelRunStatus(runId, projectId, modelId) {
  return requestBridge('POST', '/v1/biz-models/runs/status', { runId, projectId, modelId });
}

export async function cancelBizModelRun(runId) {
  return requestBridge('POST', '/v1/biz-models/runs/cancel', { runId });
}

export async function readBizModelRunOutput(projectId, modelId, runId, fileName) {
  return requestBridge('POST', '/v1/biz-models/runs/output', { projectId, modelId, runId, fileName });
}

export async function approveBizModelRun(projectId, modelId, runId) {
  return requestBridge('POST', '/v1/biz-models/runs/approve', { projectId, modelId, runId });
}

/** 通用编排：读取项目某语义标签的最新工件 */
export async function getLatestArtifact(projectId, tag) {
  return requestBridge('POST', '/v1/orchestration/artifact', { projectId, tag });
}

/**
 * 通用编排：有工件则返回；否则启动业务模型。
 * @param {object} payload
 * @param {string} payload.projectId
 * @param {string} payload.tag
 * @param {string} [payload.modelId]
 * @param {Record<string,string>} [payload.inputValues]
 * @param {string[]} [payload.selectedTools]
 * @param {boolean} [payload.forceRefresh]
 */
export async function ensureArtifact(payload) {
  return requestBridge('POST', '/v1/orchestration/ensure-artifact', payload, 30000);
}

/** 通用编排：tag → 候选业务模型（不启动） */
export async function resolveTagModels(tag) {
  return requestBridge('POST', '/v1/orchestration/resolve-tag', { tag });
}

/** 工作台 Embeds：打开 CMS 登录/管理 WebView */
export async function openCmsViaBridge(payload = {}) {
  return requestBridge('POST', '/v1/context/open-cms', payload, 15000);
}

/** 工作台 Embeds：打开 CRM 登录/管理（或缺 loginUrl 时通知主窗） */
export async function openCrmViaBridge(payload = {}) {
  return requestBridge('POST', '/v1/context/open-crm', payload, 15000);
}

/** 工作台 Embeds：打开 Deploy 主窗 CF 授权弹窗 */
export async function openCfAuthViaBridge(reason = '') {
  return requestBridge(
    'POST',
    '/v1/context/open-cf-auth',
    { reason: reason || '工作台请求 Cloudflare 授权' },
    10000,
  );
}
