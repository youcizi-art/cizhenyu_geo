/**
 * Persist Agent diagnosis outputs in the same shape as rule-engine reports
 * (site_diagnosis / daily_diagnosis) so UI history, view, delete, and export stay unified.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import { saveDeliverableReport } from '../core/db-records.mjs';
import { projectReportsDir } from '../core/paths.mjs';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function asArray(v) {
  return Array.isArray(v) ? v : [];
}

function asNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asStr(v, fallback = '') {
  const s = String(v ?? '').trim();
  return s || fallback;
}

function gradeFromScore(score) {
  if (score >= 85) return { code: 'A', label: '优秀', tone: 'ok', verdict: '站点技术与 GEO 就绪度良好，可持续优化细节。' };
  if (score >= 70) return { code: 'B', label: '良好', tone: 'info', verdict: '整体可用，仍有若干待优化项影响 AI 可抽取性或 SEO 基础。' };
  if (score >= 50) return { code: 'C', label: '一般', tone: 'warn', verdict: '存在明显短板，建议优先处理 P0/P1 项后再做增长动作。' };
  return { code: 'D', label: '较差', tone: 'danger', verdict: '关键阻断项较多，需先修复可抓取性与基础结构。' };
}

function renderSiteMarkdown(report) {
  const isSite = report.mode === 'site' && Array.isArray(report.pageResults) && report.pageResults.length > 1;
  const lines = [
    `# ${isSite ? '整站' : '单页'} GEO / AIO 深度诊断报告${report.engine === 'agent' ? '（Agent）' : ''}`,
    ``,
    `- **诊断目标**：${report.evidence?.finalUrl || report.targetUrl}`,
    `- **诊断模式**：${isSite ? `整站模板批量诊断（抽检 ${report.siteSummary?.auditedPageCount || 0} 页）` : '单页快速诊断'}`,
    `- **执行引擎**：${report.engine === 'agent' ? 'Agent（工具实测）' : '规则引擎'}`,
    `- **综合评分**：**${report.totalScore} / 100**（${report.grade.label}）`,
    `- **核心结论**：${report.grade.verdict}`,
    `- **最优先动作**：${report.priorityAction}`,
    ``,
    `## 九大维度得分总览`,
    ``,
    `| 维度 | 得分 |`,
    `| --- | ---: |`,
  ];
  for (const c of report.categories || []) {
    lines.push(`| ${c.name} (${c.enName || ''}) | ${c.score} |`);
  }
  lines.push(``, `## 优先优化建议`, ``);
  for (const [idx, r] of (report.recommendations || []).entries()) {
    lines.push(`${idx + 1}. **[${r.priority}] ${r.category} · ${r.title}** — ${r.action}`);
  }
  return lines.join('\n');
}

function renderSiteHtml(report) {
  const isSite = report.mode === 'site' && Array.isArray(report.pageResults) && report.pageResults.length > 1;
  const catCards = (report.categories || [])
    .map(
      (c) => `<div class="cat"><div class="cat-head"><strong>${escapeHtml(c.name)} (${escapeHtml(c.enName || '')})</strong><span class="badge">${c.score} 分</span></div>${asArray(c.items)
        .map((i) => `<div class="row"><span>${escapeHtml(i.label)}</span><span class="st ${escapeHtml(i.status)}">${escapeHtml(i.value)}</span></div>`)
        .join('')}</div>`
    )
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>GEO 诊断报告 - ${escapeHtml(report.hostname)}</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;max-width:1040px;margin:28px auto;padding:0 20px;color:#0f172a;line-height:1.6}
.hero{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:22px 24px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;gap:20px}
.score{font-size:44px;font-weight:800;color:#2563eb;line-height:1}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.cat{border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px}
.cat-head{display:flex;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:8px;margin-bottom:8px}
.row{display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-bottom:1px dashed #f1f5f9}.badge{font-weight:700;color:#2563eb}
.st{padding:1px 8px;border-radius:999px;font-size:12px}.st.pass{background:#ecfdf5;color:#059669}.st.warn{background:#fffbeb;color:#d97706}.st.fail{background:#fef2f2;color:#dc2626}
ul{padding-left:20px}li{margin-bottom:10px}
</style></head><body>
<div class="hero"><div>
<h1 style="margin:0 0 6px;font-size:22px">${isSite ? '整站' : '单页'} GEO 诊断报告${report.engine === 'agent' ? '（Agent）' : ''}</h1>
<div style="color:#475569;font-size:13px">${escapeHtml(report.evidence?.finalUrl || report.targetUrl)} · ${escapeHtml(report.createdAt)}</div>
<p style="margin:10px 0 4px"><strong>结论：</strong>${escapeHtml(report.grade?.verdict || '')}</p>
<p style="margin:0;color:#1d4ed8"><strong>最优先动作：</strong>${escapeHtml(report.priorityAction || '')}</p>
</div><div style="text-align:center;min-width:110px"><div class="score">${report.totalScore}</div><div style="font-size:13px;color:#475569">${escapeHtml(report.grade?.label || '')}</div></div></div>
<h2>九大维度检测明细</h2><div class="grid">${catCards}</div>
<h2>优先优化建议</h2><ul>${asArray(report.recommendations)
    .map((r) => `<li><strong>[${escapeHtml(r.priority)}] ${escapeHtml(r.category)} · ${escapeHtml(r.title)}</strong><div>${escapeHtml(r.action)}</div></li>`)
    .join('')}</ul>
</body></html>`;
}

function renderDailyMarkdown(report) {
  return [
    `# GEO + SEO 日常运营诊断报告${report.engine === 'agent' ? '（Agent）' : ''}`,
    ``,
    `- **项目 / 域名**：${report.brandName || report.siteUrl} (${report.siteUrl})`,
    `- **对比周期**：近 ${report.days} 天 vs 前 ${report.days} 天`,
    `- **执行引擎**：${report.engine === 'agent' ? 'Agent（工具实测）' : '规则引擎'}`,
    `- **巡检时间**：${report.createdAt}`,
    `- **健康红绿灯**：红 ${report.summary.redCount} · 黄 ${report.summary.yellowCount} · 绿 ${report.summary.greenCount}`,
    ``,
    `## 数据源接入状态`,
    ``,
    ...asArray(report.sources).map((s) => `- **${s.name}** [${s.status}]：${s.summary}`),
    ``,
    `## 异常告警与待办`,
    ``,
    ...asArray(report.alerts).map((a, i) => `${i + 1}. **[${String(a.level).toUpperCase()}] ${a.module} · ${a.title}** — ${a.detail}`),
  ].join('\n');
}

function renderDailyHtml(report) {
  const alertRows = asArray(report.alerts)
    .map((a) => `<li class="${escapeHtml(a.level)}"><strong>[${escapeHtml(a.module)}] ${escapeHtml(a.title)}</strong><div>${escapeHtml(a.detail)}</div></li>`)
    .join('');
  const srcRows = asArray(report.sources)
    .map((s) => `<tr><td><strong>${escapeHtml(s.name)}</strong></td><td>${escapeHtml(s.status)}</td><td>${escapeHtml(s.summary)}</td></tr>`)
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>GEO+SEO 日常诊断报告</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;max-width:980px;margin:28px auto;padding:0 20px;color:#0f172a;line-height:1.6}
.bar{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 22px;margin-bottom:18px}
table{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px}th,td{border-bottom:1px solid #e2e8f0;padding:8px;text-align:left}
ul{list-style:none;padding:0}li{border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:10px;padding:10px 14px;margin-bottom:10px}
li.red{border-left-color:#dc2626;background:#fef2f2}li.yellow{border-left-color:#d97706;background:#fffbeb}li.green{border-left-color:#059669;background:#ecfdf5}
</style></head><body>
<div class="bar"><h1 style="margin:0 0 6px;font-size:21px">GEO + SEO 日常运营诊断报告（近 ${report.days} 天）${report.engine === 'agent' ? ' · Agent' : ''}</h1>
<div style="color:#64748b;font-size:13px">${escapeHtml(report.siteUrl)} · ${escapeHtml(report.createdAt)}</div>
<div style="margin-top:8px"><strong>红灯 ${report.summary.redCount}</strong> · <strong>黄灯 ${report.summary.yellowCount}</strong> · <strong>绿灯 ${report.summary.greenCount}</strong></div></div>
<h2>今日告警与待办</h2><ul>${alertRows || '<li>暂无高危异常。</li>'}</ul>
<h2>数据源状态</h2><table><thead><tr><th>数据源</th><th>状态</th><th>摘要</th></tr></thead><tbody>${srcRows}</tbody></table>
</body></html>`;
}

/**
 * Normalize Agent JSON into SiteDiagnosisReport-compatible payload.
 * Fails if core scored structure is missing (no fake success report).
 */
