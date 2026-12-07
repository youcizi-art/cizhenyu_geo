/**
 * 商用级 AI 搜索可见度监测引擎（彻底移除伪造回退）
 * 1. 支持多通道分层采样：
 *    - serp_aio：DataForSEO Google SERP + AI Overview（google_aio）
 *    - grounded_api：DataForSEO LLM Responses Live（chatgpt_api / gemini_api / perplexity_api / claude_api）及用户联网网关
 *    - consumer_scraper：DataForSEO LLM Scraper Live（chatgpt_web / gemini_web）
 * 2. 通道失败真实记录 status='error' 与 errorMessage，绝不计入有效分母、绝不生成假推演结果。
 * 3. 完整原始回答与引用落盘至 home/projects/{projectId}/samples/{runId}/{sampleId}.json。
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getProjectProfile, listTrackingPrompts, recordPromptCheckStats } from '../core/db-queries.mjs';
import {
  createMonitorRun,
  finishMonitorRun,
  insertMonitorSample,
  listMonitorSamples,
  upsertOwnedPages,
} from '../core/db-records.mjs';
import { projectSamplesDir, resolveLlmProbeEndpoints } from '../core/paths.mjs';
import {
  DEFAULT_MONITOR_CHANNELS,
  dfsLlmResponsesLive,
  dfsLlmScraperLive,
  dfsSerpGoogleAi,
  estimateMonitorCost,
} from '../integrations/dfs-client.mjs';
import { registrableDomain, safeHostname } from '../integrations/search-crawl.mjs';

const CHANNEL_META = {
  google_aio: { channelType: 'serp_aio', platform: 'google', label: 'Google AI Overview' },
  chatgpt_api: { channelType: 'grounded_api', platform: 'chat_gpt', label: 'ChatGPT (联网API)' },
  gemini_api: { channelType: 'grounded_api', platform: 'gemini', label: 'Gemini (联网API)' },
  perplexity_api: { channelType: 'grounded_api', platform: 'perplexity', label: 'Perplexity (联网API)' },
  claude_api: { channelType: 'grounded_api', platform: 'claude', label: 'Claude (联网API)' },
  chatgpt_web: { channelType: 'consumer_scraper', platform: 'chat_gpt', label: 'ChatGPT (网页实采)' },
  gemini_web: { channelType: 'consumer_scraper', platform: 'gemini', label: 'Gemini (网页实采)' },
  gateway_grounded: { channelType: 'grounded_api', platform: 'custom', label: '用户联网网关' },
};

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeCitationObjects(rawList = []) {
  const seen = new Set();
  const out = [];
  for (const item of rawList || []) {
    const url = typeof item === 'string' ? item.trim() : String(item?.url || '').trim();
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({
      url,
      domain: registrableDomain(typeof item === 'object' ? item.domain || url : url),
      title: typeof item === 'object' ? String(item.title || '').slice(0, 180) : '',
      sourceType: typeof item === 'object' ? String(item.source_type || item.sourceType || '') : '',
    });
  }
  return out.slice(0, 30);
}

/**
 * 纯函数：确定性解析 AI 回答中的品牌提及、官网引用、列表真实顺位、推荐判定与竞品验证状态
 */
