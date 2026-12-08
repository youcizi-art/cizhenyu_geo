/**
 * 内嵌 Agent CLI 轻量调用器（优先级：dsh -> opencode -> 优雅降级）
 * 1. 自动从 Deploy 桥、%LOCALAPPDATA%/cizhenyu_deploy/ops/work_root.json 与相对目录定位 {systemRoot}/agents；
 * 2. 直接调用 dsh Node 入口（--profile headless --json）与 opencode.exe（shell:false，彻底避免 Windows 引号截断）；
 * 3. 严禁编造 URL：返回结果会与本次真实抓取的候选 URL 集合交叉校验。
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getBridgeContextSafe } from '../core/bridge-client.mjs';
import { ROOT } from '../core/paths.mjs';

const IS_WIN = process.platform === 'win32';

function readPersistedSystemRoot() {
  const candidates = [];
  if (IS_WIN && process.env.LOCALAPPDATA) {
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

async function resolveAgentsRoots() {
  const roots = new Set();
  const envSys = String(process.env.CIZHENYU_SYSTEM_ROOT || '').trim();
  if (envSys) roots.add(join(resolve(envSys), 'agents'));
  const persistedSys = readPersistedSystemRoot();
  if (persistedSys) roots.add(join(persistedSys, 'agents'));
  roots.add(resolve(ROOT, '..', '..', 'agents'));
  try {
    const ctx = await getBridgeContextSafe();
    if (ctx?.systemRoot) roots.add(join(resolve(ctx.systemRoot), 'agents'));
  } catch {
    // 桥离线时忽略
  }
  return [...roots].filter((d) => existsSync(d));
}

function buildDshNoMcpPatchFile(dshHome) {
  const patchSrc = join(dshHome, 'profiles', 'headless', 'cordis.patch.yml');
  if (!existsSync(patchSrc)) return '';
  try {
    const raw = readFileSync(patchSrc, 'utf8');
    const mcpIds = [...new Set([...raw.matchAll(/^\s*-\s*id:\s*(mcp-[^\s#]+)/gm)].map((m) => m[1].trim()))];
    if (!mcpIds.length) return '';
    const yaml = mcpIds.map((id) => `- id: ${id}\n  disabled: true`).join('\n') + '\n';
    const out = join(tmpdir(), `cizhenyu-dsh-nomcp-${process.pid}-${Date.now()}.yml`);
    writeFileSync(out, yaml, 'utf8');
    return out;
  } catch {
    return '';
  }
}

function findDshRunner(agentsRoots) {
  for (const root of agentsRoots) {
    const dir = join(root, 'dsh_agent');
    const home = join(dir, 'home');
    const jsEntry = join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
    if (existsSync(jsEntry)) {
      const noMcpPatch = buildDshNoMcpPatchFile(home);
      const prefixArgs = [jsEntry, '--profile', 'headless'];
      if (noMcpPatch) prefixArgs.push('--patch', noMcpPatch);
      prefixArgs.push('--json', '--approval-policy', 'never');
      return {
        engine: 'dsh',
        cmd: process.execPath,
        prefixArgs,
        env: { ...process.env, DSH_HOME: home },
        cleanup: () => {
          if (noMcpPatch && existsSync(noMcpPatch)) {
            try { unlinkSync(noMcpPatch); } catch { /* ignore */ }
          }
        },
      };
    }
  }
  return null;
}

function findOpencodeRunner(agentsRoots) {
  for (const root of agentsRoots) {
    const dir = join(root, 'opencode_agent');
    const xdgConfig = join(dir, 'home', 'config');
    const xdgCache = join(dir, 'home', 'cache');
    const candidates = IS_WIN
      ? [
          join(dir, 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe'),
          join(dir, 'bin', 'opencode.exe'),
          join(dir, 'opencode.exe'),
        ]
      : [
          join(dir, 'node_modules', '@opencode', 'cli', 'bin', 'opencode'),
          join(dir, 'node_modules', '.bin', 'opencode'),
          join(dir, 'bin', 'opencode'),
        ];
    for (const exe of candidates) {
      if (existsSync(exe)) {
        return {
          engine: 'opencode',
          cmd: exe,
          prefixArgs: ['run', '--standalone', '--format', 'json', '--auto'],
          env: { ...process.env, XDG_CONFIG_HOME: xdgConfig, XDG_CACHE_HOME: xdgCache },
        };
      }
    }
  }
  return null;
}

function runCliProcess(cmd, args, env, timeoutMs = 55000) {
  return new Promise((resolvePromise) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    };

    const child = spawn(cmd, args, {
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish({ ok: false, code: -1, stdout, stderr, error: `执行超时（>${Math.round(timeoutMs / 1000)}s）` });
    }, timeoutMs);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d) => {
      if (stdout.length < 512 * 1024) stdout += d;
    });
    child.stderr?.on('data', (d) => {
      if (stderr.length < 128 * 1024) stderr += d;
    });
    child.on('error', (err) => finish({ ok: false, code: -1, stdout, stderr, error: String(err?.message || err) }));
    child.on('close', (code) => finish({ ok: code === 0, code, stdout, stderr, error: code === 0 ? '' : stderr.trim().slice(-300) || `退出码 ${code}` }));
  });
}

