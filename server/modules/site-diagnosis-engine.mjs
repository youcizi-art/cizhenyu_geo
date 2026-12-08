/**
 * 模块 01：一站式真实站点 GEO/AIO 诊断引擎（支持整站模板批量诊断 + 单页快速诊断）
 * 全程 100% 真实网络探测，不调用第三方竞品诊断站，通过 SSE 实时播报每一页与每个步骤的真实进度。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import { getProjectProfile, saveProjectProfile } from '../core/db-queries.mjs';
import { listOwnedPages, saveDeliverableReport, saveTechAudit } from '../core/db-records.mjs';
import { projectReportsDir } from '../core/paths.mjs';
import { analyzeSiteDiagnosis } from './diagnosis-analyzers.mjs';
import { buildRecommendedSiteAssets, evaluateSinglePageHtml } from './site-auditor.mjs';
import { aggregateWholeSiteDiagnosis } from './site-diagnosis-aggregator.mjs';
import { discoverSiteTemplates } from './site-template-discovery.mjs';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeTargetUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('请输入要诊断的网站网址（例如 https://example.com）');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withProto);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('仅支持 http:// 或 https:// 网址');
  return { origin: u.origin, homepage: u.href, hostname: u.hostname };
}

async function fetchRealResource(url, ua = 'Mozilla/5.0 (compatible; CizhenyuGEODiagnosis/2.0)', timeoutMs = 12000) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': ua,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    const ttfbMs = Math.round(performance.now() - started);
    const text = await res.text();
    const headers = {};
    res.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    return { ok: res.ok, status: res.status, finalUrl: res.url || url, ttfbMs, headers, text, error: '' };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      ttfbMs: Math.round(performance.now() - started),
      headers: {},
      text: '',
      error: String(err?.name === 'AbortError' ? '请求超时' : err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runWorker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, runWorker));
  return results;
}

function renderDiagnosisMarkdown(report) {
  const isSite = report.mode === 'site' && Array.isArray(report.pageResults) && report.pageResults.length > 1;
  const lines = [
    `# ${isSite ? '整站' : '单页'} GEO / AIO 深度诊断报告`,
    ``,
    `- **诊断目标**：${report.evidence.finalUrl || report.targetUrl}`,
    `- **诊断模式**：${isSite ? `整站模板批量诊断（抽检 ${report.siteSummary.auditedPageCount} 页 / 发现 ${report.siteSummary.totalDiscovered} 页）` : '单页快速诊断'}`,
    `- **综合评分**：**${report.totalScore} / 100**（${report.grade.label}）`,
    `- **核心结论**：${report.grade.verdict}`,
    `- **最优先动作**：${report.priorityAction}`,
    ``,
  ];

  if (isSite) {
    lines.push(`## 一、整站模板抽检矩阵`, ``, `| 模板类型 | 网址 | 状态/TTFB | 得分 | 主要缺口 |`, `| --- | --- | --- | ---: | --- |`);
    for (const p of report.pageResults) {
      lines.push(`| ${p.templateLabel} | ${p.url} | HTTP ${p.statusCode} · ${p.ttfbMs}ms | ${p.totalScore} | ${p.topGap} |`);
    }
    lines.push(``);
    if (report.systemicIssues?.length) {
      lines.push(`## 二、全站模板级共性缺陷（改 1 次全站生效）`, ``);
      report.systemicIssues.forEach((s, idx) => {
        lines.push(`${idx + 1}. **[${s.priority}] ${s.category} · ${s.label}**（影响 ${s.affectedCount}/${s.totalPages} 页，${s.affectedPercent}%）— ${s.action}`);
      });
      lines.push(``);
    }
  }

  lines.push(`## ${isSite ? '三' : '一'}、九大维度得分总览`, ``, `| 维度 | 得分 |`, `| --- | ---: |`);
  report.categories.forEach((c) => lines.push(`| ${c.name} (${c.enName}) | ${c.score} |`));
  lines.push(``, `## ${isSite ? '四' : '二'}、优先优化建议`, ``);
  report.recommendations.forEach((r, idx) => lines.push(`${idx + 1}. **[${r.priority}] ${r.category} · ${r.title}** — ${r.action}`));
  return lines.join('\n');
}

function renderDiagnosisHtml(report) {
  const isSite = report.mode === 'site' && Array.isArray(report.pageResults) && report.pageResults.length > 1;
  const pageTable = isSite
    ? `<h2>一、整站模板抽检矩阵（实测 ${report.pageResults.length} 页）</h2>
       <table><thead><tr><th>模板类型</th><th>网址</th><th>状态 / TTFB</th><th>得分</th><th>主要缺口</th></tr></thead>
       <tbody>${report.pageResults
         .map(
           (p) =>
             `<tr><td><strong>${escapeHtml(p.templateLabel)}</strong></td><td>${escapeHtml(p.url)}</td><td>HTTP ${p.statusCode} · ${p.ttfbMs}ms</td><td><strong>${p.totalScore}</strong></td><td>${escapeHtml(p.topGap)}</td></tr>`
         )
         .join('')}</tbody></table>`
    : '';

  const systemicHtml =
    isSite && report.systemicIssues?.length
      ? `<h2>二、全站模板级共性缺陷（改 1 次模板全站生效）</h2><ul>${report.systemicIssues
          .map(
            (s) =>
              `<li><strong>[${escapeHtml(s.priority)}] ${escapeHtml(s.category)} · ${escapeHtml(s.label)}</strong>（影响 ${s.affectedCount}/${s.totalPages} 页）<div>${escapeHtml(s.action)}</div></li>`
          )
          .join('')}</ul>`
      : '';

  const catCards = report.categories
    .map(
      (c) => `<div class="cat"><div class="cat-head"><strong>${escapeHtml(c.name)} (${escapeHtml(c.enName)})</strong><span class="badge">${c.score} 分</span></div>${c.items
        .map((i) => `<div class="row"><span>${escapeHtml(i.label)}</span><span class="st ${escapeHtml(i.status)}">${escapeHtml(i.value)}</span></div>`)
        .join('')}</div>`
    )
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>GEO 诊断报告 - ${escapeHtml(report.hostname)}</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;max-width:1040px;margin:28px auto;padding:0 20px;color:#0f172a;line-height:1.6}
.hero{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:22px 24px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;gap:20px}
.score{font-size:44px;font-weight:800;color:#2563eb;line-height:1}table{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px}
th,td{border-bottom:1px solid #e2e8f0;padding:8px;text-align:left}th{background:#f8fafc;color:#475569}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.cat{border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px}
.cat-head{display:flex;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:8px;margin-bottom:8px}
.row{display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-bottom:1px dashed #f1f5f9}.badge{font-weight:700;color:#2563eb}
.st{padding:1px 8px;border-radius:999px;font-size:12px}.st.pass{background:#ecfdf5;color:#059669}.st.warn{background:#fffbeb;color:#d97706}.st.fail{background:#fef2f2;color:#dc2626}
ul{padding-left:20px}li{margin-bottom:10px}
</style></head><body>
<div class="hero">
  <div>
    <h1 style="margin:0 0 6px;font-size:22px">${isSite ? '整站' : '单页'} GEO / AIO 深度诊断报告</h1>
    <div style="color:#475569;font-size:13px">${escapeHtml(report.evidence.finalUrl || report.targetUrl)} · 生成于 ${escapeHtml(report.createdAt)}</div>
    <p style="margin:10px 0 4px"><strong>结论：</strong>${escapeHtml(report.grade.verdict)}</p>
    <p style="margin:0;color:#1d4ed8"><strong>最优先动作：</strong>${escapeHtml(report.priorityAction)}</p>
  </div>
  <div style="text-align:center;min-width:110px"><div class="score">${report.totalScore}</div><div style="font-size:13px;color:#475569">${escapeHtml(report.grade.label)}</div></div>
</div>
${pageTable}${systemicHtml}
<h2>九大维度检测明细</h2><div class="grid">${catCards}</div>
<h2>优先优化建议</h2><ul>${report.recommendations.map((r) => `<li><strong>[${escapeHtml(r.priority)}] ${escapeHtml(r.category)} · ${escapeHtml(r.title)}</strong><div>${escapeHtml(r.action)}</div></li>`).join('')}</ul>
</body></html>`;
}

/**
 * 执行一站式真实 GEO 站点诊断（支持 mode='site' 整站模板批量诊断 与 mode='single' 单页快速诊断）
 */