export function normalizeAgentSiteDiagnosis(raw, meta = {}) {
  const src = raw && typeof raw === 'object' ? raw : null;
  if (!src) throw new Error('Agent 未输出站点诊断 JSON');

  // Allow wrapping: { report: {...} } or diagnosis_report with nested site fields
  const body = src.categories ? src : src.report?.categories ? src.report : src.siteDiagnosis || src.diagnosis_report || src;
  if (!Array.isArray(body.categories) || !body.categories.length) {
    throw new Error('Agent 报告缺少 categories[]，须与规则引擎站点诊断同构');
  }
  if (body.totalScore == null && body.grade == null) {
    throw new Error('Agent 报告缺少 totalScore / grade');
  }

  const targetUrl = asStr(meta.targetUrl || body.targetUrl || body.evidence?.finalUrl, '');
  let hostname = asStr(body.hostname, '');
  if (!hostname && targetUrl) {
    try {
      hostname = new URL(targetUrl.includes('://') ? targetUrl : `https://${targetUrl}`).hostname;
    } catch {
      hostname = targetUrl;
    }
  }

  const totalScore = Math.max(0, Math.min(100, Math.round(asNum(body.totalScore, 0))));
  const grade =
    body.grade && typeof body.grade === 'object'
      ? {
          code: asStr(body.grade.code, gradeFromScore(totalScore).code),
          label: asStr(body.grade.label, gradeFromScore(totalScore).label),
          tone: asStr(body.grade.tone, gradeFromScore(totalScore).tone),
          verdict: asStr(body.grade.verdict, gradeFromScore(totalScore).verdict),
        }
      : gradeFromScore(totalScore);

  const categories = body.categories.map((c, idx) => {
    const items = asArray(c.items).map((it, j) => ({
      key: asStr(it.key, `item_${idx}_${j}`),
      label: asStr(it.label, asStr(it.title, `检查项 ${j + 1}`)),
      status: ['pass', 'warn', 'fail'].includes(it.status) ? it.status : 'warn',
      value: asStr(it.value, asStr(it.finding, '—')),
      score: asNum(it.score, 0),
      tip: asStr(it.tip, asStr(it.action, '')),
      priority: ['P0', 'P1', 'P2'].includes(it.priority) ? it.priority : 'P2',
    }));
    return {
      key: asStr(c.key, `cat_${idx}`),
      name: asStr(c.name, `维度 ${idx + 1}`),
      enName: asStr(c.enName, asStr(c.key, '')),
      weight: asNum(c.weight, 1),
      score: Math.max(0, Math.min(100, Math.round(asNum(c.score, 0)))),
      passCount: asNum(c.passCount, items.filter((i) => i.status === 'pass').length),
      warnCount: asNum(c.warnCount, items.filter((i) => i.status === 'warn').length),
      failCount: asNum(c.failCount, items.filter((i) => i.status === 'fail').length),
      items,
    };
  });

  const recommendations = asArray(body.recommendations).map((r, i) => {
    if (typeof r === 'string') {
      return {
        priority: 'P1',
        category: '综合',
        categoryKey: 'general',
        itemKey: `rec_${i}`,
        title: r.slice(0, 80),
        action: r,
        status: 'warn',
      };
    }
    return {
      priority: ['P0', 'P1', 'P2'].includes(r.priority) ? r.priority : 'P1',
      category: asStr(r.category, '综合'),
      categoryKey: asStr(r.categoryKey, 'general'),
      itemKey: asStr(r.itemKey, `rec_${i}`),
      title: asStr(r.title, `建议 ${i + 1}`),
      action: asStr(r.action, asStr(r.title, '')),
      status: ['pass', 'warn', 'fail'].includes(r.status) ? r.status : 'warn',
    };
  });

  const evidenceIn = body.evidence && typeof body.evidence === 'object' && !Array.isArray(body.evidence) ? body.evidence : {};
  const evidence = {
    targetUrl: asStr(evidenceIn.targetUrl, targetUrl),
    finalUrl: asStr(evidenceIn.finalUrl, targetUrl),
    statusCode: asNum(evidenceIn.statusCode, 0),
    ttfbMs: asNum(evidenceIn.ttfbMs, 0),
    htmlSizeKb: asNum(evidenceIn.htmlSizeKb, 0),
    effectiveWords: asNum(evidenceIn.effectiveWords, 0),
    renderedWords: evidenceIn.renderedWords ?? null,
    ssrRatio: evidenceIn.ssrRatio ?? null,
    readingMinutes: asNum(evidenceIn.readingMinutes, 0),
    h1Count: asNum(evidenceIn.h1Count, 0),
    h2Count: asNum(evidenceIn.h2Count, 0),
    title: asStr(evidenceIn.title, ''),
    description: asStr(evidenceIn.description, ''),
    h1: asStr(evidenceIn.h1, ''),
    htmlLang: asStr(evidenceIn.htmlLang, ''),
    schemaTypes: asArray(evidenceIn.schemaTypes).map(String),
    sameAsLinks: asArray(evidenceIn.sameAsLinks).map(String),
    aiDirectives: asArray(evidenceIn.aiDirectives).map(String),
    missingSchemaCount: asNum(evidenceIn.missingSchemaCount, 0),
    metaMissing: asArray(evidenceIn.metaMissing).map(String),
    robotsFound: Boolean(evidenceIn.robotsFound),
    sitemapFound: Boolean(evidenceIn.sitemapFound),
    llmsFound: Boolean(evidenceIn.llmsFound),
    ogImage: asStr(evidenceIn.ogImage, ''),
    imgCount: asNum(evidenceIn.imgCount, 0),
    tableCount: asNum(evidenceIn.tableCount, 0),
    listCount: asNum(evidenceIn.listCount, 0),
    internalLinks: asNum(evidenceIn.internalLinks, 0),
    externalLinks: asNum(evidenceIn.externalLinks, 0),
    authorityLinks: asNum(evidenceIn.authorityLinks, 0),
    socialLinks: asNum(evidenceIn.socialLinks, 0),
  };

  const mode = meta.mode === 'site' || body.mode === 'site' ? 'site' : 'single';
  const createdAt = asStr(body.createdAt, meta.createdAt || new Date().toISOString());

  return {
    ...body,
    projectId: asStr(meta.projectId || body.projectId, ''),
    mode,
    targetUrl,
    hostname: hostname || 'unknown',
    createdAt,
    durationMs: asNum(body.durationMs, asNum(meta.durationMs, 0)),
    totalScore,
    grade,
    priorityAction: asStr(body.priorityAction, recommendations[0]?.action || grade.verdict),
    strengths: asArray(body.strengths).map(String),
    gaps: asArray(body.gaps).map(String),
    funnel: asArray(body.funnel).length
      ? asArray(body.funnel)
      : categories.slice(0, 4).map((c) => ({ key: c.key, label: c.name, score: c.score, desc: `${c.passCount} 通过 / ${c.failCount} 失败` })),
    risks: asArray(body.risks),
    categories,
    recommendations,
    evidence,
    botMatrix: body.botMatrix || null,
    botProbes: asArray(body.botProbes),
    pillars: asArray(body.pillars),
    pillarScores: body.pillarScores || undefined,
    offsite: body.offsite || null,
    recommendedAssets: body.recommendedAssets || undefined,
    siteSummary: body.siteSummary || undefined,
    pageResults: asArray(body.pageResults),
    systemicIssues: asArray(body.systemicIssues),
    engine: 'agent',
    agentMeta: {
      bizRunId: meta.bizRunId || '',
      toolsUsed: asArray(meta.toolsUsed),
      limitations: asArray(body.limitations || body.agentLimitations),
    },
  };
}

