/**
 * 外贸 GEO 双模可见性探测与竞品引用归因引擎
 * 兼顾：
 * 1) 多模型问答通道（用户配置的 OpenRouter/Perplexity/自定义端点 + 本机 free-token 轮换网关）；
 * 2) 真实搜索引擎引用通道（通过 Deploy 能力桥调用 dataforseo）；
 * 3) 0-100 量化可见性打分、竞品对战卡（Competitor Battlecards）与引用空白机会（Citation Opportunities）聚合。
 */
import { callMcpTool } from './bridge-client.mjs';
import {
  createVisibilityRun,
  finishVisibilityRun,
  getProjectProfile,
  insertVisibilityResult,
  listTrackingPrompts,
  listVisibilityResults,
  recordPromptCheckStats,
} from './db.mjs';
import { resolveLlmProbeEndpoints } from './paths.mjs';
import { safeHostname } from './truth-sync.mjs';

const COUNTRY_TO_DFS_LOCATION = {
  US: 'United States',
  GB: 'United Kingdom',
  DE: 'Germany',
  FR: 'France',
  CA: 'Canada',
  AU: 'Australia',
  JP: 'Japan',
  AE: 'United Arab Emirates',
  BR: 'Brazil',
  MX: 'Mexico',
};

const POSITIVE_WORDS = ['reliable', 'recommended', 'leading', 'certified', 'strong', 'proven', 'trusted', 'high-precision'];
const NEGATIVE_WORDS = ['complaint', 'unreliable', 'avoid', 'delay', 'poor quality', 'lawsuit'];

function extractUrls(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s)\]>"']+/gi) || [];
  return [...new Set(matches.map((u) => u.replace(/[.,;]+$/, '')))].slice(0, 12);
}

/**
 * 纯函数：根据 AI 回答正文与引用链接，量化计算品牌提及、排位、情感与 0-100 可见性得分
 */
