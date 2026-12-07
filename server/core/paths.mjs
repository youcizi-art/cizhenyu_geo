/**
 * 路径解析、按项目隔离的数据目录与凭据定位
 * 存储结构：home/projects/{safeProjectId}/geo.sqlite + samples/ + reports/
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, '..', '..');

export function defaultPort() {
  const n = Number(process.env.CIZHENYU_GEO_PORT || process.env.PORT || 20210);
  return Number.isFinite(n) && n > 0 ? n : 20210;
}

export function codeStamp() {
  const h = createHash('sha256');
  for (const rel of ['server.mjs', 'server/core/db.mjs', 'server/modules/monitor-engine.mjs', 'public/index.html']) {
    const p = join(ROOT, rel);
    if (existsSync(p)) h.update(readFileSync(p));
  }
  return h.digest('hex').slice(0, 12);
}

export function homeDir() {
  const env = process.env.CIZHENYU_GEO_HOME;
  return env ? resolve(env) : join(ROOT, 'home');
}

export function ensureHome() {
  const dir = homeDir();
  mkdirSync(join(dir, 'projects'), { recursive: true });
  return dir;
}

/**
 * 将 projectId 规范化为安全单段目录名，防止路径穿越
 */
export function sanitizeProjectId(projectId) {
  const raw = String(projectId || '').trim();
  if (!raw) throw new Error('缺少有效的项目 ID（projectId）');
  const safe = raw.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 80);
  if (!safe || safe === '.' || safe === '..') {
    throw new Error(`非法项目 ID：${raw}`);
  }
  return safe;
}

export function projectDir(projectId) {
  const dir = join(ensureHome(), 'projects', sanitizeProjectId(projectId));
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function projectDbPath(projectId) {
  return join(projectDir(projectId), 'geo.sqlite');
}

export function projectSamplesDir(projectId, runId = '') {
  const base = join(projectDir(projectId), 'samples');
  const dir = runId ? join(base, sanitizeProjectId(runId)) : base;
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function projectReportsDir(projectId) {
  const dir = join(projectDir(projectId), 'reports');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 列出本地已初始化数据的项目目录名（用于后台定时调度）
 */
export function listLocalProjectIds() {
  const root = join(ensureHome(), 'projects');
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((name) => {
    const full = join(root, name);
    return statSync(full).isDirectory() && existsSync(join(full, 'geo.sqlite'));
  });
}

export function pidPath() {
  return join(ensureHome(), 'service.pid');
}

export function portPath() {
  return join(ensureHome(), 'service.port');
}

export function logPath() {
  return join(ensureHome(), 'service.log');
}

export function resolveNode() {
  return process.execPath;
}

export function resolveSystemRoot() {
  const envSys = process.env.CIZHENYU_SYSTEM_ROOT;
  if (envSys) return resolve(envSys);
  const authDir = process.env.CIZHENYU_AUTH_DIR;
  if (authDir) return resolve(authDir, '..');
  const upTwo = resolve(ROOT, '..', '..');
  if (existsSync(join(upTwo, 'credentials'))) return upTwo;
  return resolve(homedir(), '.cizhenyu');
}

export function resolveCredentialsDir() {
  if (process.env.CIZHENYU_AUTH_DIR) return resolve(process.env.CIZHENYU_AUTH_DIR);
  return join(resolveSystemRoot(), 'credentials');
}

export function resolveSitesRoot(sitesRootOverride = '') {
  if (sitesRootOverride) return resolve(sitesRootOverride);
  if (process.env.CIZHENYU_SITES_DIR) return resolve(process.env.CIZHENYU_SITES_DIR);
  const workRoot = process.env.CIZHENYU_WORK_ROOT;
  if (workRoot) return join(resolve(workRoot), 'sites');
  return join(resolveSystemRoot(), 'sites');
}

function readJsonQuiet(filePath) {
  try {
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 解析用户配置的联网 AI 探测端点（Perplexity / OpenRouter 联网模型）与辅助推理网关（用于 Judge / 内容生成）
 */
export function resolveLlmProbeEndpoints() {
  const endpoints = [];
  const credDir = resolveCredentialsDir();
  const geoCfg = readJsonQuiet(join(credDir, 'geo_probe.json'));

  if (geoCfg && geoCfg.probeApiKey && geoCfg.probeBaseUrl) {
    const models = String(geoCfg.probeModels || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const provider = String(geoCfg.probeProvider || 'custom');
    for (const model of models.length ? models : ['perplexity/sonar']) {
      const grounded =
        provider === 'perplexity' ||
        /sonar|online|search/i.test(model);
      endpoints.push({
        source: 'user_config',
        provider,
        baseUrl: String(geoCfg.probeBaseUrl).replace(/\/$/, ''),
        apiKey: String(geoCfg.probeApiKey),
        model,
        grounded,
        engineLabel: `${provider}:${model}`,
      });
    }
  }

  // 本机 Free Token 网关仅作为辅助推理（内容生成/Judge），不冒充联网 AI 搜索监测通道
  const ftHome = join(resolveSystemRoot(), 'scripts', 'free-token', 'home');
  const ftCfg = readJsonQuiet(join(ftHome, 'gateway.json')) || readJsonQuiet(join(ftHome, 'config.json'));
  const ftPort = Number(ftCfg?.port || 20180);
  const ftToken = String(ftCfg?.token || ftCfg?.gatewayToken || ftCfg?.apiKey || 'cizhenyu-local');
  if (existsSync(join(ftHome, 'service.pid')) || existsSync(join(ftHome, 'gateway.json'))) {
    endpoints.push({
      source: 'free_token_gateway',
      provider: 'free-token',
      baseUrl: `http://127.0.0.1:${ftPort}/v1`,
      apiKey: ftToken,
      model: String(ftCfg?.defaultModel || 'auto'),
      grounded: false,
      engineLabel: 'local-gateway:auto',
    });
  }

  return endpoints;
}
