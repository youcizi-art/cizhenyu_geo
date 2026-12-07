/**
 * 模块 02：用户问题与搜索意图研究（Prompt Research + Topic Hub + CMS 页面自动映射）
 * 融合四类真实数据源：DataForSEO LLM Mentions、Google SERP PAA、AI Keyword Volume、GSC 查询词与项目关键词池。
 */
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import {
  addTrackingPrompts,
  getProjectProfile,
  listPromptTopics,
  listTrackingPrompts,
  updateTrackingPrompt,
  upsertPromptTopic,
} from '../core/db-queries.mjs';
import { getSeoSnapshot, listOwnedPages } from '../core/db-records.mjs';
import {
  dfsAiKeywordVolume,
  dfsLlmMentionsSearch,
  dfsSerpGoogleAi,
} from '../integrations/dfs-client.mjs';
import { syncCmsOwnedPages } from '../integrations/cms-crm.mjs';
import {
  extractKeywordSeedsFromPoolText,
  getKeywordPoolArtifact,
  registrableDomain,
} from '../integrations/search-crawl.mjs';

const INTENT_RULES = [
  { intent: 'product_comparison', label: '产品对比', re: /\bvs\b|\bversus\b|\balternative|\bcompare|对比|替代/i },
  { intent: 'supplier_eval', label: '供应商评估', re: /\bevaluate\b|\baudit\b|\bcertif|\breliable\b|验厂|评估|资质/i },
  { intent: 'sourcing', label: '采购需求', re: /\bsupplier|\bmanufacturer|\bfactory|\bimport|\bwholesale|\bMOQ\b|供应商|厂家|采购|批发/i },
  { intent: 'technical', label: '产品技术', re: /\bhow does\b|\bspec|\btolerance|\bmaterial|\bstandard|参数|原理|技术/i },
  { intent: 'product_selection', label: '产品选择', re: /\bbest\b|\bwhich\b|\btop\s+\d+|推荐|选哪/i },
  { intent: 'business_decision', label: '商业决策', re: /\bcost\b|\bpricing\b|\bROI\b|\bmargin|\bretailer|成本|报价|利润/i },
  { intent: 'product_cognition', label: '产品认知', re: /\bwhat is\b|\bdefine\b|\bmeaning\b|是什么|定义/i },
];

export function classifyPromptIntent(text) {
  for (const r of INTENT_RULES) {
    if (r.re.test(String(text || ''))) return r;
  }
  return { intent: 'sourcing', label: '采购需求' };
}

function stageForIntent(intent) {
  if (intent === 'product_cognition' || intent === 'technical') return 'discovery';
  if (intent === 'supplier_eval' || intent === 'sourcing') return 'shortlist';
  return 'comparison';
}

/**
 * 基于真实 DataForSEO（LLM Mentions + Google PAA + AI 搜索量）挖掘目标品类问题与高频被引域
 */
