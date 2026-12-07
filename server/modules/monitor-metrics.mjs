/**
 * GEO 8 大核心指标聚合、Wilson 95% 置信区间、多引擎趋势、信源排行与 SEO×GEO 四象限归因引擎
 * 硬规则：status !== 'ok' 的失败或无回答样本绝不计入有效分母。
 */
import { getProjectProfile, listPromptTopics, listTrackingPrompts } from '../core/db-queries.mjs';
import {
  getSeoSnapshot,
  listMonitorRuns,
  listMonitorSamples,
  listOwnedPages,
  replaceCitationSources,
} from '../core/db-records.mjs';
import { classifyCitationDomain, registrableDomain } from '../integrations/search-crawl.mjs';

/**
 * Wilson Score 95% 置信区间（小样本下比简单百分比更严谨）
 */
export function wilsonInterval(successes, total) {
  const n = Number(total || 0);
  if (n <= 0) return { rate: null, low: null, high: null, sampleWarning: '暂无有效样本' };
  const p = Number(successes || 0) / n;
  const z = 1.96;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return {
    rate: Math.round(p * 100),
    low: Math.max(0, Math.round((center - half) * 100)),
    high: Math.min(100, Math.round((center + half) * 100)),
    sampleWarning: n < 10 ? `有效样本仅 ${n} 条，仅作方向参考` : '',
  };
}

function weekBucket(iso) {
  const d = new Date(iso || Date.now());
  if (Number.isNaN(d.getTime())) return 'unknown';
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const day = new Date(utc).getUTCDay() || 7;
  const monday = new Date(utc);
  monday.setUTCDate(monday.getUTCDate() - day + 1);
  return monday.toISOString().slice(0, 10);
}

/**
 * 构建当前项目的完整监测洞察（8 维指标 + 分通道/分引擎/分主题 + 竞品对战卡 + 空白机会 + 引用源排行）
 */