export function normalizeAgentDailyDiagnosis(raw, meta = {}) {
  const src = raw && typeof raw === 'object' ? raw : null;
  if (!src) throw new Error('Agent 未输出日常诊断 JSON');
  const body = Array.isArray(src.sources) ? src : src.report?.sources ? src.report : src.dailyDiagnosis || src;

  if (!Array.isArray(body.sources) || !body.sources.length) {
    throw new Error('Agent 日常报告缺少 sources[]，须与规则引擎日常诊断同构');
  }

  const sources = body.sources.map((s, i) => ({
    id: asStr(s.id, `src_${i}`),
    name: asStr(s.name, `数据源 ${i + 1}`),
    status: ['ok', 'unconfigured', 'error', 'skipped'].includes(s.status) ? s.status : 'error',
    summary: asStr(s.summary, ''),
    data: s.data && typeof s.data === 'object' ? s.data : null,
  }));

  const alerts = asArray(body.alerts).map((a) => ({
    level: ['red', 'yellow', 'green'].includes(a.level) ? a.level : 'yellow',
    module: asStr(a.module, '综合'),
    title: asStr(a.title, '告警'),
    detail: asStr(a.detail, ''),
    actionLabel: asStr(a.actionLabel, ''),
    actionTab: asStr(a.actionTab, ''),
  }));

  const redCount = asNum(body.summary?.redCount, alerts.filter((a) => a.level === 'red').length);
  const yellowCount = asNum(body.summary?.yellowCount, alerts.filter((a) => a.level === 'yellow').length);
  const greenCount = asNum(body.summary?.greenCount, alerts.filter((a) => a.level === 'green').length);
  const connectedCount = asNum(body.summary?.connectedCount, sources.filter((s) => s.status === 'ok').length);

  return {
    projectId: asStr(meta.projectId || body.projectId, ''),
    brandName: asStr(body.brandName, asStr(meta.brandName, '')),
    siteUrl: asStr(body.siteUrl, asStr(meta.siteUrl || meta.targetUrl, '')),
    days: Number(meta.days || body.days) === 28 ? 28 : 7,
    includePaidDfs: Boolean(meta.includePaidDfs ?? body.includePaidDfs),
    createdAt: asStr(body.createdAt, meta.createdAt || new Date().toISOString()),
    durationMs: asNum(body.durationMs, asNum(meta.durationMs, 0)),
    summary: {
      redCount,
      yellowCount,
      greenCount,
      connectedCount,
      totalSources: asNum(body.summary?.totalSources, sources.length),
    },
    kpis: asArray(body.kpis).map((k, i) => ({
      key: asStr(k.key, `kpi_${i}`),
      label: asStr(k.label, `指标 ${i + 1}`),
      value: asStr(k.value, '—'),
      sub: asStr(k.sub, ''),
    })),
    alerts,
    sources,
    engine: 'agent',
    agentMeta: {
      bizRunId: meta.bizRunId || '',
      toolsUsed: asArray(meta.toolsUsed),
      limitations: asArray(body.limitations || body.agentLimitations),
    },
  };
}

