#!/usr/bin/env node
/**
 * 磁帧鱼 SEO·GEO 工作台 — stdio MCP 服务入口（供 Agent 直接查询项目 GEO 数据与执行审计）
 */
import { createInterface } from 'node:readline';
import { getProjectProfile, listAtomicFacts, listTrackingPrompts } from './server/core/db-queries.mjs';
import { getLatestTechAudit, listAuthorityWorkOrders, listContentDrafts, listMonitorRuns } from './server/core/db-records.mjs';
import { buildMonitorInsights, buildSeoGeoMatrix } from './server/modules/monitor-metrics.mjs';
import { runSiteTechAudit } from './server/modules/site-auditor.mjs';

const TOOLS = [
  {
    name: 'geo_project_summary',
    description: '读取指定项目的 GEO 核心指标（8 维指标、Prompt 数、原子事实数、草稿与外部工单概览）',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
  },
  {
    name: 'geo_list_citation_gaps',
    description: '获取指定项目在 AI 监测中的空白机会、竞品声量与 SEO×GEO 四象限归因',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
  },
  {
    name: 'geo_run_tech_audit',
    description: '对指定项目官网执行多页 AI 可读性与检索/训练爬虫矩阵审计',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, siteUrl: { type: 'string' } }, required: ['projectId'] },
  },
];

function reply(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function handleToolCall(name, args) {
  const pid = String(args?.projectId || '').trim();
  if (!pid) throw new Error('缺少 projectId');
  if (name === 'geo_project_summary') {
    const profile = getProjectProfile(pid);
    const insights = buildMonitorInsights(pid);
    return {
      projectId: pid,
      brandName: profile.brandName,
      siteUrl: profile.siteUrl,
      promptCount: listTrackingPrompts(pid).length,
      atomicFactCount: listAtomicFacts(pid).length,
      runCount: listMonitorRuns(pid, 20).length,
      draftCount: listContentDrafts(pid).length,
      workOrderCount: listAuthorityWorkOrders(pid).length,
      latestAuditScore: getLatestTechAudit(pid)?.totalScore ?? null,
      metrics: insights.metrics,
    };
  }
  if (name === 'geo_list_citation_gaps') {
    const insights = buildMonitorInsights(pid);
    return {
      opportunities: insights.opportunities.slice(0, 20),
      battlecards: insights.battlecards,
      topCitationSources: insights.citationSources.slice(0, 15),
      seoGeoMatrix: buildSeoGeoMatrix(pid),
    };
  }
  if (name === 'geo_run_tech_audit') {
    return runSiteTechAudit(pid, String(args?.siteUrl || ''));
  }
  throw new Error(`未知工具: ${name}`);
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return reply({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'cizhenyu-geo-mcp', version: '2.0.0' },
      },
    });
  }
  if (method === 'notifications/initialized' || method === 'initialized') return;
  if (method === 'tools/list') return reply({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  if (method === 'ping') return reply({ jsonrpc: '2.0', id, result: {} });
  if (method === 'tools/call') {
    try {
      const data = await handleToolCall(params?.name, params?.arguments || {});
      return reply({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data) }] } });
    } catch (err) {
      return reply({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(err?.message || err) }] } });
    }
  }
  if (id != null) reply({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
});