export function evaluateAnswerDeterministic(answerText, rawCitations, profile = {}) {
  const text = String(answerText || '');
  const lower = text.toLowerCase();
  const ownReg = registrableDomain(profile.siteUrl);
  const citations = normalizeCitationObjects(rawCitations);

  // 排除重名干扰词（若文本命中排除词且未引用我方域名，则不计为误提及）
  const excludes = (profile.brandExcludes || []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  const hitExclude = excludes.some((ex) => lower.includes(ex));

  const brandTerms = [profile.brandName, ...(profile.brandAliases || []), safeHostname(profile.siteUrl)]
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 2);

  let mentionCount = 0;
  for (const term of brandTerms) {
    const isAscii = /^[a-z0-9 .-]+$/i.test(term);
    const re = isAscii
      ? new RegExp(`(?<![a-z0-9])${escapeRegExp(term)}(?![a-z0-9])`, 'gi')
      : new RegExp(escapeRegExp(term), 'gi');
    const matches = text.match(re);
    if (matches) mentionCount += matches.length;
  }

  const citedOwnUrls = ownReg
    ? citations.filter((c) => registrableDomain(c.url) === ownReg).map((c) => c.url)
    : [];
  const citedOwnSite = citedOwnUrls.length > 0;
  const mentioned = citedOwnSite || (mentionCount > 0 && !hitExclude);

  // 真实列表顺位提取（解析 Markdown 编号列表或项目符号列表，不再按字符百分比瞎猜）
  let rankPosition = 0;
  if (mentioned) {
    const listLines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^(?:\d+[.)]|[-*•])\s+/.test(l));
    for (let i = 0; i < listLines.length; i += 1) {
      const lineLower = listLines[i].toLowerCase();
      if (brandTerms.some((t) => lineLower.includes(t.toLowerCase()))) {
        rankPosition = i + 1;
        break;
      }
    }
  }

  // 推荐判定：检查包含品牌名的局部句子窗口是否含正向推荐语境且不含否定词，避免把“推荐竞品而非我方”误判
  let recommended = false;
  let sentiment = 'neutral';
  if (mentioned) {
    const sentences = text.split(/(?<=[.!?。\n])\s+/);
    const brandSentences = sentences.filter((s) =>
      brandTerms.some((t) => s.toLowerCase().includes(t.toLowerCase()))
    );
    const ctx = brandSentences.join(' ').toLowerCase();
    const negRe = /\b(avoid|not recommended|unreliable|poor quality|lacks?|complaint|lawsuit|inferior)\b|不推荐|避坑|差评/i;
    const posRe = /\b(recommend|recommended|leading|trusted|top|best|reliable|certified|strong|notable|well-known)\b|推荐|首选|可靠|领先/i;
    const isNeg = negRe.test(ctx);
    const isPos = posRe.test(ctx);
    if (isNeg && !isPos) {
      sentiment = 'negative';
    } else if (isPos || (rankPosition > 0 && rankPosition <= 3)) {
      sentiment = 'positive';
      recommended = true;
    }
  }

  // 竞品命中检测 + 区分“已验证引用源（verified）”与“仅文本提及（unverified）”
  const competitorHits = [];
  for (const comp of profile.competitors || []) {
    const compDomain = registrableDomain(comp);
    const compLabel = String(comp || '').trim();
    const compCore = (compDomain ? compDomain.split('.')[0] : compLabel).toLowerCase();
    if (!compCore || compCore.length < 2) continue;
    const hitCiteUrls = compDomain
      ? citations.filter((c) => registrableDomain(c.url) === compDomain).map((c) => c.url)
      : [];
    const hitText = lower.includes(compDomain || compCore) || new RegExp(`(?<![a-z0-9])${escapeRegExp(compCore)}(?![a-z0-9])`, 'i').test(text);
    if (hitText || hitCiteUrls.length > 0) {
      competitorHits.push({
        name: compLabel,
        domain: compDomain,
        verified: hitCiteUrls.length > 0,
        citedUrls: hitCiteUrls.slice(0, 3),
      });
    }
  }

  return {
    mentioned,
    recommended,
    citedOwnSite,
    citedOwnUrls,
    rankPosition,
    mentionCount,
    sentiment,
    citations,
    competitorHits,
  };
}

