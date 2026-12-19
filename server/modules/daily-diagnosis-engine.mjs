/**
 * 模块 01B：多源 GEO + SEO 日常运营诊断编排引擎
 * 并行调度 Deploy 工具箱中的 6 大真实工具，输出红黄绿告警、环比指标与今日待办清单。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getProjectProfile } from '../core/db-queries.mjs';
import { saveDeliverableReport } from '../core/db-records.mjs';
import { projectReportsDir } from '../core/paths.mjs';
import {
  probeBingDaily,
  probeCmsQualityDaily,
  probeGa4Daily,
  probeGeoVisibilityDaily,
  probeGoogleAdsDaily,
  probeGscDaily,
  probeLivePagesCrawlDaily,
} from './daily-diagnosis-sources.mjs';

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildDailyAlerts(sources) {
  const alerts = [];
  const gsc = sources.gsc?.data;
  const bing = sources.bing?.data;
  const ga4 = sources.ga4?.data;
  const ads = sources.ads?.data;
  const geo = sources.geo?.data;
  const crawl = sources.crawl?.data;

  // 1. GSC 流量异动与机会
  if (gsc) {
    if (gsc.sitemapErrors > 0) {
      alerts.push({ level: 'red', module: '索引健康', title: `Google Sitemap 存在 ${gsc.sitemapErrors} 个报错`, detail: '请及时检查 Sitemap 死链与服务器 5xx 响应，防止影响全站收录。', actionLabel: '执行整站体检', actionTab: 'diagnosis' });
    }
    if (gsc.clicksDeltaPct <= -25 && gsc.prevClicks >= 20) {
      alerts.push({ level: 'red', module: 'SEO 流量', title: `Google 自然点击环比下降 ${Math.abs(gsc.clicksDeltaPct)}%`, detail: `本期 ${gsc.clicks} 次（上期 ${gsc.prevClicks} 次），建议优先排查核心下跌页面。`, actionLabel: '查看下跌页', actionTab: 'monitor' });
    }
    if (gsc.decliningPages?.length) {
      const top = gsc.decliningPages[0];
      alerts.push({ level: 'red', module: 'SEO 流量', title: `核心页点击大幅下滑（${top.deltaPct}%）`, detail: `${top.url} 由 ${top.prevClicks} 次跌至 ${top.clicks} 次，建议立即复检页面状态并更新内容。`, actionLabel: '去内容工厂翻新', actionTab: 'content' });
    }
    if (gsc.lowCtrPages?.length) {
      const top = gsc.lowCtrPages[0];
      alerts.push({ level: 'yellow', module: 'SEO 点击率', title: `${gsc.lowCtrPages.length} 个高曝光页面 CTR 偏低（<1.5%）`, detail: `例如 ${top.url}（曝光 ${top.impressions}，CTR ${top.ctrPct}%），优化 Title/Description 可快速提流。`, actionLabel: '去优化内容', actionTab: 'content' });
    }
    if (gsc.strikingQueries?.length) {
      alerts.push({ level: 'yellow', module: 'SEO 冲刺词', title: `发现 ${gsc.strikingQueries.length} 个排名 4–15 位高潜词`, detail: `如「${gsc.strikingQueries[0].query}」（均排第 ${gsc.strikingQueries[0].position} 位），补充问答与内链极易冲进首页。`, actionLabel: '导入问题库', actionTab: 'prompts' });
    }
    if (gsc.cannibalization?.length) {
      const top = gsc.cannibalization[0];
      alerts.push({ level: 'yellow', module: '内容蚕食', title: `发现 ${gsc.cannibalization.length} 个查询词存在多页争抢排名`, detail: `例如「${top.query}」被 ${top.pageCount} 个页面分散权重（总曝光 ${top.totalImpressions}），建议合并内容或明确 Canonical。`, actionLabel: '去内容工厂调整', actionTab: 'content' });
    }
    if (gsc.mobileRankGap >= 5) {
      alerts.push({ level: 'yellow', module: '移动端断层', title: `移动端平均排名落后桌面端 ${gsc.mobileRankGap} 位`, detail: '建议排查移动端排版、Viewport 与首屏加载性能，避免影响移动优先索引。', actionLabel: '执行站点体检', actionTab: 'diagnosis' });
    }
  }

  // 7. CMS 全量实体内容质量
  const cms = sources.cms?.data;
  if (cms) {
    if (cms.duplicateTitles > 0) {
      alerts.push({ level: 'yellow', module: 'CMS 重复标题', title: `发现 ${cms.duplicateTitles} 组重复标题实体`, detail: `已扫描 ${cms.total} 篇 CMS 实体，重复标题会导致站内关键词内耗。`, actionLabel: '去内容工厂优化', actionTab: 'content' });
    }
    if (cms.missingShortAnswer > 0) {
      alerts.push({ level: 'yellow', module: 'GEO 直答缺口', title: `${cms.missingShortAnswer}/${cms.total} 篇 CMS 实体缺失首屏直答 (short_answer)`, detail: '补充 2–3 句结论型摘要（BLUF）可显著提升 AI 摘录概率。', actionLabel: '去内容工厂翻新', actionTab: 'content' });
    }
  }

  // 2. Bing 索引与抓取（影响 ChatGPT/Copilot）
  if (bing) {
    if (bing.crawlErrors > 0) {
      alerts.push({ level: 'red', module: 'Bing 抓取', title: `Bing 检测到 ${bing.crawlErrors} 条抓取报错`, detail: 'ChatGPT Search 与 Copilot 高度依赖 Bing 索引，请优先清理 Bing 抓取错误。', actionLabel: '查看技术体检', actionTab: 'tech' });
    } else if (bing.indexedPages > 0) {
      alerts.push({ level: 'green', module: 'Bing 索引', title: `Bing 收录正常（${bing.indexedPages} 页）`, detail: `近 7 日 Bing 点击 ${bing.clicks} 次，无抓取报错。`, actionLabel: '', actionTab: '' });
    }
  }

  // 3. GA4 流量、AI 引流与转化
  if (ga4) {
    if (ga4.zeroConvHighTraffic?.length) {
      const top = ga4.zeroConvHighTraffic[0];
      alerts.push({ level: 'yellow', module: '页面转化', title: `${ga4.zeroConvHighTraffic.length} 个高流量落地页零转化`, detail: `如 ${top.path}（会话 ${top.sessions}，跳出率 ${top.bounceRatePct}%），建议强化首屏 CTA 与信任背书。`, actionLabel: '去改造页面', actionTab: 'content' });
    }
    if (ga4.aiSessions > 0) {
      alerts.push({ level: 'green', module: 'AI 平台引流', title: `监测到 ${ga4.aiSessions} 次来自 AI 平台的真实引流`, detail: `来源：${ga4.aiSources.slice(0, 3).map((s) => `${s.source}(${s.sessions})`).join('、')}`, actionLabel: '', actionTab: '' });
    }
  }

  // 4. Google Ads 高转化词反哺
  if (ads?.convertingTerms?.length) {
    alerts.push({
      level: 'yellow',
      module: 'SEM × GEO 协同',
      title: `Google Ads 发现 ${ads.convertingTerms.length} 个真实转化搜索词`,
      detail: `如「${ads.convertingTerms[0].term}」（转化 ${ads.convertingTerms[0].conversions} 次），建议沉淀为 GEO 核心选题与对比指南降低长期获客成本。`,
      actionLabel: '去问题库布局',
      actionTab: 'prompts',
    });
  }

  // 5. GEO 监测指标
  if (geo && geo.validSamples > 0) {
    if (geo.wow?.hasPrevious && geo.wow.mentionRateDelta <= -10) {
      alerts.push({ level: 'red', module: 'GEO 可见度', title: `AI 品牌提及率环比下滑 ${Math.abs(geo.wow.mentionRateDelta)}%`, detail: `当前提及率 ${geo.mentionRate}%、引用率 ${geo.citationRate}%，请查看竞品抢占清单。`, actionLabel: '查看监测明细', actionTab: 'monitor' });
    } else if (geo.opportunitiesCount > 0) {
      alerts.push({ level: 'yellow', module: 'GEO 机会缺口', title: `当前存在 ${geo.opportunitiesCount} 个 AI 引用空白问题`, detail: `品牌提及率 ${geo.mentionRate}% · 官网引用率 ${geo.citationRate}%，可优先针对空白问题生产权威内容。`, actionLabel: '查看空白机会', actionTab: 'monitor' });
    }
  }

  // 6. 现网 Crawl4AI 渲染巡检
  if (crawl && crawl.failedCount > 0) {
    alerts.push({ level: 'red', module: '现网可用性', title: `${crawl.failedCount} 个核心页渲染异常或正文过少`, detail: '本地 Crawl4AI 实时渲染巡检发现异常页面，请检查是否出现死链、白屏或 WAF 拦截。', actionLabel: '立即单页体检', actionTab: 'diagnosis' });
  }

  const order = { red: 0, yellow: 1, green: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}

function renderDailyMarkdown(report) {
  const lines = [
    `# GEO + SEO 日常运营诊断报告`,
    ``,
    `- **项目 / 域名**：${report.brandName || report.siteUrl} (${report.siteUrl})`,
    `- **对比周期**：近 ${report.days} 天 vs 前 ${report.days} 天`,
    `- **巡检时间**：${report.createdAt}`,
    `- **健康红绿灯**：🔴 紧急 ${report.summary.redCount} 项 · 🟡 关注 ${report.summary.yellowCount} 项 · 🟢 正常 ${report.summary.greenCount} 项`,
    ``,
    `## 一、数据源接入状态`,
    ``,
    ...report.sources.map((s) => `- **${s.name}** [${s.status}]：${s.summary}`),
    ``,
    `## 二、异常告警与今日待办`,
    ``,
    ...report.alerts.map((a, i) => `${i + 1}. **[${a.level.toUpperCase()}] ${a.module} · ${a.title}** — ${a.detail}`),
  ];
  return lines.join('\n');
}

function renderDailyHtml(report) {
  const alertRows = report.alerts
    .map((a) => `<li class="${escapeHtml(a.level)}"><strong>[${escapeHtml(a.module)}] ${escapeHtml(a.title)}</strong><div>${escapeHtml(a.detail)}</div></li>`)
    .join('');
  const srcRows = report.sources
    .map((s) => `<tr><td><strong>${escapeHtml(s.name)}</strong></td><td>${escapeHtml(s.status)}</td><td>${escapeHtml(s.summary)}</td></tr>`)
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>GEO+SEO 日常诊断报告</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;max-width:980px;margin:28px auto;padding:0 20px;color:#0f172a;line-height:1.6}
.bar{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 22px;margin-bottom:18px}
table{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px}th,td{border-bottom:1px solid #e2e8f0;padding:8px;text-align:left}
ul{list-style:none;padding:0}li{border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:10px;padding:10px 14px;margin-bottom:10px}
li.red{border-left-color:#dc2626;background:#fef2f2}li.yellow{border-left-color:#d97706;background:#fffbeb}li.green{border-left-color:#059669;background:#ecfdf5}
</style></head><body>
<div class="bar"><h1 style="margin:0 0 6px;font-size:21px">GEO + SEO 日常运营诊断报告（近 ${report.days} 天）</h1>
<div style="color:#64748b;font-size:13px">${escapeHtml(report.siteUrl)} · 生成于 ${escapeHtml(report.createdAt)}</div>
<div style="margin-top:8px"><strong>红灯紧急 ${report.summary.redCount} 项</strong> · <strong>黄灯关注 ${report.summary.yellowCount} 项</strong> · <strong>绿灯正常 ${report.summary.greenCount} 项</strong></div></div>
<h2>一、今日告警与待办清单</h2><ul>${alertRows || '<li>暂无高危异常，各项已接入数据源运行正常。</li>'}</ul>
<h2>二、各工具箱数据源探测状态</h2><table><thead><tr><th>数据源</th><th>状态</th><th>摘要</th></tr></thead><tbody>${srcRows}</tbody></table>
</body></html>`;
}

/**
 * 执行多源日常运营诊断（默认近 7 天免费快检，支持 28 天与可选付费 DataForSEO AI 抽检）
 */