export function buildMonitorInsights(projectId, runId = '') {
  const profile = getProjectProfile(projectId);
  const runs = listMonitorRuns(projectId, 24);
  const targetRunId = runId || runs[0]?.id || '';
  const allSamples = targetRunId ? listMonitorSamples(projectId, targetRunId, 500) : [];
  const validSamples = allSamples.filter((s) => s.status === 'ok');
  const errorSamples = allSamples.filter((s) => s.status === 'error');
  const noAnswerSamples = allSamples.filter((s) => s.status === 'no_answer');

  const prompts = listTrackingPrompts(projectId);
  const promptMap = new Map(prompts.map((p) => [p.id, p]));
  const topicMap = new Map(listPromptTopics(projectId).map((t) => [t.id, t.name]));

  const mentionedCount = validSamples.filter((s) => s.mentioned).length;
  const recommendedCount = validSamples.filter((s) => s.recommended).length;
  const citedCount = validSamples.filter((s) => s.citedOwnSite).length;
  const citedOwnPageSet = new Set();
  const coveredPromptSet = new Set();

  const accuracyEvaluated = validSamples.filter((s) =>
    ['accurate', 'partially_inaccurate', 'inaccurate'].includes(s.accuracyStatus)
  );
  const accurateCount = accuracyEvaluated.filter((s) => s.accuracyStatus === 'accurate').length;

  const byChannel = new Map();
  const byTopic = new Map();
  const byPrompt = new Map();
  const compCounts = new Map();
  const sourceAgg = new Map();
  const ownReg = registrableDomain(profile.siteUrl);

  for (const c of profile.competitors || []) compCounts.set(c, { name: c, mentions: 0, verifiedMentions: 0 });

  for (const s of validSamples) {
    for (const u of s.citedOwnUrls || []) citedOwnPageSet.add(u);
    if (s.mentioned && s.promptId) coveredPromptSet.add(s.promptId);

    // 按通道与引擎聚合（不把消费者端与 API 端混为一谈）
    const chKey = `${s.channelType}::${s.engine}`;
    const ch = byChannel.get(chKey) || { channelType: s.channelType, engine: s.engine, samples: 0, mentions: 0, recommended: 0, cited: 0 };
    ch.samples += 1;
    if (s.mentioned) ch.mentions += 1;
    if (s.recommended) ch.recommended += 1;
    if (s.citedOwnSite) ch.cited += 1;
    byChannel.set(chKey, ch);

    // 按 Topic 聚合
    const tName = topicMap.get(s.topicId) || '未归类专题';
    const tp = byTopic.get(tName) || { topicId: s.topicId || '', topicName: tName, samples: 0, mentions: 0, cited: 0 };
    tp.samples += 1;
    if (s.mentioned) tp.mentions += 1;
    if (s.citedOwnSite) tp.cited += 1;
    byTopic.set(tName, tp);

    // 竞品计数
    const hitNames = [];
    for (const hit of s.competitorHits || []) {
      const name = typeof hit === 'string' ? hit : hit.name;
      const verified = typeof hit === 'object' ? Boolean(hit.verified) : false;
      if (!name) continue;
      hitNames.push(name);
      const cur = compCounts.get(name) || { name, mentions: 0, verifiedMentions: 0 };
      cur.mentions += 1;
      if (verified) cur.verifiedMentions += 1;
      compCounts.set(name, cur);
    }

    // 引用信源聚合（Follow-the-Citations）
    for (const cite of s.citations || []) {
      const url = typeof cite === 'string' ? cite : cite.url;
      const dom = registrableDomain(typeof cite === 'object' ? cite.domain || url : url);
      if (!dom) continue;
      const cur = sourceAgg.get(dom) || {
        domain: dom,
        sourceType: classifyCitationDomain(dom, url, ownReg, profile.competitors || []),
        sampleUrls: new Set(),
        citationCount: 0,
        listsOwn: false,
        competitors: new Set(),
      };
      cur.citationCount += 1;
      if (url && cur.sampleUrls.size < 6) cur.sampleUrls.add(url);
      if (s.mentioned || dom === ownReg) cur.listsOwn = true;
      hitNames.forEach((cn) => cur.competitors.add(cn));
      sourceAgg.set(dom, cur);
    }

    // 按 Prompt 聚合寻找空白机会
    const pg = byPrompt.get(s.promptId || s.promptText) || {
      promptId: s.promptId,
      promptText: s.promptText,
      country: s.country,
      persona: promptMap.get(s.promptId)?.persona || 'procurement',
      stage: promptMap.get(s.promptId)?.stage || 'comparison',
      intentType: promptMap.get(s.promptId)?.intentType || 'sourcing',
      mappedPageUrl: promptMap.get(s.promptId)?.mappedPageUrl || '',
      samples: 0,
      ownMentions: 0,
      ownCited: false,
      competitorHits: new Set(),
      sampleCitations: new Set(),
    };
    pg.samples += 1;
    if (s.mentioned) pg.ownMentions += 1;
    if (s.citedOwnSite) pg.ownCited = true;
    hitNames.forEach((cn) => pg.competitorHits.add(cn));
    (s.citations || []).slice(0, 4).forEach((c) => {
      const u = typeof c === 'string' ? c : c.url;
      if (u) pg.sampleCitations.add(u);
    });
    byPrompt.set(s.promptId || s.promptText, pg);
  }

  const citationSources = [...sourceAgg.values()]
    .map((x) => ({
      domain: x.domain,
      sourceType: x.sourceType,
      sampleUrls: [...x.sampleUrls],
      citationCount: x.citationCount,
      listsOwn: x.listsOwn,
      competitors: [...x.competitors],
    }))
    .sort((a, b) => b.citationCount - a.citationCount);

  if (citationSources.length > 0) {
    replaceCitationSources(projectId, citationSources);
  }

  const enabledPrompts = prompts.filter((p) => p.enabled).length;
  const metrics = {
    validSamples: validSamples.length,
    errorSamples: errorSamples.length,
    noAnswerSamples: noAnswerSamples.length,
    mentionRate: wilsonInterval(mentionedCount, validSamples.length),
    recommendedRate: wilsonInterval(recommendedCount, validSamples.length),
    citationRate: wilsonInterval(citedCount, validSamples.length),
    citedOwnPageCount: citedOwnPageSet.size,
    citedOwnPages: [...citedOwnPageSet],
    promptCoverage: enabledPrompts > 0 ? Math.round((coveredPromptSet.size / enabledPrompts) * 100) : null,
    accuracyRate: accuracyEvaluated.length > 0 ? Math.round((accurateCount / accuracyEvaluated.length) * 100) : null,
  };

  const totalMentionsAll = mentionedCount + [...compCounts.values()].reduce((a, b) => a + b.mentions, 0);
  const battlecards = [
    {
      name: profile.brandName || '我方品牌',
      isOwn: true,
      mentions: mentionedCount,
      verifiedMentions: citedCount,
      sharePercent: totalMentionsAll > 0 ? Math.round((mentionedCount / totalMentionsAll) * 100) : 0,
    },
    ...[...compCounts.values()].map((c) => ({
      name: c.name,
      isOwn: false,
      mentions: c.mentions,
      verifiedMentions: c.verifiedMentions,
      sharePercent: totalMentionsAll > 0 ? Math.round((c.mentions / totalMentionsAll) * 100) : 0,
    })),
  ].sort((a, b) => b.mentions - a.mentions);

  const opportunities = [...byPrompt.values()]
    .filter((p) => p.ownMentions === 0 || !p.ownCited)
    .map((p) => ({
      promptId: p.promptId,
      promptText: p.promptText,
      country: p.country,
      persona: p.persona,
      stage: p.stage,
      intentType: p.intentType,
      mappedPageUrl: p.mappedPageUrl,
      ownMentioned: p.ownMentions > 0,
      ownCited: p.ownCited,
      competitorHits: [...p.competitorHits],
      sampleCitations: [...p.sampleCitations],
      urgency: p.competitorHits.size > 0 && p.ownMentions === 0 ? 'high' : 'medium',
      recommendedAction: p.mappedPageUrl ? 'refresh_existing_page' : 'create_new_page',
      recommendedContentType: p.intentType === 'product_comparison' ? 'comparison_guide' : 'buying_guide',
    }))
    .sort((a, b) => b.competitorHits.length - a.competitorHits.length || Number(a.ownMentioned) - Number(b.ownMentioned));

  return {
    runId: targetRunId,
    metrics,
    byChannel: [...byChannel.values()].map((c) => ({
      ...c,
      mentionRate: Math.round((c.mentions / Math.max(1, c.samples)) * 100),
      recommendedRate: Math.round((c.recommended / Math.max(1, c.samples)) * 100),
      citationRate: Math.round((c.cited / Math.max(1, c.samples)) * 100),
    })),
    byTopic: [...byTopic.values()].map((t) => ({
      ...t,
      mentionRate: Math.round((t.mentions / Math.max(1, t.samples)) * 100),
      citationRate: Math.round((t.cited / Math.max(1, t.samples)) * 100),
    })),
    battlecards,
    opportunities,
    citationSources: citationSources.slice(0, 30),
  };
}