async function callSingleChannel(channel, promptText, country) {
  const meta = CHANNEL_META[channel] || { channelType: 'grounded_api', platform: channel, label: channel };

  if (channel === 'google_aio') {
    const data = await dfsSerpGoogleAi(promptText, country, 15);
    const aio = data?.ai_overview;
    if (!aio || !aio.present) {
      return {
        status: 'no_answer',
        channelType: meta.channelType,
        engine: meta.label,
        modelName: 'google-ai-overview',
        answer: '',
        citations: [],
        fanOutQueries: data?.people_also_ask || [],
        costUsd: Number(data?.cost || 0),
        rawPayload: data,
      };
    }
    return {
      status: 'ok',
      channelType: meta.channelType,
      engine: meta.label,
      modelName: 'google-ai-overview',
      answer: String(aio.markdown || aio.text || ''),
      citations: aio.references || [],
      fanOutQueries: data?.people_also_ask || [],
      costUsd: Number(data?.cost || 0),
      rawPayload: data,
    };
  }

  if (channel === 'chatgpt_api' || channel === 'gemini_api' || channel === 'perplexity_api' || channel === 'claude_api') {
    const data = await dfsLlmResponsesLive({ prompt: promptText, platform: meta.platform, country });
    return {
      status: data?.answer ? 'ok' : 'no_answer',
      channelType: meta.channelType,
      engine: meta.label,
      modelName: String(data?.model_name || meta.platform),
      answer: String(data?.answer || ''),
      citations: data?.citations || [],
      fanOutQueries: data?.fan_out_queries || [],
      costUsd: Number(data?.cost || 0),
      rawPayload: data,
    };
  }

  if (channel === 'chatgpt_web' || channel === 'gemini_web') {
    const data = await dfsLlmScraperLive({ keyword: promptText, platform: meta.platform, country });
    return {
      status: data?.answer ? 'ok' : 'no_answer',
      channelType: meta.channelType,
      engine: meta.label,
      modelName: String(data?.model_name || `${meta.platform}-web`),
      answer: String(data?.answer || ''),
      citations: data?.citations || [],
      fanOutQueries: data?.fan_out_queries || [],
      costUsd: Number(data?.cost || 0),
      rawPayload: data,
    };
  }

  if (channel === 'gateway_grounded') {
    const ep = resolveLlmProbeEndpoints().find((e) => e.grounded);
    if (!ep) throw new Error('未配置支持联网搜索的第三方网关（如 Perplexity Sonar 或 OpenRouter 联网模型）');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const res = await fetch(`${ep.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ep.apiKey}` },
        body: JSON.stringify({
          model: ep.model,
          temperature: 0.2,
          messages: [{ role: 'user', content: promptText }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`网关请求失败 HTTP ${res.status}`);
      const data = await res.json();
      const answer = String(data?.choices?.[0]?.message?.content || '');
      const urlMatches = answer.match(/https?:\/\/[^\s)\]>"']+/gi) || [];
      const citations = [...(Array.isArray(data?.citations) ? data.citations : []), ...urlMatches];
      return {
        status: answer ? 'ok' : 'no_answer',
        channelType: 'grounded_api',
        engine: ep.engineLabel,
        modelName: ep.model,
        answer,
        citations,
        fanOutQueries: [],
        costUsd: 0.005,
        rawPayload: data,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`未知监测通道：${channel}`);
}

/**
 * 并发池执行器：避免大量串行阻塞与上游限流
 */
async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

/**
 * 执行一轮完整的多通道 AI 可见度监测（绝不伪造回退；落盘完整样本快照）
 */
export async function executeMonitorRun(projectId, options = {}) {
  const profile = getProjectProfile(projectId);
  const allPrompts = listTrackingPrompts(projectId).filter((p) => p.enabled);
  const selectedIds = Array.isArray(options.promptIds) && options.promptIds.length ? new Set(options.promptIds) : null;
  const skipRecentDays = Number(options.skipRecentDays || 0);
  const cutoffIso = skipRecentDays > 0 ? new Date(Date.now() - skipRecentDays * 86400000).toISOString() : '';

  const prompts = allPrompts
    .filter((p) => (!selectedIds || selectedIds.has(p.id)))
    .filter((p) => !cutoffIso || !p.lastCheckedAt || p.lastCheckedAt < cutoffIso)
    .slice(0, Number(options.maxPrompts || 30));

  if (!prompts.length) {
    throw new Error('没有符合条件的待测 Prompt（请先添加/启用问题，或取消「跳过近 7 天已采」筛选）。');
  }

  const channels =
    Array.isArray(options.channels) && options.channels.length ? options.channels : DEFAULT_MONITOR_CHANNELS;
  const repeats = Math.max(1, Math.min(3, Number(options.repeats || 1)));
  const estimate = await estimateMonitorCost({ promptCount: prompts.length, channels, repeats, checkBalance: false });

  const runId = createMonitorRun(projectId, {
    triggerType: options.triggerType || 'manual',
    channels,
    promptCount: prompts.length,
    estimatedCostUsd: estimate.estimatedCostUsd,
  });

  const tasks = [];
  for (const p of prompts) {
    for (const ch of channels) {
      for (let r = 0; r < repeats; r += 1) {
        tasks.push({ prompt: p, channel: ch, repeatIndex: r });
      }
    }
  }

  const samplesDir = projectSamplesDir(projectId, runId);
  const ownUrlCounts = new Map();
  let validCount = 0;
  let errorCount = 0;
  let mentionCountTotal = 0;
  let recommendCountTotal = 0;
  let citedCountTotal = 0;
  let actualCostUsd = 0;
  const perPromptValid = new Map();

  await mapWithConcurrency(tasks, 4, async ({ prompt, channel, repeatIndex }) => {
    const sampleId = randomUUID();
    const meta = CHANNEL_META[channel] || { channelType: 'grounded_api', label: channel };
    try {
      const out = await callSingleChannel(channel, prompt.promptText, prompt.country);
      actualCostUsd += Number(out.costUsd || 0);
      const snapshotFile = join(samplesDir, `${sampleId}.json`);
      writeFileSync(
        snapshotFile,
        JSON.stringify(
          {
            sampleId,
            runId,
            promptId: prompt.id,
            promptText: prompt.promptText,
            channel,
            repeatIndex,
            country: prompt.country,
            collectedAt: new Date().toISOString(),
            status: out.status,
            answer: out.answer,
            citations: out.citations,
            fanOutQueries: out.fanOutQueries,
            costUsd: out.costUsd,
          },
          null,
          2
        ),
        'utf8'
      );

      if (out.status !== 'ok') {
        insertMonitorSample(projectId, {
          id: sampleId,
          runId,
          promptId: prompt.id,
          promptText: prompt.promptText,
          topicId: prompt.topicId,
          channelType: out.channelType,
          engine: out.engine,
          modelName: out.modelName,
          country: prompt.country,
          language: prompt.language,
          status: 'no_answer',
          fanOutQueries: out.fanOutQueries,
          snapshotPath: `samples/${runId}/${sampleId}.json`,
          costUsd: out.costUsd,
        });
        return;
      }

      const evalRes = evaluateAnswerDeterministic(out.answer, out.citations, profile);
      validCount += 1;
      if (evalRes.mentioned) mentionCountTotal += 1;
      if (evalRes.recommended) recommendCountTotal += 1;
      if (evalRes.citedOwnSite) {
        citedCountTotal += 1;
        for (const u of evalRes.citedOwnUrls) ownUrlCounts.set(u, (ownUrlCounts.get(u) || 0) + 1);
      }

      const pAgg = perPromptValid.get(prompt.id) || { total: 0, mentions: 0, cited: false };
      pAgg.total += 1;
      if (evalRes.mentioned) pAgg.mentions += 1;
      if (evalRes.citedOwnSite) pAgg.cited = true;
      perPromptValid.set(prompt.id, pAgg);

      insertMonitorSample(projectId, {
        id: sampleId,
        runId,
        promptId: prompt.id,
        promptText: prompt.promptText,
        topicId: prompt.topicId,
        channelType: out.channelType,
        engine: out.engine,
        modelName: out.modelName,
        country: prompt.country,
        language: prompt.language,
        status: 'ok',
        ...evalRes,
        fanOutQueries: out.fanOutQueries,
        answerExcerpt: out.answer.slice(0, 1200),
        snapshotPath: `samples/${runId}/${sampleId}.json`,
        costUsd: out.costUsd,
      });
    } catch (err) {
      errorCount += 1;
      insertMonitorSample(projectId, {
        id: sampleId,
        runId,
        promptId: prompt.id,
        promptText: prompt.promptText,
        topicId: prompt.topicId,
        channelType: meta.channelType,
        engine: meta.label,
        country: prompt.country,
        language: prompt.language,
        status: 'error',
        errorMessage: String(err?.message || err).slice(0, 300),
      });
    }
  });

  for (const [pid, agg] of perPromptValid.entries()) {
    recordPromptCheckStats(projectId, pid, Math.round((agg.mentions / agg.total) * 100), agg.cited);
  }
  if (ownUrlCounts.size > 0) {
    upsertOwnedPages(
      projectId,
      [...ownUrlCounts.entries()].map(([url, aiCitedCount]) => ({ url, aiCitedCount }))
    );
  }

  const mentionRate = validCount > 0 ? Math.round((mentionCountTotal / validCount) * 100) : null;
  const recommendedRate = validCount > 0 ? Math.round((recommendCountTotal / validCount) * 100) : null;
  const citationRate = validCount > 0 ? Math.round((citedCountTotal / validCount) * 100) : null;
  const finalStatus = validCount === 0 && errorCount > 0 ? 'failed' : 'completed';

  finishMonitorRun(projectId, runId, {
    status: finalStatus,
    validSampleCount: validCount,
    errorSampleCount: errorCount,
    mentionRate,
    recommendedRate,
    citationRate,
    actualCostUsd: Number(actualCostUsd.toFixed(4)),
    summary: { totalTasks: tasks.length, validCount, errorCount },
  });

  return {
    runId,
    status: finalStatus,
    validSampleCount: validCount,
    errorSampleCount: errorCount,
    mentionRate,
    recommendedRate,
    citationRate,
    actualCostUsd: Number(actualCostUsd.toFixed(4)),
    samples: listMonitorSamples(projectId, runId),
  };
}

/**
 * Prompt Explorer：单题实时多引擎对比与 fanOutQueries 检索词反查（不混入定期追踪 KPI）
 */
export async function exploreSinglePrompt(projectId, { promptText, country = 'US', channels = ['google_aio', 'chatgpt_api', 'perplexity_api'] }) {
  const q = String(promptText || '').trim();
  if (!q) throw new Error('请输入要实时测试的客户问题');
  const profile = getProjectProfile(projectId);
  const results = await mapWithConcurrency(channels.slice(0, 4), 4, async (ch) => {
    const meta = CHANNEL_META[ch] || { channelType: 'grounded_api', label: ch };
    try {
      const out = await callSingleChannel(ch, q, country);
      const evalRes = out.status === 'ok' ? evaluateAnswerDeterministic(out.answer, out.citations, profile) : null;
      return {
        channel: ch,
        engine: out.engine,
        channelType: out.channelType,
        modelName: out.modelName,
        status: out.status,
        answer: out.answer,
        citations: evalRes?.citations || normalizeCitationObjects(out.citations),
        fanOutQueries: out.fanOutQueries || [],
        mentioned: evalRes?.mentioned || false,
        recommended: evalRes?.recommended || false,
        citedOwnSite: evalRes?.citedOwnSite || false,
        competitorHits: evalRes?.competitorHits || [],
        costUsd: Number(out.costUsd || 0),
      };
    } catch (err) {
      return {
        channel: ch,
        engine: meta.label,
        channelType: meta.channelType,
        status: 'error',
        errorMessage: String(err?.message || err),
        answer: '',
        citations: [],
        fanOutQueries: [],
        costUsd: 0,
      };
    }
  });
  return { promptText: q, country, exploredAt: new Date().toISOString(), results };
}