export async function researchRealPrompts(projectId, { seedKeywords = [], country = 'US', platform = 'google' } = {}) {
  const profile = getProjectProfile(projectId);
  let seeds = Array.isArray(seedKeywords) ? seedKeywords.map((s) => String(s || '').trim()).filter(Boolean) : [];

  if (!seeds.length) {
    const kp = await getKeywordPoolArtifact(projectId);
    if (kp.found) seeds = extractKeywordSeedsFromPoolText(kp.content, 5);
  }
  if (!seeds.length) {
    seeds = (profile.coreProducts || []).slice(0, 3);
  }
  if (!seeds.length && profile.industry) {
    seeds = [profile.industry];
  }
  if (!seeds.length) {
    throw new Error('请先输入 1–3 个核心品类短词，或在品牌资料中填写主营产品后再进行问题挖掘。');
  }

  const chosenSeeds = seeds.slice(0, 3);
  const candidates = new Map();
  const topDomains = new Map();
  const errors = [];
  const ownReg = registrableDomain(profile.siteUrl);

  for (const seed of chosenSeeds) {
    // 1) DataForSEO LLM Mentions（真实 AI 题库与被引源）
    try {
      const mRes = await dfsLlmMentionsSearch({ keyword: seed, platform, country, limit: 25 });
      for (const row of mRes?.rows || []) {
        const q = String(row.question || '').trim();
        if (!q || q.length < 8) continue;
        const key = q.toLowerCase();
        const intent = classifyPromptIntent(q);
        const sources = (row.sources || []).map((s) => ({ url: s.url, domain: registrableDomain(s.domain || s.url), title: s.title }));
        for (const s of sources) {
          if (s.domain) topDomains.set(s.domain, (topDomains.get(s.domain) || 0) + 1);
        }
        if (!candidates.has(key)) {
          candidates.set(key, {
            promptText: q,
            seed,
            source: `dfs_llm_mentions_${platform}`,
            intentType: intent.intent,
            intentLabel: intent.label,
            stage: stageForIntent(intent.intent),
            country,
            aiSearchVolume: Number(row.ai_search_volume || 0),
            ownDomainCited: Boolean(ownReg && sources.some((s) => s.domain === ownReg)),
            sources: sources.slice(0, 5),
          });
        }
      }
    } catch (err) {
      errors.push(`LLM Mentions (${seed}): ${String(err?.message || err)}`);
    }

    // 2) Google SERP PAA + AI Overview 引用（免费附带真实追问）
    try {
      const sRes = await dfsSerpGoogleAi(seed, country, 10);
      for (const q of sRes?.people_also_ask || []) {
        const key = q.toLowerCase();
        if (!candidates.has(key)) {
          const intent = classifyPromptIntent(q);
          candidates.set(key, {
            promptText: q,
            seed,
            source: 'google_paa',
            intentType: intent.intent,
            intentLabel: intent.label,
            stage: stageForIntent(intent.intent),
            country,
            aiSearchVolume: 0,
            ownDomainCited: false,
            sources: [],
          });
        }
      }
    } catch (err) {
      errors.push(`Google PAA (${seed}): ${String(err?.message || err)}`);
    }
  }

  // 3) 可选补充 AI 关键词热度
  let aiVolumes = [];
  try {
    const vRes = await dfsAiKeywordVolume(chosenSeeds, country);
    aiVolumes = vRes?.rows || [];
  } catch (err) {
    errors.push(`AI 词量：${String(err?.message || err)}`);
  }

  const list = [...candidates.values()].sort((a, b) => b.aiSearchVolume - a.aiSearchVolume);
  const topCitedDomains = [...topDomains.entries()]
    .map(([domain, count]) => ({ domain, count, isOwn: domain === ownReg }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  return {
    seeds: chosenSeeds,
    country,
    platform,
    provenanceNote: '候选问题来自 DataForSEO LLM Mentions 数据集与 Google People Also Ask，非平台内部私密日志；采纳进追踪库后再执行定期实测。',
    candidates: list,
    topCitedDomains,
    aiVolumes,
    errors,
  };
}

/**
 * 将 GSC 高展现查询词导入为追踪 Prompt
 */
export function importGscQueriesToPrompts(projectId, { minImpressions = 1, limit = 20, topicId = '' } = {}) {
  const snap = getSeoSnapshot(projectId);
  const country = getProjectProfile(projectId).targetCountries?.[0] || 'US';
  const items = (snap.queries || [])
    .filter((q) => q.query && Number(q.impressions || 0) >= minImpressions)
    .slice(0, limit)
    .map((q) => {
      const intent = classifyPromptIntent(q.query);
      return {
        topicId,
        promptText: String(q.query).trim(),
        persona: 'search',
        stage: stageForIntent(intent.intent),
        intentType: intent.intent,
        country,
        tags: ['gsc-import'],
      };
    });
  if (!items.length) return { added: 0, prompts: listTrackingPrompts(projectId), message: '暂无可导入的 GSC 查询词，请先刷新 SEO 快照。' };
  const res = addTrackingPrompts(projectId, items);
  return { added: res.added, prompts: res.prompts, message: `已从 GSC 导入 ${res.added} 条真实查询词` };
}

/**
 * 自动将 Prompt 映射到 CMS 现网页面（区分“已有页可改造”与“缺页需新建”）
 */
export async function mapPromptsToOwnedPages(projectId, { refreshCms = false } = {}) {
  if (refreshCms) {
    try {
      await syncCmsOwnedPages(projectId);
    } catch {
      // CMS 离线时用本地已同步页面
    }
  }
  const pages = listOwnedPages(projectId);
  const prompts = listTrackingPrompts(projectId);
  let mappedCount = 0;

  for (const p of prompts) {
    const words = p.promptText
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    let bestPage = null;
    let bestScore = 0;
    for (const pg of pages) {
      const hay = `${pg.title} ${pg.slug} ${pg.url}`.toLowerCase();
      let hits = 0;
      for (const w of words) if (hay.includes(w)) hits += 1;
      if (hits > bestScore) {
        bestScore = hits;
        bestPage = pg;
      }
    }
    if (bestPage && bestScore >= 2) {
      updateTrackingPrompt(projectId, p.id, { mappedPageUrl: bestPage.url, mappedCmsId: bestPage.cmsEntityId });
      mappedCount += 1;
    }
  }
  return { mappedCount, totalPrompts: prompts.length, ownedPageCount: pages.length, prompts: listTrackingPrompts(projectId) };
}

/**
 * 沉淀研究工件到 Deploy 项目工件池（geo-prompt-db / geo-intent-map / geo-topic-plan）
 */
export async function publishResearchArtifacts(projectId) {
  const prompts = listTrackingPrompts(projectId);
  const topics = listPromptTopics(projectId);
  if (!prompts.length) throw new Error('当前题库为空，请先挖掘或添加 Prompt。');

  const buckets = new Map();
  for (const p of prompts) {
    const r = classifyPromptIntent(p.promptText);
    const cur = buckets.get(r.intent) || { intent: r.intent, label: r.label, promptCount: 0, examplePrompts: [] };
    cur.promptCount += 1;
    if (cur.examplePrompts.length < 4) cur.examplePrompts.push(p.promptText);
    buckets.set(r.intent, cur);
  }
  const intentMap = { summary: `已归类 ${prompts.length} 条 Prompt，覆盖 ${buckets.size} 类意图。`, intents: [...buckets.values()] };
  const topicPlan = {
    summary: `共 ${prompts.length} 条问题，其中 ${prompts.filter((p) => p.mappedPageUrl).length} 条已映射现网页面（可旧页改造），${prompts.filter((p) => !p.mappedPageUrl).length} 条为缺口待新建。`,
    topics: prompts.slice(0, 50).map((p, i) => ({
      title: p.promptText.slice(0, 96),
      intent: p.intentType,
      contentType: p.mappedPageUrl ? 'page_refresh' : p.intentType === 'product_comparison' ? 'comparison_guide' : 'buying_guide',
      targetPrompt: p.promptText,
      mappedPageUrl: p.mappedPageUrl || '',
      priority: i + 1,
    })),
  };
  const promptDb = { generatedAt: new Date().toISOString(), topicCount: topics.length, count: prompts.length, topics, prompts };

  try {
    await Promise.all([
      upsertProjectArtifact({ projectId, sourceId: 'geo-research', sourceName: 'GEO Research', outputKey: 'prompt-db', label: 'GEO Prompt 数据库', fileName: 'geo-prompt-db.json', format: 'json', tags: ['geo-prompt-db', 'geo-prompts'], content: promptDb }),
      upsertProjectArtifact({ projectId, sourceId: 'geo-research', sourceName: 'GEO Research', outputKey: 'intent-map', label: '用户搜索意图分类表', fileName: 'geo-intent-map.json', format: 'json', tags: ['geo-intent-map'], content: intentMap }),
      upsertProjectArtifact({ projectId, sourceId: 'geo-research', sourceName: 'GEO Research', outputKey: 'topic-plan', label: 'GEO 内容选题规划表', fileName: 'geo-topic-plan.json', format: 'json', tags: ['geo-topic-plan'], content: topicPlan }),
    ]);
    return { mode: 'artifact', promptDb, intentMap, topicPlan };
  } catch (err) {
    return { mode: 'local_only', promptDb, intentMap, topicPlan, artifactError: String(err?.message || err) };
  }
}

export { upsertPromptTopic };