/**
 * 历史趋势与周环比
 */
export function buildMonitorTrend(projectId) {
  const runs = listMonitorRuns(projectId, 24).filter((r) => r.validSampleCount > 0);
  const series = runs
    .map((r) => ({
      runId: r.id,
      createdAt: r.createdAt,
      validSamples: r.validSampleCount,
      errorSamples: r.errorSampleCount,
      mentionRate: r.mentionRate ?? 0,
      recommendedRate: r.recommendedRate ?? 0,
      citationRate: r.citationRate ?? 0,
      actualCostUsd: r.actualCostUsd,
    }))
    .reverse();

  const latest = series[series.length - 1] || null;
  const prev = series.length >= 2 ? series[series.length - 2] : null;
  const wow = latest
    ? {
        hasPrevious: Boolean(prev),
        mentionRateDelta: prev ? latest.mentionRate - prev.mentionRate : 0,
        recommendedRateDelta: prev ? latest.recommendedRate - prev.recommendedRate : 0,
        citationRateDelta: prev ? latest.citationRate - prev.citationRate : 0,
      }
    : null;

  const byWeek = new Map();
  for (const s of series) {
    const wk = weekBucket(s.createdAt);
    const cur = byWeek.get(wk) || { weekStart: wk, runs: 0, mentionSum: 0, citationSum: 0, samples: 0 };
    cur.runs += 1;
    cur.mentionSum += s.mentionRate;
    cur.citationSum += s.citationRate;
    cur.samples += s.validSamples;
    byWeek.set(wk, cur);
  }
  const weeks = [...byWeek.values()]
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .map((w) => ({
      weekStart: w.weekStart,
      runs: w.runs,
      samples: w.samples,
      avgMentionRate: Math.round(w.mentionSum / w.runs),
      avgCitationRate: Math.round(w.citationSum / w.runs),
    }));

  return { runCount: series.length, series, latest, wow, weeks };
}

/**
 * SEO × GEO 联合四象限归因矩阵（打通 GSC 页面排名与 AI 监测引用）
 */
export function buildSeoGeoMatrix(projectId) {
  const seo = getSeoSnapshot(projectId);
  const ownedPages = listOwnedPages(projectId);
  const insights = buildMonitorInsights(projectId);

  const highRankNoAiCite = ownedPages
    .filter((p) => p.gscPosition > 0 && p.gscPosition <= 15 && p.aiCitedCount === 0)
    .slice(0, 10)
    .map((p) => ({
      url: p.url,
      title: p.title || p.slug,
      gscPosition: Number(p.gscPosition.toFixed(1)),
      gscImpressions: p.gscImpressions,
      cmsEntityId: p.cmsEntityId,
      collection: p.collection,
      action: '有 Google 排名但未被 AI 引用：优先拉起旧页 GEO 改造（补首屏结论块 + 参数表 + FAQ）',
    }));

  const aiMentionNoOwnCite = insights.opportunities
    .filter((o) => o.ownMentioned && !o.ownCited)
    .slice(0, 10)
    .map((o) => ({
      promptId: o.promptId,
      promptText: o.promptText,
      action: 'AI 提及了品牌但未引用官网：补充可核验技术参数/案例数据页作为官方引用源',
    }));

  const doubleBlindSpots = insights.opportunities
    .filter((o) => !o.ownMentioned && !o.mappedPageUrl)
    .slice(0, 10)
    .map((o) => ({
      promptId: o.promptId,
      promptText: o.promptText,
      competitors: o.competitorHits,
      action: 'SEO 与 GEO 双盲区：新建专题落地页并推进高频被引第三方信源曝光',
    }));

  const citedAndPerforming = ownedPages
    .filter((p) => p.aiCitedCount > 0)
    .slice(0, 10)
    .map((p) => ({
      url: p.url,
      title: p.title || p.slug,
      aiCitedCount: p.aiCitedCount,
      gscClicks: p.gscClicks,
      action: '已被 AI 引用：定期更新参数与时间戳，沿同类意图扩展专题簇',
    }));

  return {
    gscFetchedAt: seo.fetchedAt || '',
    quadrants: {
      highRankNoAiCite,
      aiMentionNoOwnCite,
      doubleBlindSpots,
      citedAndPerforming,
    },
  };
}