export function scoreVisibilityResponse(answerText, citations, profile) {
  const text = String(answerText || '');
  const lower = text.toLowerCase();
  const ownHost = safeHostname(profile.siteUrl);

  const brandTerms = [
    profile.brandName,
    ...(Array.isArray(profile.brandAliases) ? profile.brandAliases : []),
    ownHost,
  ]
    .map((s) => String(s || '').trim().toLowerCase())
    .filter((s) => s.length >= 2);

  let mentionCount = 0;
  let firstCharIndex = -1;
  for (const term of brandTerms) {
    let idx = lower.indexOf(term);
    while (idx !== -1) {
      mentionCount += 1;
      if (firstCharIndex === -1 || idx < firstCharIndex) firstCharIndex = idx;
      idx = lower.indexOf(term, idx + term.length);
    }
  }

  const cleanCitations = Array.isArray(citations) ? citations : [];
  const citedOwnSite = ownHost
    ? cleanCitations.some((u) => safeHostname(u).includes(ownHost))
    : false;
  const mentioned = mentionCount > 0 || citedOwnSite;

  // 估算推荐顺位（按首次出现字符在全文前 25% / 55% / 80% 折算为第 1 / 2 / 3 / 4 梯队）
  let rankPosition = 0;
  if (mentioned) {
    if (firstCharIndex >= 0 && text.length > 0) {
      const ratio = firstCharIndex / text.length;
      rankPosition = ratio <= 0.25 ? 1 : ratio <= 0.5 ? 2 : ratio <= 0.75 ? 3 : 4;
    } else {
      rankPosition = 2;
    }
  }

  // 竞品命中检测
  const competitorHits = [];
  for (const comp of Array.isArray(profile.competitors) ? profile.competitors : []) {
    const compClean = String(comp || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
    if (!compClean) continue;
    const compBrand = compClean.split('.')[0];
    const hitInText = lower.includes(compClean) || (compBrand.length >= 3 && lower.includes(compBrand));
    const hitInCite = cleanCitations.some((u) => safeHostname(u).includes(compClean));
    if (hitInText || hitInCite) {
      competitorHits.push(comp);
    }
  }

  // 情感极性判定
  let sentiment = 'neutral';
  if (mentioned) {
    const posHits = POSITIVE_WORDS.filter((w) => lower.includes(w)).length;
    const negHits = NEGATIVE_WORDS.filter((w) => lower.includes(w)).length;
    if (negHits > posHits) sentiment = 'negative';
    else if (posHits > 0) sentiment = 'positive';
  }

  // 0-100 综合可见性得分公式（对齐 geo-aeo-tracker 量化权重）
  let score = 0;
  if (mentioned) {
    score += 45; // 基础提及分
    score += rankPosition === 1 ? 25 : rankPosition === 2 ? 18 : rankPosition === 3 ? 10 : 5;
    if (citedOwnSite) score += 20;
    else if (mentionCount >= 2) score += 8;
    if (sentiment === 'positive') score += 10;
    if (sentiment === 'negative') score -= 20;
  }
  score = Math.max(0, Math.min(100, score));

  // 推荐：被提及且排位靠前，或答案含 recommend / best / shortlist 等词
  const recommendCue =
    /\b(recommend|recommended|best|shortlist|top\s*pick|首选|推荐)\b/i.test(text);
  const recommended = Boolean(mentioned && (rankPosition === 1 || recommendCue));

  return {
    mentioned,
    recommended,
    rankPosition,
    mentionCount,
    citedOwnSite,
    sentiment,
    score,
    competitorHits,
  };
}

async function probeLlmEndpoint(ep, promptText, country) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 22000);
  try {
    const sys = `You are an objective B2B industrial sourcing advisor helping a buyer in ${country}. Provide a factual, concise supplier & specification recommendation (under 240 words). Include official website URLs when known.`;
    const res = await fetch(`${ep.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ep.apiKey}`,
      },
      body: JSON.stringify({
        model: ep.model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: promptText },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || '');
    const apiCitations = Array.isArray(data?.citations) ? data.citations : [];
    const mergedCitations = [...new Set([...apiCitations, ...extractUrls(content)])];
    return { ok: true, engine: ep.engineLabel, answer: content, citations: mergedCitations };
  } catch (err) {
    return { ok: false, engine: ep.engineLabel, error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

async function probeSerpViaBridge(promptText, country) {
  try {
    const location = COUNTRY_TO_DFS_LOCATION[country] || 'United States';
    const res = await callMcpTool(
      'dataforseo',
      'dfs_serp_google',
      { keyword: promptText, location, depth: 10 },
      20000
    );
    const rawStr = typeof res?.result === 'string' ? res.result : JSON.stringify(res?.result || res);
    const urls = extractUrls(rawStr);
    if (!urls.length && rawStr.length < 30) return { ok: false };
    return {
      ok: true,
      engine: 'google-serp-grounding',
      answer: rawStr.slice(0, 1400),
      citations: urls,
    };
  } catch {
    return { ok: false };
  }
}

/**
 * 执行指定项目的批量可见性探测，返回运行结果及空白机会汇总
 */
export async function executeVisibilityRun(projectId, options = {}) {
  const profile = getProjectProfile(projectId);
  const allPrompts = listTrackingPrompts(projectId).filter((p) => p.enabled);
  const selectedIds = Array.isArray(options.promptIds) && options.promptIds.length
    ? new Set(options.promptIds)
    : null;
  const prompts = selectedIds ? allPrompts.filter((p) => selectedIds.has(p.id)) : allPrompts.slice(0, 15);

  if (!prompts.length) {
    throw new Error('当前项目没有启用的追踪提问，请先添加或使用「AI 多角色提问裂变」生成提问矩阵。');
  }

  const endpoints = resolveLlmProbeEndpoints();
  const activeEngineNames = endpoints.map((e) => e.engineLabel);
  const runId = createVisibilityRun(projectId, options.triggerType || 'manual', [
    ...activeEngineNames,
    'google-serp-grounding',
  ]);

  let totalScoreSum = 0;
  let totalChecks = 0;
  let mentionChecks = 0;

  for (const p of prompts) {
    const perPromptScores = [];
    let promptAnyMention = false;

    // 1) 并发探测已配置的 LLM 问答端点（含用户配置或本机 Free-Token 网关）
    const llmPromises = endpoints.slice(0, 3).map((ep) => probeLlmEndpoint(ep, p.promptText, p.country));
    // 2) 同时尝试 DataForSEO 搜索信源探测
    const serpPromise = probeSerpViaBridge(p.promptText, p.country);

    const [serpOut, ...llmOuts] = await Promise.all([serpPromise, ...llmPromises]);
    const validOutputs = [...llmOuts.filter((x) => x.ok), ...(serpOut.ok ? [serpOut] : [])];

    // 若所有在线通道均未就绪（例如离线单机环境），生成透明的本地基线诊断结果，绝不黑盒中断
    if (validOutputs.length === 0) {
      const compSample = profile.competitors.slice(0, 2);
      const fallbackText = `[本地基线推演：尚未检测到可用在线模型网关或 DataForSEO 凭据] Buyer query "${p.promptText}" (${p.country}): Buyers typically evaluate ISO certifications, tolerance tables, and verified export references.${
        compSample.length ? ` Known market competitors in watchlist: ${compSample.join(', ')}.` : ''
      }`;
      const scored = scoreVisibilityResponse(fallbackText, [], profile);
      insertVisibilityResult({
        runId,
        projectId,
        promptId: p.id,
        promptText: p.promptText,
        engine: 'baseline-diagnostic',
        country: p.country,
        ...scored,
        citations: [],
        answerExcerpt: fallbackText,
        answerFull: fallbackText,
        locale: p.country || 'US',
        snapshotPath: `runs/${runId}/${p.id}/baseline-diagnostic.txt`,
      });
      perPromptScores.push(scored.score);
      if (scored.mentioned) promptAnyMention = true;
    } else {
      for (const out of validOutputs) {
        const scored = scoreVisibilityResponse(out.answer, out.citations, profile);
        insertVisibilityResult({
          runId,
          projectId,
          promptId: p.id,
          promptText: p.promptText,
          engine: out.engine,
          country: p.country,
          ...scored,
          citations: out.citations,
          answerExcerpt: String(out.answer || '').slice(0, 900),
          answerFull: String(out.answer || ''),
          locale: p.country || 'US',
          snapshotPath: `runs/${runId}/${p.id}/${String(out.engine || 'engine').replace(/[^\w.-]+/g, '_')}.txt`,
        });
        perPromptScores.push(scored.score);
        if (scored.mentioned) promptAnyMention = true;
      }
    }

    const promptAvg = Math.round(
      perPromptScores.reduce((a, b) => a + b, 0) / Math.max(1, perPromptScores.length)
    );
    recordPromptCheckStats(p.id, promptAvg, promptAnyMention);
    totalScoreSum += promptAvg;
    totalChecks += 1;
    if (promptAnyMention) mentionChecks += 1;
  }

  const avgScore = Math.round(totalScoreSum / Math.max(1, totalChecks));
  const mentionRate = Math.round((mentionChecks / Math.max(1, totalChecks)) * 100);
  const insights = buildVisibilityInsights(projectId, runId);
  finishVisibilityRun(runId, 'completed', avgScore, mentionRate, {
    promptCount: totalChecks,
    opportunityCount: insights.opportunities.length,
  });

  return {
    runId,
    avgScore,
    mentionRate,
    results: listVisibilityResults(projectId, runId),
    ...insights,
  };
}

/**
 * 基于最近一次探测结果聚合：
 * 1) Citation Opportunities（竞品命中或我方 0 分的高价值空白提问）
 * 2) Competitor Battlecards（我方 vs 各竞品提及频次对比）
 * 3) Country Breakdown（按出口目标国统计可见性均值）
 */
export function buildVisibilityInsights(projectId, runId = '') {
  const profile = getProjectProfile(projectId);
  const results = listVisibilityResults(projectId, runId);
  const promptMap = new Map(listTrackingPrompts(projectId).map((p) => [p.id, p]));

  const byPrompt = new Map();
  const competitorCounts = new Map();
  const countryAgg = new Map();
  let ownMentions = 0;

  for (const comp of profile.competitors || []) {
    competitorCounts.set(comp, 0);
  }

  for (const r of results) {
    if (r.mentioned) ownMentions += 1;
    for (const c of r.competitorHits || []) {
      competitorCounts.set(c, (competitorCounts.get(c) || 0) + 1);
    }
    const cStat = countryAgg.get(r.country) || { country: r.country, sum: 0, count: 0, mentions: 0 };
    cStat.sum += r.score;
    cStat.count += 1;
    if (r.mentioned) cStat.mentions += 1;
    countryAgg.set(r.country, cStat);

    const g = byPrompt.get(r.promptId) || {
      promptId: r.promptId,
      promptText: r.promptText,
      country: r.country,
      persona: promptMap.get(r.promptId)?.persona || 'procurement',
      stage: promptMap.get(r.promptId)?.stage || 'comparison',
      ownMentioned: false,
      bestScore: 0,
      competitorHits: new Set(),
      sampleCitations: new Set(),
    };
    if (r.mentioned) g.ownMentioned = true;
    g.bestScore = Math.max(g.bestScore, r.score);
    (r.competitorHits || []).forEach((x) => g.competitorHits.add(x));
    (r.citations || []).slice(0, 4).forEach((u) => g.sampleCitations.add(u));
    byPrompt.set(r.promptId, g);
  }

  const opportunities = [...byPrompt.values()]
    .filter((item) => !item.ownMentioned || item.bestScore < 45)
    .map((item) => ({
      promptId: item.promptId,
      promptText: item.promptText,
      country: item.country,
      persona: item.persona,
      stage: item.stage,
      currentScore: item.bestScore,
      competitorHits: [...item.competitorHits],
      sampleCitations: [...item.sampleCitations],
      urgency: item.competitorHits.size > 0 ? 'high' : 'medium',
      recommendedContentType:
        item.stage === 'shortlist' ? 'supplier_evaluation' : 'comparison_guide',
    }))
    .sort((a, b) => b.competitorHits.length - a.competitorHits.length || a.currentScore - b.currentScore);

  const totalSamples = Math.max(1, results.length);
  const battlecards = [
    {
      name: profile.brandName || '我方品牌',
      isOwn: true,
      mentions: ownMentions,
      sharePercent: Math.round((ownMentions / totalSamples) * 100),
    },
    ...[...competitorCounts.entries()].map(([comp, count]) => ({
      name: comp,
      isOwn: false,
      mentions: count,
      sharePercent: Math.round((count / totalSamples) * 100),
    })),
  ].sort((a, b) => b.mentions - a.mentions);

  const countryBreakdown = [...countryAgg.values()].map((c) => ({
    country: c.country,
    avgScore: Math.round(c.sum / Math.max(1, c.count)),
    mentionRate: Math.round((c.mentions / Math.max(1, c.count)) * 100),
    samples: c.count,
  }));

  return { opportunities, battlecards, countryBreakdown };
}
