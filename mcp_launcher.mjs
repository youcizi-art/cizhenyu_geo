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

const TOOLS = [
  {
    name: 'geo_project_summary',
    description: '读取指定外贸运营项目的企业可信事实档案、最新 GEO 可见性评分、AEO 技术就绪度得分与待发布内容概览。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: '项目 ID（默认 default-geo-project）' },
      },
    },
  },
  {
    name: 'geo_list_citation_gaps',
    description: '获取当前项目在 AI 搜索中的「引用空白机会池」（竞品被推荐但我方缺席的高价值买家提问词）。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: '项目 ID' },
      },
    },
  },
  {
    name: 'geo_run_tech_audit',
    description: '对指定外贸独立站执行 6 维 AEO/GEO 技术就绪度扫描，并生成标准 llms.txt 与 JSON-LD。',
    inputSchema: {
      type: 'object',
      required: ['siteUrl'],
      properties: {
        projectId: { type: 'string', description: '项目 ID' },
        siteUrl: { type: 'string', description: '独立站网址（如 https://example.com）' },
      },
    },
  },
];

async function executeTool(name, args = {}) {
  const projectId = String(args.projectId || 'default-geo-project');
  if (name === 'geo_project_summary') {
    const profile = getProjectProfile(projectId);
    const runs = listVisibilityRuns(projectId, 3);
    const audit = getLatestTechAudit(projectId);
    const prompts = listTrackingPrompts(projectId);
    const drafts = listContentDrafts(projectId);
    return {
      projectId,
      brandName: profile.brandName,
      siteUrl: profile.siteUrl,
      promptCount: prompts.length,
      latestVisibilityScore: runs[0]?.avgScore ?? null,
      latestMentionRate: runs[0]?.mentionRate ?? null,
      latestTechAuditScore: audit?.totalScore ?? null,
      draftCount: drafts.length,
    };
  }
  if (name === 'geo_list_citation_gaps') {
    const insights = buildVisibilityInsights(projectId);
    return {
      projectId,
      opportunities: insights.opportunities,
      battlecards: insights.battlecards,
    };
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
    const byteLen = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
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
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        },
      });
      return;
    }
    if (id !== undefined) {
      writeRpc({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  } catch (err) {
    if (id !== undefined) {
      writeRpc({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: String(err?.message || err) },
      });
    }
  }
}

let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length > 0) {
    const headerMatch = buffer.toString('utf8', 0, Math.min(buffer.length, 200)).match(/^Content-Length:\s*(\d+)\r\n\r\n/i);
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
        // ignore malformed frame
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
        // ignore
      }
    }
  }
});
