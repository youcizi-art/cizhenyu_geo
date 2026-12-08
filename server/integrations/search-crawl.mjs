/**
 * GSC / Bing / Firecrawl / 项目工件池集成层 + 域名规范化与信源分类工具
 */
import {
  callMcpTool,
  ensureArtifact,
  getLatestArtifact,
  listProjectArtifacts,
  readProjectArtifact,
  upsertProjectArtifact,
} from '../core/bridge-client.mjs';
import { addTrackingPrompts, getProjectProfile, saveProjectProfile } from '../core/db-queries.mjs';
import { getSeoSnapshot, saveSeoSnapshot, upsertOwnedPages } from '../core/db-records.mjs';
import { dfsBulkSearchVolume, unwrapMcpResult } from './dfs-client.mjs';
import { fetchCrmStatsAndGaSafe, resolveCrmSiteId } from './cms-crm.mjs';

const FORUM_DOMAINS = ['reddit.com', 'quora.com', 'stackexchange.com', 'stackoverflow.com', 'zhihu.com', 'discourse.org'];
const DIRECTORY_DOMAINS = [
  'g2.com', 'capterra.com', 'trustpilot.com', 'thomasnet.com', 'alibaba.com',
  'made-in-china.com', 'globalsources.com', 'kompass.com', 'europages.com', 'clutch.co', 'crunchbase.com',
];
const REVIEW_URL_RE = /\b(best|top-\d+|review|reviews|vs|versus|compare|comparison|alternative|alternatives|buyers?-guide)\b/i;