export async function runLiveSiteDiagnosis(projectId, rawUrl = '', onProgress = () => {}, options = {}) {
  const mode = options.mode === 'single' ? 'single' : 'site';
  const forceAgent = Boolean(options.forceAgent);
  const maxPages = Math.max(2, Math.min(12, Number(options.maxPages || 8)));
  const startedAt = performance.now();
  const profile = getProjectProfile(projectId);
  const { origin, homepage, hostname } = normalizeTargetUrl(rawUrl || profile.siteUrl);

  const emit = (stage, percent, message, detail = '', status = 'running') => {
    try {
      onProgress({ stage, percent, message, detail, status, elapsedMs: Math.round(performance.now() - startedAt) });
    } catch {
      // 忽略断开连接
    }
  };

  emit('connect', 6, `正在连接目标站点 ${hostname}`, homepage, 'running');

  const home = await fetchRealResource(homepage);
  if (!home.ok && home.status === 0) {
    emit('fetch', 18, `无法连接目标站点 ${hostname}`, home.error || '网络超时或域名不可达', 'fail');
    throw new Error(`无法访问 ${homepage}：${home.error || '请检查网址是否正确或网络是否通畅'}`);
  }
  const htmlKb = Number((Buffer.byteLength(home.text || '', 'utf8') / 1024).toFixed(1));
  emit('fetch', 16, `已获取首页源码（HTTP ${home.status} · ${home.ttfbMs}ms）`, `HTML ${htmlKb} KB · 落点 ${home.finalUrl}`, home.ok ? 'done' : 'warn');

  let probeDone = 0;
  const bumpProbe = (msg, detail, status) => {
    probeDone += 1;
    emit('crawl_files', 16 + probeDone * 4, msg, detail, status);
  };

  const [robots, sitemap, llms, oaiBot] = await Promise.all([
    fetchRealResource(`${origin}/robots.txt`, undefined, 8000).then((r) => {
      bumpProbe(r.ok ? '已解析 robots.txt 爬虫规则' : `未发现 robots.txt（HTTP ${r.status || '超时'}）`, `${origin}/robots.txt`, r.ok ? 'done' : 'warn');
      return r;
    }),
    fetchRealResource(`${origin}/sitemap.xml`, undefined, 8000).then((r) => {
      const valid = r.ok && /<(?:urlset|sitemapindex)\b/i.test(r.text);
      bumpProbe(valid ? '已检测到有效 XML 站点地图' : '未检测到标准 sitemap.xml', `${origin}/sitemap.xml`, valid ? 'done' : 'warn');
      return r;
    }),
    fetchRealResource(`${origin}/llms.txt`, undefined, 6000).then((r) => {
      const valid = r.ok && r.text.trim().length > 30;
      bumpProbe(valid ? '已检测到 AI 导航文件 llms.txt' : '未配置 llms.txt（可选加分项）', `${origin}/llms.txt`, valid ? 'done' : 'info');
      return r;
    }),
    fetchRealResource(homepage, 'OAI-SearchBot/1.0 (+https://openai.com/searchbot)', 8000).then((r) => {
      const blocked = r.status === 403 || r.status === 429 || /cf-challenge|turnstile/i.test(r.text);
      bumpProbe(blocked ? `模拟 AI 检索爬虫触发防火墙拦截（HTTP ${r.status}）` : `模拟 AI 检索爬虫访问放行（HTTP ${r.status || 200}）`, 'OAI-SearchBot/1.0', blocked ? 'fail' : 'done');
      return r;
    }),
  ]);

  const homeAnalysis = analyzeSiteDiagnosis({ homepage, origin, home, robots, sitemap, llms, oaiBot });
  const createdAt = new Date().toISOString();
  let reportPayload;

  if (mode === 'single') {
    emit('analyze', 84, `已完成单页九大维度深度解析（综合 ${homeAnalysis.totalScore} 分）`, `识别 ${homeAnalysis.evidence.schemaTypes.length} 类 Schema`, 'done');
    reportPayload = {
      projectId,
      mode: 'single',
      targetUrl: homepage,
      hostname,
      createdAt,
      durationMs: Math.round(performance.now() - startedAt),
      ...homeAnalysis,
    };
  } else {
    const cmsPages = listOwnedPages(projectId);
    const discovery = await discoverSiteTemplates({
      homepage,
      finalUrl: home.finalUrl,
      homeHtml: home.text,
      sitemapText: sitemap.ok ? sitemap.text : '',
      cmsPages,
      fetchQuiet: fetchRealResource,
      maxPages,
      forceAgent,
      onProgress: emit,
    });

    const otherTargets = discovery.selectedPages.filter((p) => p.templateType !== 'home');
    const homeMeta = discovery.selectedPages.find((p) => p.templateType === 'home') || {
      url: home.finalUrl || homepage,
      templateType: 'home',
      templateLabel: '首页',
      source: 'rule',
      confidence: 'high',
      reason: '站点首页入口',
    };

    const pageEntries = [{ meta: homeMeta, analysis: homeAnalysis }];
    if (otherTargets.length > 0) {
      let finished = 0;
      const batchEntries = await runWithConcurrency(otherTargets, 3, async (target) => {
        const res = await fetchRealResource(target.url, undefined, 10000);
        const analysis = analyzeSiteDiagnosis({ homepage: target.url, origin, home: res, robots, sitemap, llms, oaiBot });
        finished += 1;
        const pct = Math.min(90, 50 + Math.round((finished / otherTargets.length) * 38));
        emit(
          'analyze',
          pct,
          `[${finished + 1}/${otherTargets.length + 1}] 已完成 ${target.templateLabel} 诊断（${analysis.totalScore} 分）`,
          `${target.url} · HTTP ${res.status || '超时'} · ${res.ttfbMs}ms`,
          res.ok ? 'done' : 'warn'
        );
        return { meta: target, analysis };
      });
      pageEntries.push(...batchEntries);
    }

    reportPayload = aggregateWholeSiteDiagnosis({
      projectId,
      homepage,
      hostname,
      durationMs: Math.round(performance.now() - startedAt),
      createdAt,
      discovery,
      pageEntries,
    });
    emit(
      'analyze',
      94,
      `整站聚合完成：实测 ${pageEntries.length} 个模板页，综合得分 ${reportPayload.totalScore} 分`,
      `定位到 ${reportPayload.systemicIssues.length} 项全站模板级共性问题`,
      'done'
    );
  }

  if (!profile.siteUrl && homepage) saveProjectProfile(projectId, { siteUrl: homepage });

  const reportsDir = projectReportsDir(projectId);
  const stamp = createdAt.replace(/[:.]/g, '-');
  const htmlPath = join(reportsDir, `site-diagnosis-${stamp}.html`);
  const mdPath = join(reportsDir, `site-diagnosis-${stamp}.md`);
  writeFileSync(htmlPath, renderDiagnosisHtml(reportPayload), 'utf8');
  writeFileSync(mdPath, renderDiagnosisMarkdown(reportPayload), 'utf8');

  const homeEval = evaluateSinglePageHtml(homepage, home.text, home.status, null);
  const assets = buildRecommendedSiteAssets(profile, origin);
  saveTechAudit(projectId, {
    siteUrl: homepage,
    totalScore: reportPayload.totalScore,
    dimensions: reportPayload.categories.map((c) => ({
      key: c.key,
      label: `${c.name} (${c.enName})`,
      score: c.score,
      maxScore: 100,
      status: c.score >= 75 ? 'pass' : c.score >= 50 ? 'warn' : 'fail',
      finding: `通过 ${c.passCount} 项 · 待优化 ${c.warnCount} 项 · 阻塞 ${c.failCount} 项`,
    })),
    pages: [homeEval],
    botMatrix: reportPayload.botMatrix,
    llmsTxt: assets.llmsTxt,
    jsonLd: assets.jsonLd,
  });

  let artifactMode = 'local_only';
  try {
    await upsertProjectArtifact({
      projectId,
      sourceId: 'geo-audit',
      sourceName: 'GEO 站点诊断',
      outputKey: 'site-diagnosis',
      label: `站点 GEO 诊断 (${hostname})`,
      fileName: 'site_diagnosis_report.json',
      format: 'json',
      tags: ['geo-diagnosis'],
      content: reportPayload,
    });
    artifactMode = 'artifact';
  } catch {
    // 桥离线不阻断
  }

  const isSiteReport = reportPayload.mode === 'site' && (reportPayload.pageResults?.length || 0) > 1;
  const savedReport = saveDeliverableReport(projectId, {
    reportType: 'site_diagnosis',
    title: `${hostname} · ${isSiteReport ? '整站 GEO 深度诊断' : '单页 GEO 诊断'}`,
    summary: isSiteReport
      ? `整站 ${reportPayload.totalScore} 分（${reportPayload.grade.label}）· 实测 ${reportPayload.siteSummary.auditedPageCount} 页 · ${reportPayload.systemicIssues.length} 项全站共性缺陷`
      : `综合 ${reportPayload.totalScore} 分（${reportPayload.grade.label}）· ${reportPayload.recommendations.length} 条优化建议`,
    payload: reportPayload,
    htmlPath,
    mdPath,
    artifactMode,
  });

  emit('report', 100, '诊断报告已生成，正在呈现完整结果', `总耗时 ${reportPayload.durationMs} ms`, 'done');
  return { reportId: savedReport.id, report: reportPayload, savedReport };
}
