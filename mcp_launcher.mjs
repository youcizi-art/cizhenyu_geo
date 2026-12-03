#!/usr/bin/env node
/**
 * 磁帧鱼 GEO 自动优化平台 — 轻量零依赖 stdio MCP 服务端
 * 供聊天 Agent 直接查询项目 GEO 可见性概览、引用空白机会池及触发站点 AEO 技术审计。
 */
import { runSiteTechAudit } from './server/aeo-auditor.mjs';
import {
  getLatestTechAudit,
  getProjectProfile,
  listContentDrafts,
  listTrackingPrompts,
  listVisibilityRuns,
} from './server/db.mjs';
import { buildVisibilityInsights } from './server/visibility-runner.mjs';

const PROJECT_ID_PROP = { type: 'string', description: '磁帧鱼运营项目 ID（必填）' };

const TOOLS = [
  {
    name: 'geo_project_summary',
    description: '读取指定外贸运营项目的品牌资料、最新 AI 推荐率、网站体检得分与文章概览。',
    inputSchema: { type: 'object', required: ['projectId'], properties: { projectId: PROJECT_ID_PROP } },
  },
  {
    name: 'geo_list_citation_gaps',
    description: '获取当前项目「待抢占的客户问题」（AI 推荐了竞争对手但没有推荐我方的问题）。',
    inputSchema: { type: 'object', required: ['projectId'], properties: { projectId: PROJECT_ID_PROP } },
  },
  {
    name: 'geo_run_tech_audit',
    description: '对指定外贸独立站执行网站 AI 友好度体检，并生成标准 llms.txt 与 JSON-LD。',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'siteUrl'],
      properties: {
        projectId: PROJECT_ID_PROP,
        siteUrl: { type: 'string', description: '独立站网址（如 https://example.com）' },
      },
    },
  },
];

async function executeTool(name, args = {}) {
  const projectId = String(args.projectId || '').trim();
  if (!projectId) throw new Error('缺少必填参数 projectId（磁帧鱼运营项目 ID）');
  if (name === 'geo_project_summary') {
    const profile = getProjectProfile(projectId);
    const runs = listVisibilityRuns(projectId, 3);
    const audit = getLatestTechAudit(projectId);
    return {
      projectId,
      brandName: profile.brandName,
      siteUrl: profile.siteUrl,
      promptCount: listTrackingPrompts(projectId).length,
      latestVisibilityScore: runs[0]?.avgScore ?? null,
      latestMentionRate: runs[0]?.mentionRate ?? null,
      latestTechAuditScore: audit?.totalScore ?? null,
      draftCount: listContentDrafts(projectId).length,
    };
  }
  if (name === 'geo_list_citation_gaps') {
    const insights = buildVisibilityInsights(projectId);
    return { projectId, opportunities: insights.opportunities, battlecards: insights.battlecards };
  }
  if (name === 'geo_run_tech_audit') {
    return runSiteTechAudit(projectId, String(args.siteUrl || ''));
  }
  throw new Error(`未知的 MCP 工具: ${name}`);
}

let useHeaderFraming = false;

function writeRpc(msg) {
  const json = JSON.stringify(msg);
  if (useHeaderFraming) {
    process.stdout.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function handleRequest(req) {
  if (!req || typeof req !== 'object') return;
  const { id, method, params } = req;
  if (method === 'notifications/initialized') return;

  try {
    if (method === 'initialize') {
      writeRpc({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'cizhenyu-geo-mcp', version: '1.0.0' },
        },
      });
      return;
    }
    if (method === 'tools/list') {
      writeRpc({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }
    if (method === 'tools/call') {
      const data = await executeTool(params?.name, params?.arguments || {});
      writeRpc({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] },
      });
      return;
    }
    if (id !== undefined) {
      writeRpc({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      writeRpc({ jsonrpc: '2.0', id, error: { code: -32000, message: String(err?.message || err) } });
    }
  }
}

let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length > 0) {
    const head = buffer.toString('utf8', 0, Math.min(buffer.length, 200));
    const headerMatch = head.match(/^Content-Length:\s*(\d+)\r\n\r\n/i);
    if (headerMatch) {
      useHeaderFraming = true;
      const headerByteLen = Buffer.byteLength(headerMatch[0], 'utf8');
      const bodyLen = Number.parseInt(headerMatch[1], 10);
      if (buffer.length < headerByteLen + bodyLen) break;
      const rawJson = buffer.subarray(headerByteLen, headerByteLen + bodyLen).toString('utf8');
      buffer = buffer.subarray(headerByteLen + bodyLen);
      try {
        handleRequest(JSON.parse(rawJson));
      } catch {
        // 忽略格式错误的帧
      }
    } else {
      const nlIndex = buffer.indexOf(0x0a);
      if (nlIndex === -1) break;
      const line = buffer.subarray(0, nlIndex).toString('utf8').trim();
      buffer = buffer.subarray(nlIndex + 1);
      if (!line) continue;
      try {
        handleRequest(JSON.parse(line));
      } catch {
        // 忽略非 JSON 行
      }
    }
  }
});
