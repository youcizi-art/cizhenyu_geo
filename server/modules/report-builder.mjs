/**
 * 模块 01 & 08：客户可交付报告组装与导出引擎（初始诊断四件套 + 月度 GEO 运营报告）
 * 输出三份资产：JSON 工件入池 + 本地 Markdown + 自包含可打印 HTML（存于 home/projects/{pid}/reports/）。
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import { getProjectProfile, listAtomicFacts, listTrackingPrompts } from '../core/db-queries.mjs';
import {
  getLatestTechAudit,
  listAuthorityWorkOrders,
  listContentDrafts,
  saveDeliverableReport,
} from '../core/db-records.mjs';
import { projectReportsDir } from '../core/paths.mjs';
import { buildMonitorInsights, buildMonitorTrend, buildSeoGeoMatrix } from './monitor-metrics.mjs';

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderReportHtml(title, subtitle, sections) {
  const blocks = sections
    .map(
      (sec) => `<section style="margin:22px 0;padding:18px;border:1px solid #e5e7eb;border-radius:10px;background:#fff;">
        <h2 style="margin:0 0 10px;font-size:17px;color:#111827;">${escapeHtml(sec.heading)}</h2>
        ${sec.bodyHtml}
      </section>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC",sans-serif;background:#f8fafc;color:#1f2937;margin:0;padding:28px;line-height:1.6}
  .wrap{max-width:960px;margin:0 auto}
  table{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}
  th,td{border:1px solid #e5e7eb;padding:8px 10px;text-align:left}
  th{background:#f1f5f9;font-weight:600}
  .meta{font-size:13px;color:#64748b}
  .note{font-size:12px;color:#475569;background:#f8fafc;padding:10px 12px;border-left:3px solid #2563eb;margin-top:10px}
</style>
</head>
<body>
<div class="wrap">
  <h1 style="margin:0 0 6px;font-size:24px;">${escapeHtml(title)}</h1>
  <div class="meta">${escapeHtml(subtitle)}</div>
  ${blocks}
  <div class="note">数据诚实声明：本报告所有可见度指标均来自已归档的有效监测样本（失败/超时样本不计入分母）；策略建议属于 INFERENCE，不承诺任何 AI 平台固定推荐位次。</div>
</div>
</body>
</html>`;
}

/**
 * 生成初始诊断四件套报告包（诊断报告 + 机会清单 + HTML/MD 交付件）
 */