export function safeHostname(urlStr) {
  if (!urlStr) return '';
  try {
    const normalized = /^https?:\/\//i.test(urlStr) ? urlStr : `https://${urlStr}`;
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * 归一到可注册主域（合并 blog.example.com / www.example.com -> example.com）
 */
export function registrableDomain(urlOrHost) {
  const host = safeHostname(urlOrHost);
  if (!host) return '';
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return host;
  const multiTld = new Set(['co.uk', 'com.cn', 'com.au', 'co.jp', 'com.br', 'com.mx', 'org.uk']);
  const tail2 = parts.slice(-2).join('.');
  if (multiTld.has(tail2) && parts.length >= 3) return parts.slice(-3).join('.');
  return tail2;
}

/**
 * Follow-the-Citations 信源五分类
 */
export function classifyCitationDomain(domain, sampleUrl = '', ownDomain = '', competitorDomains = []) {
  const d = registrableDomain(domain || sampleUrl);
  if (!d) return 'editorial_media';
  if (ownDomain && d === registrableDomain(ownDomain)) return 'own_site';
  if (competitorDomains.some((c) => registrableDomain(c) === d)) return 'competitor_owned';
  if (FORUM_DOMAINS.some((f) => d === f || d.endsWith(`.${f}`))) return 'forum_community';
  if (DIRECTORY_DOMAINS.some((dir) => d === dir || d.endsWith(`.${dir}`))) return 'directory_assoc';
  if (REVIEW_URL_RE.test(String(sampleUrl || ''))) return 'list_review';
  return 'editorial_media';
}

export function resolveGscProperty(profile = {}) {
  const explicit = String(profile.gscProperty || '').trim();
  if (explicit) return explicit;
  const host = safeHostname(profile.siteUrl);
  return host ? `sc-domain:${host}` : '';
}

function normalizeGscRows(payload) {
  const data = payload?.rows || payload?.data?.rows || payload?.result?.rows || payload;
  if (!Array.isArray(data)) return [];
  return data.slice(0, 40).map((r) => ({
    query: Array.isArray(r.keys) ? String(r.keys[0] || '') : String(r.query || ''),
    page: Array.isArray(r.keys) ? String(r.keys[0] || '') : String(r.page || ''),
    clicks: Number(r.clicks || 0),
    impressions: Number(r.impressions || 0),
    ctr: Number(r.ctr || 0),
    position: Number(r.position || 0),
  }));
}

/**
 * 刷新 SEO + AI 引流快照（GSC + DataForSEO 搜索量 + CRM/GA 状态），并同步 GSC 页面到 owned_pages
 */
export async function refreshSeoAndReferralSnapshot(projectId, options = {}) {
  const profile = getProjectProfile(projectId);
  const gscProperty = String(options.gscProperty || resolveGscProperty(profile) || '').trim();
  if (gscProperty && profile.gscProperty !== gscProperty) {
    saveProjectProfile(projectId, { gscProperty });
  }

  const errors = [];
  let queries = [];
  let pages = [];
  let volumes = [];

  if (gscProperty) {
    try {
      const qRes = unwrapMcpResult(
        await callMcpTool('gsc', 'gsc_top_queries', { site_url: gscProperty, days: Number(options.days || 28), row_limit: 35 }, 35000)
      );
      queries = normalizeGscRows(qRes);
    } catch (err) {
      errors.push(`GSC 查询词：${String(err?.message || err)}`);
    }
    try {
      const pRes = unwrapMcpResult(
        await callMcpTool('gsc', 'gsc_top_pages', { site_url: gscProperty, days: Number(options.days || 28), row_limit: 30 }, 35000)
      );
      pages = normalizeGscRows(pRes).map((r) => ({ ...r, query: undefined }));
      upsertOwnedPages(
        projectId,
        pages.filter((p) => p.page).map((p) => ({
          url: p.page,
          gscClicks: p.clicks,
          gscImpressions: p.impressions,
          gscPosition: p.position,
        }))
      );
    } catch (err) {
      errors.push(`GSC 页面：${String(err?.message || err)}`);
    }
  } else {
    errors.push('未配置 GSC 属性（gscProperty 或官网域名）');
  }

  const topKeywords = [...new Set(queries.map((q) => q.query).filter(Boolean))].slice(0, 20);
  if (topKeywords.length) {
    try {
      const vRes = await dfsBulkSearchVolume(topKeywords, profile.targetCountries?.[0] || 'US');
      volumes = (Array.isArray(vRes?.rows) ? vRes.rows : []).map((r) => ({
        keyword: String(r.keyword || ''),
        searchVolume: Number(r.volume || r.search_volume || 0),
        competition: r.competition ?? null,
      }));
    } catch (err) {
      errors.push(`DataForSEO 词量：${String(err?.message || err)}`);
    }
  }

  const aiReferrals = await fetchCrmStatsAndGaSafe(resolveCrmSiteId(profile));
  return saveSeoSnapshot(projectId, {
    gscProperty,
    queries,
    pages,
    volumes,
    aiReferrals,
    errors,
    fetchedAt: new Date().toISOString(),
  });
}

function extractMarkdownText(raw) {
  return String(
    raw?.markdown ||
      raw?.data?.markdown ||
      raw?.result?.data?.markdown ||
      raw?.data?.result?.data?.markdown ||
      raw?.content ||
      raw?.data?.content ||
      raw?.text ||
      ''
  ).trim();
}

/**
 * 本地免费 Crawl4AI 优先抓取渲染正文；仅在 Crawl4AI 不可用或失败时才降级到 Firecrawl 兜底
 */
export async function crawlPageLocalFirst(url, timeoutMs = 18000) {
  try {
    const res = await callMcpTool('crawl4ai', 'crawl_url', { url, mode: 'markdown', max_chars: 12000 }, timeoutMs);
    const md = extractMarkdownText(res) || extractMarkdownText(unwrapMcpResult(res));
    if (md.length > 30) {
      return { ok: true, engine: 'crawl4ai', markdown: md, error: '' };
    }
  } catch (err) {
    const fc = await firecrawlScrapeQuiet(url, timeoutMs);
    if (fc.ok) return { ok: true, engine: 'firecrawl_fallback', markdown: fc.markdown, error: '' };
    return { ok: false, engine: 'none', markdown: '', error: `Crawl4AI 失败(${String(err?.message || err)})，Firecrawl 兜底失败(${fc.error || '无返回'})` };
  }
  const fc = await firecrawlScrapeQuiet(url, timeoutMs);
  if (fc.ok) return { ok: true, engine: 'firecrawl_fallback', markdown: fc.markdown, error: '' };
  return { ok: false, engine: 'none', markdown: '', error: fc.error || 'Crawl4AI 与 Firecrawl 均未返回有效正文' };
}

export async function firecrawlScrapeQuiet(url, timeoutMs = 20000) {
  try {
    const res = await callMcpTool('firecrawl', 'firecrawl_scrape', { url, formats: ['markdown'] }, timeoutMs);
    const md = extractMarkdownText(res) || extractMarkdownText(unwrapMcpResult(res));
    return { ok: md.length > 0, markdown: md };
  } catch (err) {
    return { ok: false, markdown: '', error: String(err?.message || err) };
  }
}

export async function firecrawlSearchQuiet(query, limit = 8) {
  try {
    const raw = unwrapMcpResult(await callMcpTool('firecrawl', 'firecrawl_search', { query, limit }, 22000));
    const items = Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.web) ? raw.web : Array.isArray(raw?.results) ? raw.results : [];
    return { ok: true, items };
  } catch (err) {
    return { ok: false, items: [], error: String(err?.message || err) };
  }
}

/* ---------- 项目工件池（keyword-pool 与企业事实同步） ---------- */

export async function getKeywordPoolArtifact(projectId) {
  try {
    const res = await getLatestArtifact(projectId, 'keyword-pool');
    if (res?.found && res.content) {
      const lines = String(res.content).split(/\r?\n/).filter((l) => l.trim());
      return { found: true, content: String(res.content), preview: lines.slice(0, 12).join('\n'), lineCount: lines.length, artifact: res.artifact };
    }
  } catch {
    // 桥离线忽略
  }
  return { found: false, content: '', preview: '', lineCount: 0, artifact: null };
}

export function extractKeywordSeedsFromPoolText(raw, limit = 30) {
  const out = [];
  const seen = new Set();
  for (const line of String(raw || '').split(/\r?\n/)) {
    const firstCol = line.split(/[,\t|]/)[0]?.replace(/^["'\s#*->]+|["'\s]+$/g, '').trim();
    if (!firstCol || firstCol.length < 3 || /^(keyword|词|关键词|---)/i.test(firstCol)) continue;
    const key = firstCol.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(firstCol);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export async function ensureKeywordPool(projectId, options = {}) {
  const profile = getProjectProfile(projectId);
  return ensureArtifact({
    projectId,
    tag: 'keyword-pool',
    modelId: 'm3-keyword-pool-construction',
    forceRefresh: Boolean(options.forceRefresh),
    inputValues: {
      products: (profile.coreProducts || []).join(', '),
      targetMarkets: (profile.targetCountries || ['US']).join(', '),
      siteUrl: profile.siteUrl || '',
    },
  });
}

export async function syncTruthFromProjectArtifacts(projectId) {
  const cur = getProjectProfile(projectId);
  const artifacts = await listProjectArtifacts(projectId, { latestOnly: true });
  if (!artifacts.length) {
    return { syncedCount: 0, importedPrompts: 0, profile: cur, message: '当前项目工件池尚无已确认上游工件。' };
  }
  let { brandName, siteUrl, industry } = cur;
  const products = new Set(cur.coreProducts);
  const certs = new Set(cur.certifications);
  const facts = new Set(cur.verifiedFacts);
  const comps = new Set(cur.competitors);
  const prompts = [];
  let syncedCount = 0;

  for (const meta of artifacts.slice(0, 12)) {
    const detail = await readProjectArtifact(projectId, meta.artifactId);
    const json = detail?.parsedJson;
    if (!detail?.content && !json) continue;
    syncedCount += 1;
    if (json && typeof json === 'object') {
      if (!brandName && typeof json.brandName === 'string') brandName = json.brandName;
      if (!siteUrl && typeof json.siteUrl === 'string') siteUrl = json.siteUrl;
      if (!industry && typeof json.industry === 'string') industry = json.industry;
      for (const p of json.coreProducts || json.products || []) if (typeof p === 'string') products.add(p.trim());
      for (const c of json.certifications || []) if (typeof c === 'string') certs.add(c.trim());
      for (const f of json.verifiedFacts || []) if (typeof f === 'string') facts.add(f.trim());
      for (const cp of json.competitors || []) if (typeof cp === 'string') comps.add(cp.trim());
      if (Array.isArray(json.prompts)) prompts.push(...json.prompts);
    }
  }
  const saved = saveProjectProfile(projectId, {
    brandName,
    siteUrl,
    industry,
    coreProducts: [...products].filter(Boolean).slice(0, 25),
    certifications: [...certs].filter(Boolean).slice(0, 20),
    verifiedFacts: [...facts].filter(Boolean).slice(0, 30),
    competitors: [...comps].filter(Boolean).slice(0, 20),
  });
  const importedPrompts = prompts.length ? addTrackingPrompts(projectId, prompts).added : 0;
  return { syncedCount, importedPrompts, profile: saved, message: `已从 ${syncedCount} 份工件同步企业资料` };
}

export async function publishTruthToArtifactPool(projectId) {
  const profile = getProjectProfile(projectId);
  return upsertProjectArtifact({
    projectId,
    sourceId: 'geo',
    sourceName: 'SEO·GEO 工作台',
    outputKey: 'geo_truth_base',
    label: `${profile.brandName || '企业'} GEO 事实档案`,
    fileName: 'geo_truth_base.json',
    format: 'json',
    tags: ['geo-truth-base', 'client-profile'],
    content: profile,
  });
}

export { getSeoSnapshot };