export async function persistAgentSiteDiagnosis(projectId, reportPayload) {
  const reportsDir = projectReportsDir(projectId);
  const stamp = String(reportPayload.createdAt || new Date().toISOString()).replace(/[:.]/g, '-');
  const htmlPath = join(reportsDir, `site-diagnosis-${stamp}.html`);
  const mdPath = join(reportsDir, `site-diagnosis-${stamp}.md`);
  writeFileSync(htmlPath, renderSiteHtml(reportPayload), 'utf8');
  writeFileSync(mdPath, renderSiteMarkdown(reportPayload), 'utf8');

  let artifactMode = 'local_only';
  try {
    await upsertProjectArtifact({
      projectId,
      sourceId: 'geo-audit',
      sourceName: '基础诊断',
      outputKey: 'site-diagnosis',
      label: `站内 SEO·GEO 技术诊断 (${reportPayload.hostname}) · Agent`,
      fileName: 'site_diagnosis_report.json',
      format: 'json',
      tags: ['geo-diagnosis'],
      content: reportPayload,
    });
    artifactMode = 'artifact';
  } catch {
    // bridge offline ok
  }

  const isSiteReport = reportPayload.mode === 'site' && (reportPayload.pageResults?.length || 0) > 1;
  return saveDeliverableReport(projectId, {
    reportType: 'site_diagnosis',
    title: `${reportPayload.hostname} · ${isSiteReport ? '整站 GEO 深度诊断' : '单页 GEO 诊断'}（Agent）`,
    summary: isSiteReport
      ? `整站 ${reportPayload.totalScore} 分（${reportPayload.grade.label}）· Agent 工具实测 · ${reportPayload.pageResults.length} 页`
      : `综合 ${reportPayload.totalScore} 分（${reportPayload.grade.label}）· Agent 工具实测 · ${reportPayload.recommendations.length} 条建议`,
    payload: reportPayload,
    htmlPath,
    mdPath,
    artifactMode,
  });
}

export async function persistAgentDailyDiagnosis(projectId, reportPayload) {
  const reportsDir = projectReportsDir(projectId);
  const stamp = String(reportPayload.createdAt || new Date().toISOString()).replace(/[:.]/g, '-');
  const htmlPath = join(reportsDir, `daily-diagnosis-${stamp}.html`);
  const mdPath = join(reportsDir, `daily-diagnosis-${stamp}.md`);
  writeFileSync(htmlPath, renderDailyHtml(reportPayload), 'utf8');
  writeFileSync(mdPath, renderDailyMarkdown(reportPayload), 'utf8');

  return saveDeliverableReport(projectId, {
    reportType: 'daily_diagnosis',
    title: `${reportPayload.brandName || '当前项目'} · 日常运营诊断（近${reportPayload.days}天 · Agent）`,
    summary: `红灯 ${reportPayload.summary.redCount} · 黄灯 ${reportPayload.summary.yellowCount} · 已接入 ${reportPayload.summary.connectedCount}/${reportPayload.summary.totalSources} · Agent`,
    payload: reportPayload,
    htmlPath,
    mdPath,
    artifactMode: 'local_only',
  });
}
