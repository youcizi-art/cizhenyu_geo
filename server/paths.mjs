/**
 * 路径、运行环境与双模探测凭据解析（严格区分工具目录 home/ 与用户工作根 sites/）。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, '..');

export function defaultPort() {
  return Number(process.env.CIZHENYU_GEO_PORT || 20210);
}

/**
 * 计算服务端源码与前端静态产物的最新修改时间戳，用于热更新重启判定
 */
export function codeStamp() {
  const files = [join(ROOT, 'server.mjs'), join(ROOT, 'public', 'index.html')];
  const serverDir = join(ROOT, 'server');
  if (existsSync(serverDir)) {
    for (const name of readdirSync(serverDir)) {
      if (name.endsWith('.mjs')) files.push(join(serverDir, name));
    }
  }
  let latest = 0;
  for (const f of files) {
    if (existsSync(f)) latest = Math.max(latest, statSync(f).mtimeMs);
  }
  return String(Math.floor(latest));
}

export function homeDir() {
  const override = String(process.env.CIZHENYU_GEO_HOME || '').trim();
  return override ? resolve(override) : join(ROOT, 'home');
}

export function ensureHome() {
  mkdirSync(homeDir(), { recursive: true });
}

export function dbPath() {
  ensureHome();
  return join(homeDir(), 'geo.sqlite');
}

export function pidPath() {
  return join(homeDir(), 'service.pid');
}

export function portPath() {
  return join(homeDir(), 'service.port');
}

export function logPath() {
  return join(homeDir(), 'service.log');
}

export function resolveNode() {
  return process.execPath || 'node';
}

/**
 * 从 Deploy 写入的 work_root.json 读取系统根（workstage / 非安装副本开发时常需要）。
 */
function systemRootFromWorkRootState() {
  const localAppData = process.env.LOCALAPPDATA || '';
  if (!localAppData) return '';
  const stateFile = join(localAppData, 'cizhenyu_deploy', 'ops', 'work_root.json');
  if (!existsSync(stateFile)) return '';
  try {
    const parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
    const sys = String(parsed?.systemRoot || '').trim();
    if (sys && existsSync(join(sys, 'credentials'))) return resolve(sys);
  } catch {
    // ignore
  }
  return '';
}

export function resolveSystemRoot() {
  const fromEnv = String(process.env.CIZHENYU_SYSTEM_ROOT || '').trim();
  if (fromEnv) return resolve(fromEnv);
  const authDir = String(process.env.CIZHENYU_AUTH_DIR || '').trim();
  if (authDir) return resolve(authDir, '..');
  const fromState = systemRootFromWorkRootState();
  if (fromState) return fromState;
  const up2 = resolve(ROOT, '..', '..');
  if (existsSync(join(up2, 'scripts')) && existsSync(join(up2, 'credentials'))) {
    return up2;
  }
  // 常见本机系统根兜底
  for (const candidate of ['D:/.cizhenyu', 'C:/.cizhenyu']) {
    if (existsSync(join(candidate, 'credentials'))) return resolve(candidate);
  }
  return up2;
}

export function resolveCredentialsDir() {
  const fromEnv = String(process.env.CIZHENYU_AUTH_DIR || '').trim();
  if (fromEnv) return resolve(fromEnv);
  return join(resolveSystemRoot(), 'credentials');
}

export function resolveSitesRoot(sitesRootOverride = '') {
  if (sitesRootOverride && String(sitesRootOverride).trim()) {
    return resolve(String(sitesRootOverride).trim());
  }
  const envSites = String(process.env.CIZHENYU_SITES_DIR || '').trim();
  if (envSites) return resolve(envSites);
  const envWork = String(process.env.CIZHENYU_WORK_ROOT || '').trim();
  if (envWork) return join(resolve(envWork), 'sites');
  return join(resolve(resolveSystemRoot(), '..'), 'cizhenyu', 'sites');
}

/**
 * 解析多模型问答探测配置：
 * 1) 优先读取用户在工具配置表单填写的 geo_probe.json；
 * 2) 未填写或选择 auto 时，自动尝试复用本机 free-token 轮换网关 (:20188/v1)。
 */
export function resolveLlmProbeEndpoints() {
  const endpoints = [];
  const sidecarFile = join(resolveCredentialsDir(), 'geo_probe.json');
  if (existsSync(sidecarFile)) {
    try {
      const cfg = JSON.parse(readFileSync(sidecarFile, 'utf8'));
      const provider = String(cfg?.probeProvider || 'auto').trim();
      const apiKey = String(cfg?.probeApiKey || '').trim();
      const baseUrl = String(cfg?.probeBaseUrl || '').trim().replace(/\/$/, '');
      const rawModels = String(cfg?.probeModels || '').trim();
      if (provider !== 'auto' && apiKey && baseUrl) {
        const models = rawModels
          ? rawModels.split(',').map((s) => s.trim()).filter(Boolean)
          : ['gpt-4o-mini'];
        for (const model of models.slice(0, 4)) {
          endpoints.push({
            source: provider,
            engineLabel: model.includes('/') ? model.split('/').pop() : `${provider}:${model}`,
            baseUrl,
            apiKey,
            model,
          });
        }
      }
    } catch {
      // 忽略损坏的 sidecar，继续探测本机网关
    }
  }

  // 自动兼顾本机 free-token 网关
  const freeTokenCfg = join(resolveSystemRoot(), 'scripts', 'free-token', 'home', 'config.json');
  if (existsSync(freeTokenCfg)) {
    try {
      const parsed = JSON.parse(readFileSync(freeTokenCfg, 'utf8'));
      const localKey = String(parsed?.localApiKey || '').trim();
      const port = Number(parsed?.port || 20188);
      if (localKey && port > 0) {
        endpoints.push({
          source: 'free-token-gateway',
          engineLabel: 'local-ai-gateway',
          baseUrl: `http://127.0.0.1:${port}/v1`,
          apiKey: localKey,
          model: String(parsed?.defaultModel || 'auto'),
        });
      }
    } catch {
      // ignore
    }
  }

  return endpoints;
}