function extractTextFromCliStdout(rawStdout) {
  const text = String(rawStdout || '').trim();
  if (!text) return '';
  const pieces = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (typeof obj?.part?.text === 'string') pieces.push(obj.part.text);
      else if (typeof obj?.delta === 'string') pieces.push(obj.delta);
      else if (typeof obj?.text === 'string') pieces.push(obj.text);
      else if (typeof obj?.content === 'string') pieces.push(obj.content);
      else if (typeof obj?.message?.content === 'string') pieces.push(obj.message.content);
      else if (typeof obj?.result === 'string') pieces.push(obj.result);
    } catch {
      // 忽略非 JSON 行
    }
  }
  return pieces.length ? pieces.join('\n') : text;
}

function parseJsonObjectFromText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
}

function buildClassificationPrompt(siteSummary) {
  return [
    '你是 SEO/GEO 网站信息架构师。不要调用任何工具，直接根据下方 JSON 里的真实导航与 URL 列表判断网站业务类型与页面模板代表页。',
    '只允许从 candidateUrls 里选择 URL，严禁编造新网址！',
    '可选 templateType：home, category, product, blog_index, article, about, faq_contact。',
    '只输出一个合法 JSON 对象，不要输出任何额外解释：',
    '{"siteType":"简短中文站点类型","templates":[{"templateType":"product","url":"必须来自candidateUrls","reason":"一句话判定理由"}]}',
    '',
    JSON.stringify(siteSummary),
  ].join('\n');
}

/**
 * 调用本机内嵌 Agent CLI（优先 dsh，其次 opencode）对站点模板进行复核与归类
 */
export async function classifySiteTemplatesWithAgentCli(siteSummary, validUrlSet) {
  const agentsRoots = await resolveAgentsRoots();
  const dsh = findDshRunner(agentsRoots);
  const opencode = findOpencodeRunner(agentsRoots);
  const prompt = buildClassificationPrompt(siteSummary);

  const runners = [dsh, opencode].filter(Boolean);
  if (runners.length === 0) {
    return {
      ok: false,
      engine: 'none',
      siteType: '',
      templates: [],
      reason: '未检测到本机内嵌的 dsh 或 opencode CLI，已自动降级为规则引擎识别',
    };
  }

  const errors = [];
  try {
    for (const runner of runners) {
      // dsh 的 headless profile 配置了 retryPolicy: always，未配置密钥或网络异常时会无限重试，故给 dsh 22s 快速熔断以尽快切到 opencode
      const timeoutMs = runner.engine === 'dsh' ? 22000 : 45000;
      const res = await runCliProcess(runner.cmd, [...runner.prefixArgs, prompt], runner.env, timeoutMs);
      if (!res.ok) {
        errors.push(`${runner.engine}: ${res.error || '调用失败'}`);
        continue;
      }
      const mergedText = extractTextFromCliStdout(res.stdout);
      const parsed = parseJsonObjectFromText(mergedText);
      if (!parsed || !Array.isArray(parsed.templates)) {
        errors.push(`${runner.engine}: 返回内容未包含合法 JSON 模板清单`);
        continue;
      }
      const allowedTypes = new Set(['home', 'category', 'product', 'blog_index', 'article', 'about', 'faq_contact']);
      const verified = parsed.templates
        .filter((t) => t && allowedTypes.has(String(t.templateType)) && validUrlSet.has(String(t.url || '').trim()))
        .map((t) => ({
          templateType: String(t.templateType),
          url: String(t.url).trim(),
          reason: String(t.reason || `${runner.engine} Agent 语义归类`),
        }));
      if (verified.length > 0) {
        return {
          ok: true,
          engine: runner.engine,
          siteType: String(parsed.siteType || '').trim(),
          templates: verified,
          reason: `已由 ${runner.engine} Agent 完成站点模板语义复核（确认 ${verified.length} 个代表页）`,
        };
      }
      errors.push(`${runner.engine}: 未匹配到候选池内的有效代表页`);
    }
  } finally {
    for (const r of runners) r.cleanup?.();
  }

  return {
    ok: false,
    engine: 'none',
    siteType: '',
    templates: [],
    reason: `Agent CLI 复核未生效（${errors.join('；')}），已优雅降级为规则引擎识别`,
  };
}