export async function buildDiagnosisDeliverable(projectId) {
  const profile = getProjectProfile(projectId);
  const insights = buildMonitorInsights(projectId);
  const audit = getLatestTechAudit(projectId);
  const prompts = listTrackingPrompts(projectId);
  const facts = listAtomicFacts(projectId);
  const now = new Date().toISOString();
  const id = `diag-${randomUUID().slice(0, 8)}`;

  const m = insights.metrics;
  const summary =
    m.validSamples > 0
      ? `基于 ${m.validSamples} 条有效样本（另 ${m.errorSamples} 条失败不计入分母）：品牌提及率 ${m.mentionRate.rate}%（95% CI ${m.mentionRate.low}%–${m.mentionRate.high}%），主动推荐率 ${m.recommendedRate.rate}%，官网引用率 ${m.citationRate.rate}%（被引页面 ${m.citedOwnPageCount} 个），发现待抢占空白机会 ${insights.opportunities.length} 个。`
      : '尚未完成有效 AI 监测采样；请先配置 DataForSEO 或联网网关并执行初轮采样。';

  const payload = {
    generatedAt: now,
    brandName: profile.brandName,
    siteUrl: profile.siteUrl,
    summary,
    metrics: m,
    byChannel: insights.byChannel,
    battlecards: insights.battlecards,
    topCitationSources: insights.citationSources.slice(0, 15),
    opportunities: insights.opportunities.slice(0, 25),
    techAudit: audit ? { totalScore: audit.totalScore, siteUrl: audit.siteUrl, dimensions: audit.dimensions } : null,
    knowledgeReadiness: { atomicFacts: facts.length, promptCount: prompts.length },
  };

  const md = [
    `# ${profile.brandName || '品牌'} — AI 搜索可见度诊断报告`,
    `> 生成时间：${now} · 官网：${profile.siteUrl || '未填写'}`,
    '',
    '## 一、核心结论',
    summary,
    '',
    '## 二、分通道表现',
    '| 通道类型 | 引擎 | 有效样本 | 提及率 | 推荐率 | 官网引用率 |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...(insights.byChannel.map((c) => `| ${c.channelType} | ${c.engine} | ${c.samples} | ${c.mentionRate}% | ${c.recommendedRate}% | ${c.citationRate}% |`)),
    '',
    '## 三、竞品声量对比',
    ...(insights.battlecards.map((b) => `- **${b.name}**${b.isOwn ? '（我方）' : ''}：提及 ${b.mentions} 次（已核实引用 ${b.verifiedMentions} 次），份额 ${b.sharePercent}%`)),
    '',
    '## 四、高频被引第三方信源（Top 10）',
    ...(insights.citationSources.slice(0, 10).map((s) => `- \`${s.domain}\` (${s.sourceType}) — 引用 ${s.citationCount} 次 · 含我方：${s.listsOwn ? '是' : '否'}`)),
    '',
    '## 五、优先夺位机会清单',
    ...(insights.opportunities.slice(0, 12).map((o, i) => `${i + 1}. **${o.promptText}** (${o.country}) — 建议：${o.recommendedAction === 'refresh_existing_page' ? `旧页改造 ${o.mappedPageUrl}` : '新建落地页'}`)),
  ].join('\n');

  const html = renderReportHtml(
    `${profile.brandName || '品牌'} — AI 搜索可见度诊断报告`,
    `生成时间：${now} · 官网：${profile.siteUrl || '未填写'}`,
    [
      { heading: '一、诊断摘要', bodyHtml: `<p>${escapeHtml(summary)}</p>` },
      {
        heading: '二、分通道指标（消费者端与 API 端分开统计）',
        bodyHtml: `<table><thead><tr><th>通道</th><th>引擎</th><th>有效样本</th><th>提及率</th><th>推荐率</th><th>官网引用率</th></tr></thead><tbody>${insights.byChannel
          .map((c) => `<tr><td>${escapeHtml(c.channelType)}</td><td>${escapeHtml(c.engine)}</td><td>${c.samples}</td><td>${c.mentionRate}%</td><td>${c.recommendedRate}%</td><td>${c.citationRate}%</td></tr>`)
          .join('')}</tbody></table>`,
      },
      {
        heading: '三、竞品占位与声量份额',
        bodyHtml: `<table><thead><tr><th>品牌/竞品</th><th>总提及</th><th>已验证引用</th><th>声量份额</th></tr></thead><tbody>${insights.battlecards
          .map((b) => `<tr><td>${escapeHtml(b.name)}${b.isOwn ? '（我方）' : ''}</td><td>${b.mentions}</td><td>${b.verifiedMentions}</td><td>${b.sharePercent}%</td></tr>`)
          .join('')}</tbody></table>`,
      },
      {
        heading: '四、优先机会清单',
        bodyHtml: `<ol>${insights.opportunities
          .slice(0, 12)
          .map((o) => `<li><strong>${escapeHtml(o.promptText)}</strong> (${escapeHtml(o.country)}) — ${escapeHtml(o.recommendedAction === 'refresh_existing_page' ? `改造现网页 ${o.mappedPageUrl}` : '新建专题页')}</li>`)
          .join('')}</ol>`,
      },
    ]
  );

  const dir = projectReportsDir(projectId);
  const htmlPath = join(dir, `${id}.html`);
  const mdPath = join(dir, `${id}.md`);
  writeFileSync(htmlPath, html, 'utf8');
  writeFileSync(mdPath, md, 'utf8');

  let artifactMode = 'local_only';
  let artifactError = '';
  try {
    await Promise.all([
      upsertProjectArtifact({ projectId, sourceId: 'geo-audit', sourceName: 'GEO Audit', outputKey: 'diagnosis', label: 'AI 搜索可见度诊断报告', fileName: 'diagnosis_report.json', format: 'json', tags: ['geo-diagnosis'], content: payload }),
      upsertProjectArtifact({ projectId, sourceId: 'geo-audit', sourceName: 'GEO Audit', outputKey: 'opportunity-list', label: 'GEO 优化机会清单', fileName: 'geo-opportunity-list.json', format: 'json', tags: ['geo-opportunity-list'], content: { generatedAt: now, items: payload.opportunities } }),
    ]);
    artifactMode = 'artifact';
  } catch (err) {
    artifactError = String(err?.message || err);
  }

  const record = saveDeliverableReport(projectId, {
    id,
    reportType: 'diagnosis',
    title: `${profile.brandName || '品牌'} AI 可见度诊断报告`,
    summary,
    payload,
    htmlPath,
    mdPath,
    artifactMode,
  });

  return { ok: true, mode: artifactMode, report: record, diagnosis: payload, html, markdown: md, artifactError };
}

/**
 * 生成月度 GEO 运营报告（整合 8 维指标 + 周趋势 + SEO×GEO 四象限 + 内容发布与外部工单进展）
 */
