/**
 * DataForSEO v1.2 集成层（经 Deploy 能力桥调用 dataforseo MCP）
 * 覆盖：账户余额、Google SERP + AI Overview + PAA、LLM Mentions（搜索/Top域名/Top页面）、
 * AI 关键词搜索量、LLM Responses Live（四平台联网）、LLM Scraper Live（消费者界面）、域名与外链概览。
 */
import { callMcpTool } from '../core/bridge-client.mjs';

export const COUNTRY_LOCATIONS = {
  US: { location: 'United States', locationCode: 2840, language: 'en', languageName: 'English' },
  GB: { location: 'United Kingdom', locationCode: 2826, language: 'en', languageName: 'English' },
  DE: { location: 'Germany', locationCode: 2276, language: 'de', languageName: 'German' },
  FR: { location: 'France', locationCode: 2250, language: 'fr', languageName: 'French' },
  CA: { location: 'Canada', locationCode: 2124, language: 'en', languageName: 'English' },
  AU: { location: 'Australia', locationCode: 2036, language: 'en', languageName: 'English' },
  JP: { location: 'Japan', locationCode: 2392, language: 'ja', languageName: 'Japanese' },
  AE: { location: 'United Arab Emirates', locationCode: 2784, language: 'en', languageName: 'English' },
  BR: { location: 'Brazil', locationCode: 2076, language: 'pt', languageName: 'Portuguese' },
  MX: { location: 'Mexico', locationCode: 2484, language: 'es', languageName: 'Spanish' },
};

// 单次调用参考估算单价（USD），用于运行前透明预估
export const CHANNEL_UNIT_COST_USD = {
  google_aio: 0.004,
  chatgpt_api: 0.012,
  gemini_api: 0.008,
  perplexity_api: 0.01,
  claude_api: 0.015,
  chatgpt_web: 0.04,
  gemini_web: 0.04,
  gateway_grounded: 0.005,
};

export const DEFAULT_MONITOR_CHANNELS = ['google_aio', 'chatgpt_api', 'perplexity_api'];

export function resolveCountryGeo(country = 'US') {
  const code = String(country || 'US').trim().toUpperCase();
  return COUNTRY_LOCATIONS[code] || COUNTRY_LOCATIONS.US;
}

export function unwrapMcpResult(res) {
  let raw = res?.data !== undefined ? res.data : res?.result !== undefined ? res.result : res;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ok: false, error: raw };
    }
  }
  if (raw && typeof raw === 'object' && Array.isArray(raw.content)) {
    const text = raw.content.find((c) => c?.type === 'text')?.text;
    if (typeof text === 'string') {
      try {
        raw = JSON.parse(text);
      } catch {
        return { ok: false, error: text };
      }
    }
  }
  if (raw && typeof raw === 'object' && raw.ok === false && raw.error) {
    throw new Error(String(raw.error));
  }
  return raw?.result !== undefined && raw?.ok === true ? raw.result : raw;
}

async function callDfs(mcpTool, args = {}, timeoutMs = 45000) {
  const res = await callMcpTool('dataforseo', mcpTool, args, timeoutMs);
  return unwrapMcpResult(res);
}

export async function dfsAccountStatus() {
  return callDfs('dfs_account', {}, 15000);
}

export async function dfsSerpGoogleAi(keyword, country = 'US', depth = 15) {
  const geo = resolveCountryGeo(country);
  return callDfs(
    'dfs_serp_google_ai',
    { keyword, location: geo.location, language: 'en', depth, include_ai_overview: true },
    45000
  );
}

export async function dfsAiKeywordVolume(keywords, country = 'US') {
  const geo = resolveCountryGeo(country);
  return callDfs('dfs_ai_keyword_volume', { keywords, location: geo.location, language: 'en' }, 45000);
}

export async function dfsBulkSearchVolume(keywords, country = 'US') {
  const geo = resolveCountryGeo(country);
  return callDfs('dfs_bulk_search_volume', { keywords, location: geo.location, language: 'en' }, 45000);
}

export async function dfsLlmMentionsSearch({ domain = '', keyword = '', platform = 'google', country = 'US', limit = 30 }) {
  const geo = resolveCountryGeo(country);
  return callDfs(
    'dfs_llm_mentions_search',
    { domain, keyword, platform, location_code: geo.locationCode, language_name: 'English', limit },
    45000
  );
}

export async function dfsLlmMentionsTopDomains({ domain = '', keyword = '', platform = 'google', mode = 'domains', country = 'US', limit = 30 }) {
  const geo = resolveCountryGeo(country);
  return callDfs(
    'dfs_llm_mentions_top_domains',
    { domain, keyword, platform, mode, location_code: geo.locationCode, language_name: 'English', limit },
    45000
  );
}

export async function dfsLlmResponsesLive({ prompt, platform = 'chat_gpt', country = 'US', modelName = '' }) {
  return callDfs(
    'dfs_llm_responses_live',
    {
      prompt,
      platform,
      model_name: modelName || undefined,
      web_search: true,
      web_search_country_iso_code: String(country || 'US').toUpperCase(),
      max_output_tokens: 1024,
    },
    90000
  );
}

export async function dfsLlmScraperLive({ keyword, platform = 'chat_gpt', country = 'US' }) {
  const geo = resolveCountryGeo(country);
  return callDfs(
    'dfs_llm_scraper_live',
    { keyword, platform, location: geo.location, language: 'en', force_web_search: true },
    140000
  );
}

export async function dfsDomainRankOverview(domain, country = 'US') {
  const geo = resolveCountryGeo(country);
  return callDfs('dfs_domain_rank_overview', { domain, location: geo.location, language: 'en' }, 30000);
}

export async function dfsBacklinksSummary(domain) {
  return callDfs('dfs_backlinks_summary', { domain }, 30000);
}

/**
 * 透明估算本轮监测的 DataForSEO 预估费用，并可选查询当前账户余额
 */
export async function estimateMonitorCost({ promptCount, channels = DEFAULT_MONITOR_CHANNELS, repeats = 1, checkBalance = true }) {
  const n = Math.max(0, Number(promptCount || 0));
  const k = Math.max(1, Math.min(5, Number(repeats || 1)));
  const activeChannels = Array.isArray(channels) && channels.length ? channels : DEFAULT_MONITOR_CHANNELS;

  const breakdown = activeChannels.map((ch) => {
    const unit = CHANNEL_UNIT_COST_USD[ch] ?? 0.01;
    const calls = n * k;
    return {
      channel: ch,
      calls,
      unitUsd: unit,
      subtotalUsd: Number((calls * unit).toFixed(4)),
      isScraper: ch.endsWith('_web'),
    };
  });
  const totalUsd = Number(breakdown.reduce((s, x) => s + x.subtotalUsd, 0).toFixed(4));

  let balanceUsd = null;
  let balanceError = '';
  if (checkBalance) {
    try {
      const acc = await dfsAccountStatus();
      balanceUsd = acc?.balance_usd != null ? Number(acc.balance_usd) : null;
    } catch (err) {
      balanceError = String(err?.message || err);
    }
  }

  return {
    promptCount: n,
    repeats: k,
    channels: activeChannels,
    breakdown,
    estimatedCostUsd: totalUsd,
    balanceUsd,
    balanceError,
    sufficientBalance: balanceUsd == null ? null : balanceUsd >= totalUsd,
  };
}
