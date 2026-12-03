/**
 * Deploy 本机能力桥（127.0.0.1:13991）客户端封装
 * 负责读取当前项目上下文、同步项目工件池、调用 MCP 工具及无头编排随包业务模型。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveCredentialsDir } from './paths.mjs';

/**
 * 解析能力桥连接地址与鉴权 Token（优先读取环境变量，回退读取 credentials/.deploy-bridge.json）
 */
export function resolveBridgeAuth() {
  let baseUrl = String(process.env.CIZHENYU_DEPLOY_BRIDGE_URL || '').trim();
  let token = String(process.env.CIZHENYU_DEPLOY_BRIDGE_TOKEN || '').trim();

  if (!baseUrl || !token) {
    const bridgeFile = join(resolveCredentialsDir(), '.deploy-bridge.json');
    if (existsSync(bridgeFile)) {
      try {
        const parsed = JSON.parse(readFileSync(bridgeFile, 'utf8'));
        if (!baseUrl && parsed?.url) baseUrl = String(parsed.url).trim();
        if (!token && parsed?.token) token = String(parsed.token).trim();
      } catch {
        // 忽略损坏的桥接凭据文件
      }
    }
  }

  return {
    baseUrl: (baseUrl || 'http://127.0.0.1:13991').replace(/\/$/, ''),
    token,
  };
}

async function requestBridge(method, path, body = undefined, timeoutMs = 25000) {
  const { baseUrl, token } = resolveBridgeAuth();
  if (!token) {
    throw new Error('未检测到 Deploy 能力桥鉴权令牌（请先打开磁帧鱼客户端）');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    });

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`能力桥返回非 JSON 响应 (${res.status}): ${text.slice(0, 180)}`);
    }

    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || data?.message || `能力桥请求失败 (${res.status})`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 安全探测能力桥上下文，离线时不抛异常，方便单机离线调试与降级展示
 */
export async function getContextSafe() {
  try {
    const data = await requestBridge('GET', '/v1/context', undefined, 4000);
    return { connected: true, context: data?.context || data };
  } catch (err) {
    return { connected: false, error: String(err?.message || err), context: null };
  }
}

export async function listProjectsSafe() {
  try {
    const data = await requestBridge('GET', '/v1/projects', undefined, 5000);
    return Array.isArray(data?.projects) ? data.projects : [];
  } catch {
    return [];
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

export async function listProjectArtifacts(projectId, options = {}) {
  const data = await requestBridge('POST', '/v1/projects/artifacts/list', {
    projectId,
    tag: options.tag || undefined,
    latestOnly: Boolean(options.latestOnly),
  });
  return Array.isArray(data?.artifacts) ? data.artifacts : [];
}

export async function readProjectArtifact(projectId, artifactId, jsonPointer = undefined) {
  return requestBridge('POST', '/v1/projects/artifacts/read', {
    projectId,
    artifactId,
    jsonPointer,
  });
}

export async function upsertProjectArtifact(payload) {
  return requestBridge('POST', '/v1/projects/artifacts/upsert', payload);
}

/**
 * 调用已安装在磁帧鱼工具箱中的任意 MCP 工具（如 dataforseo / firecrawl / cmsmcp）
 */
export async function callMcpTool(toolId, mcpTool, args = {}, timeoutMs = 45000) {
  return requestBridge(
    'POST',
    '/v1/tools/call',
    {
      toolId,
      mcpTool,
      arguments: args,
    },
    timeoutMs
  );
}

export async function startBizModelRun(payload) {
  return requestBridge('POST', '/v1/biz-models/runs/start', payload, 30000);
}

export async function getBizModelRunStatus(runId, projectId, modelId) {
  return requestBridge('POST', '/v1/biz-models/runs/status', {
    runId,
    projectId,
    modelId,
  });
}

export async function cancelBizModelRun(runId) {
  return requestBridge('POST', '/v1/biz-models/runs/cancel', { runId });
}

export async function readBizModelRunOutput(projectId, modelId, runId, fileName) {
  return requestBridge('POST', '/v1/biz-models/runs/output', {
    projectId,
    modelId,
    runId,
    fileName,
  });
}

export async function approveBizModelRun(projectId, modelId, runId) {
  return requestBridge('POST', '/v1/biz-models/runs/approve', {
    projectId,
    modelId,
    runId,
  });
}