export async function buildMonthlyDeliverable(projectId) {
  const profile = getProjectProfile(projectId);
  const insights = buildMonitorInsights(projectId);
  const trend = buildMonitorTrend(projectId);
  const matrix = buildSeoGeoMatrix(projectId);
  const drafts = listContentDrafts(projectId);
  const workOrders = listAuthorityWorkOrders(projectId);
  const now = new Date().toISOString();
  const id = `monthly-${randomUUID().slice(0, 8)}`;

  const published = drafts.filter((d) => d.status === 'published');
  const liveOrders = workOrders.filter((w) => w.status === 'live' || w.status === 'verified_cited');
  const m = insights.metrics;
  const summary =
    m.validSamples > 0
      ? `本月累计 ${trend.runCount} 轮有效复测，最新提及率 ${m.mentionRate.rate}%（较上轮 ${trend.wow?.mentionRateDelta ?? 0} pt）、推荐率 ${m.recommendedRate.rate}%、官网引用率 ${m.citationRate.rate}%；已发布/改造 CMS 页面 ${published.length} 篇，外部权威工单上线 ${liveOrders.length} 项。`
      : '尚无有效监测批次，请先运行一轮真实 AI 监测。';

  const nextTasks = [
    ...(matrix.quadrants.highRankNoAiCite.length
      ? [{ agent: 'geo-content', priority: 1, title: `改造有 Google 排名但无 AI 引用的高潜页（${matrix.quadrants.highRankNoAiCite.length} 页）` }]
      : []),
    ...(insights.opportunities.length
      ? [{ agent: 'geo-content', priority: 2, title: `针对空白问题新建落地页：「${insights.opportunities[0].promptText.slice(0, 50)}」` }]
      : []),
    { agent: 'geo-authority', priority: 3, title: `推进 ${workOrders.filter((w) => w.status === 'pending').length} 条待执行高频被引信源工单` },
    { agent: 'geo-knowledge', priority: 4, title: '复核原子事实卡有效期与官网/CRM 事实一致性' },
    { agent: 'geo-monitor', priority: 5, title: '7 天后同条件复测固定题集，验证发布页引用提升' },
  ];

  const payload = {
    generatedAt: now,
    brandName: profile.brandName,
    summary,
    metrics: m,
    trend,
    seoGeoMatrix: matrix,
    publishedCount: published.length,
    liveWorkOrderCount: liveOrders.length,
    nextTasks,
  };

  const md = [
    `# ${profile.brandName || '品牌'} — 月度 GEO 运营报告`,
    `> 生成时间：${now}`,
    '',
    '## 一、月度总览',
    summary,
    '',
    '## 二、SEO × GEO 四象限动作建议',
    `- 有 Google 排名无 AI 引用（最快见效）：${matrix.quadrants.highRankNoAiCite.length} 页`,
    `- AI 有提及无官网引用：${matrix.quadrants.aiMentionNoOwnCite.length} 题`,
    `- 双盲区待新建：${matrix.quadrants.doubleBlindSpots.length} 题`,
    `- 已被 AI 引用保护页：${matrix.quadrants.citedAndPerforming.length} 页`,
    '',
    '## 三、下阶段优先任务队列',
    ...nextTasks.map((t) => `${t.priority}. [${t.agent}] ${t.title}`),
  ].join('\n');

  const html = renderReportHtml(
    `${profile.brandName || '品牌'} — 月度 GEO 运营报告`,
    `生成时间：${now}`,
    [
      { heading: '一、月度执行摘要', bodyHtml: `<p>${escapeHtml(summary)}</p>` },
      {
        heading: '二、SEO × GEO 联合四象限',
        bodyHtml: `<ul><li>有 Google 排名无 AI 引用：<strong>${matrix.quadrants.highRankNoAiCite.length}</strong> 页</li><li>AI 提及但无官网引用：<strong>${matrix.quadrants.aiMentionNoOwnCite.length}</strong> 题</li><li>双盲区：<strong>${matrix.quadrants.doubleBlindSpots.length}</strong> 题</li><li>已被引用保护页：<strong>${matrix.quadrants.citedAndPerforming.length}</strong> 页</li></ul>`,
      },
      {
        heading: '三、下阶段任务清单',
        bodyHtml: `<ol>${nextTasks.map((t) => `<li><strong>${escapeHtml(t.agent)}</strong>：${escapeHtml(t.title)}</li>`).join('')}</ol>`,
      },
    ]
  );

  const dir = projectReportsDir(projectId);
  const htmlPath = join(dir, `${id}.html`);
  const mdPath = join(dir, `${id}.md`);
  writeFileSync(htmlPath, html, 'utf8');
  writeFileSync(mdPath, md, 'utf8');

  let artifactMode = 'local_only';
  let artifactError = '';
  try {
    await upsertProjectArtifact({ projectId, sourceId: 'geo-monitor', sourceName: 'GEO Monitor', outputKey: 'monthly-report', label: 'GEO 月度运营报告', fileName: 'monthly_report.json', format: 'json', tags: ['geo-monthly-report'], content: payload });
    artifactMode = 'artifact';
  } catch (err) {
    artifactError = String(err?.message || err);
  }

  const record = saveDeliverableReport(projectId, {
    id,
    reportType: 'monthly',
    title: `${profile.brandName || '品牌'} GEO 月度运营报告`,
    summary,
    payload,
    htmlPath,
    mdPath,
    artifactMode,
  });

  return { ok: true, mode: artifactMode, report: record, monthlyReport: payload, html, markdown: md, artifactError };
}