export async function runDailyDiagnosis(projectId, options = {}, onProgress = () => {}) {
  const days = Number(options.days) === 28 ? 28 : 7;
  const includePaidDfs = Boolean(options.includePaidDfs);
  const startedAt = performance.now();
  const baseProfile = getProjectProfile(projectId);
  const rawOverrideUrl = String(options.siteUrl || '').trim();
  const normalizedSiteUrl = (() => {
    const target = rawOverrideUrl || baseProfile.siteUrl || '';
    if (!target) return '';
    try {
      const u = new URL(/^https?:\/\//i.test(target) ? target : `https://${target}`);
      return u.origin;
    } catch {
      return target;
    }
  })();
  const profile = { ...baseProfile, siteUrl: normalizedSiteUrl || baseProfile.siteUrl };

  const emit = (stage, percent, message, detail = '', status = 'running') => {
    try {
      onProgress({ stage, percent, message, detail, status, elapsedMs: Math.round(performance.now() - startedAt) });
    } catch {
      // ignore
    }
  };

  emit('connect', 8, `正在通过 Deploy 能力桥并行连接 6 大日常巡检数据源…`, `对比周期：近 ${days} 天 vs 前 ${days} 天`, 'running');

  let doneCount = 0;
  const track = (promise, label) =>
    promise.then((res) => {
      doneCount += 1;
      const st = res.status === 'ok' ? 'done' : res.status === 'unconfigured' ? 'info' : 'warn';
      emit('fetch', 15 + doneCount * 12, `${label}：${res.summary}`, `状态：${res.status}`, st);
      return res;
    });

  const [gsc, bing, ga4, ads, geo, cms] = await Promise.all([
    track(probeGscDaily(profile, days), 'Google Search Console'),
    track(probeBingDaily(profile), 'Bing Webmaster'),
    track(probeGa4Daily(profile, days), 'Google Analytics (GA4)'),
    track(probeGoogleAdsDaily(days), 'Google Ads'),
    track(probeGeoVisibilityDaily(projectId, includePaidDfs), 'GEO 可见度'),
    track(probeCmsQualityDaily(profile), 'CMS 内容质量'),
  ]);

  const crawl = await track(probeLivePagesCrawlDaily(projectId, profile, gsc.data), '现网渲染巡检 (Crawl4AI)');

  const sourceMap = { gsc, bing, ga4, ads, geo, cms, crawl };
  const sources = [gsc, bing, ga4, ads, geo, cms, crawl];
  const alerts = buildDailyAlerts(sourceMap);
  const redCount = alerts.filter((a) => a.level === 'red').length;
  const yellowCount = alerts.filter((a) => a.level === 'yellow').length;
  const greenCount = alerts.filter((a) => a.level === 'green').length;
  const connectedCount = sources.filter((s) => s.status === 'ok').length;

  const kpis = [
    { key: 'gsc_clicks', label: `Google 自然点击（${days}天）`, value: gsc.data ? String(gsc.data.clicks) : '—', sub: gsc.data ? `环比 ${gsc.data.clicksDeltaPct >= 0 ? '+' : ''}${gsc.data.clicksDeltaPct}% · CTR ${gsc.data.avgCtrPct}%` : '未连接 GSC' },
    { key: 'bing_index', label: 'Bing 收录 / 抓取报错', value: bing.data ? `${bing.data.indexedPages} 页` : '—', sub: bing.data ? `报错 ${bing.data.crawlErrors} 条 · 点击 ${bing.data.clicks}` : '未连接 Bing' },
    { key: 'ga_ai', label: `AI 平台引流（${days}天）`, value: ga4.data ? `${ga4.data.aiSessions} 次` : '—', sub: ga4.data ? `总会话 ${ga4.data.totalSessions} · 转化 ${ga4.data.totalConversions}` : '未连接 GA4' },
    { key: 'geo_mention', label: 'AI 品牌提及 / 引用率', value: geo.data?.validSamples ? `${geo.data.mentionRate ?? 0}% / ${geo.data.citationRate ?? 0}%` : '—', sub: geo.data?.validSamples ? `有效样本 ${geo.data.validSamples} 条` : '待执行 AI 监测' },
    { key: 'ads_terms', label: 'Ads 高转化反哺词', value: ads.data ? `${ads.data.convertingTerms.length} 个` : '—', sub: ads.data ? `共拉取 ${ads.data.totalTerms} 个搜索词` : '未连接 Google Ads' },
    { key: 'crawl_live', label: '现网渲染抽检', value: crawl.data ? `${crawl.data.checks.length - crawl.data.failedCount}/${crawl.data.checks.length} 正常` : '—', sub: crawl.data ? `引擎：${crawl.data.engine === 'crawl4ai' ? '本地 Crawl4AI' : crawl.data.engine}` : '待配置网址' },
  ];

  const createdAt = new Date().toISOString();
  const report = {
    projectId,
    brandName: profile.brandName || profile.projectName || '',
    siteUrl: profile.siteUrl || '',
    days,
    includePaidDfs,
    createdAt,
    durationMs: Math.round(performance.now() - startedAt),
    summary: { redCount, yellowCount, greenCount, connectedCount, totalSources: sources.length },
    kpis,
    alerts,
    sources,
  };

  const reportsDir = projectReportsDir(projectId);
  const stamp = createdAt.replace(/[:.]/g, '-');
  const htmlPath = join(reportsDir, `daily-diagnosis-${stamp}.html`);
  const mdPath = join(reportsDir, `daily-diagnosis-${stamp}.md`);
  writeFileSync(htmlPath, renderDailyHtml(report), 'utf8');
  writeFileSync(mdPath, renderDailyMarkdown(report), 'utf8');

  const savedReport = saveDeliverableReport(projectId, {
    reportType: 'daily_diagnosis',
    title: `${profile.brandName || '当前项目'} · 日常运营诊断（近${days}天）`,
    summary: `红灯 ${redCount} · 黄灯 ${yellowCount} · 已接入 ${connectedCount}/${sources.length} 个数据源`,
    payload: report,
    htmlPath,
    mdPath,
    artifactMode: 'local_only',
  });

  emit('report', 100, '日常运营诊断已完成，正在呈现红黄绿告警与今日待办', `耗时 ${report.durationMs} ms`, 'done');
  return { reportId: savedReport.id, report, savedReport };
}
