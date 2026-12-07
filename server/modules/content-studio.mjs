/**
 * 模块 05：GEO 内容工厂与质量门禁 v2
 * 1. 支持两种模式：create（新建落地页）与 refresh（拉取 CMS 现网旧页做 GEO 改造）；
 * 2. 彻底移除硬编码假英文套话回退——若业务模型与在线网关均不可用，明确报错引导配置；
 * 3. Quality Gate v2 校验：BLUF 结论块、对比结构、FAQ、JSON-LD、零违规夸大词、零未登记认证、
 *    知识库/原子事实证据绑定、站内内链与现网标题重复度防护。
 */
import { getProjectProfile, listAtomicFacts, listTrackingPrompts } from '../core/db-queries.mjs';
import { getContentDraft, listOwnedPages, upsertContentDraft } from '../core/db-records.mjs';
import { resolveLlmProbeEndpoints } from '../core/paths.mjs';
import {
  crmKbSyncFromCms,
  fetchCmsEntityDetail,
  pushContentToCms,
  resolveCrmSiteId,
  safeKbEvidenceForQuery,
} from '../integrations/cms-crm.mjs';

const DEFAULT_FORBIDDEN_HYPE = [
  '100% guaranteed', '#1 in the world', 'number one in the world',
  'zero defect forever', 'cheapest in china', 'best in the universe', 'no risk at all',
];
const STRICT_CERT_KEYWORDS = ['FDA', 'UL', 'IATF 16949', 'ISO 13485', 'AS9100', 'CE', 'RoHS', 'REACH'];

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function slugify(input) {
  return (
    String(input || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || `geo-guide-${Date.now()}`
  );
}

/**
 * Quality Gate v2：纯函数多维门禁评估
 */
export function evaluateContentQualityGate(draft, profile = {}, options = {}) {
  const checks = [];
  const warnings = [];
  const kbHitCount = Number(options.kbHitCount ?? draft?.gateReport?.kbHitCount ?? 0);
  const kbEvidencePreview = String(options.kbEvidencePreview ?? draft?.gateReport?.kbEvidencePreview ?? '').trim();
  const kbError = String(options.kbError ?? draft?.gateReport?.kbError ?? '').trim();
  const atomicFactsCount = Number(options.atomicFactsCount ?? 0);
  const profileFactCount = Array.isArray(profile?.verifiedFacts) ? profile.verifiedFacts.filter(Boolean).length : 0;

  // 1. 首屏结论前置 BLUF (25 分)
  const blufWords = countWords(draft?.blufSummary);
  const blufScore = blufWords >= 40 && blufWords <= 110 ? 25 : blufWords >= 20 ? 14 : 0;
  checks.push({
    key: 'bluf_summary',
    label: '首屏开门见山结论块（40–110 词）',
    score: blufScore,
    maxScore: 25,
    passed: blufScore >= 20,
    detail: `当前 ${blufWords} 词，将同步写入 CMS _geo.short_answer。`,
  });

  // 2. 结构化对比表与标题层级 (20 分)
  const body = String(draft?.bodyMarkdown || '');
  const hasTable = /\|[^\n]+\|\r?\n\|[\s:-]+\|/.test(body);
  const h2Count = (body.match(/^##\s+/gm) || []).length;
  const structScore = (hasTable ? 14 : 0) + (h2Count >= 2 ? 6 : h2Count * 3);
  checks.push({
    key: 'markdown_table',
    label: '对比表格与 H2 章节结构',
    score: structScore,
    maxScore: 20,
    passed: hasTable && h2Count >= 2,
    detail: `${hasTable ? '含对比表格' : '缺少 Markdown 对比表'}，${h2Count} 个 H2 章节。`,
  });

  // 3. FAQ 问答对 (15 分)
  const faqList = (Array.isArray(draft?.faq) ? draft.faq : []).filter(
    (x) => String(x?.question || '').trim() && countWords(x?.answer) >= 10
  );
  const faqScore = faqList.length >= 3 ? 15 : faqList.length * 5;
  checks.push({
    key: 'faq_coverage',
    label: '高频采购问答（≥3 组）',
    score: faqScore,
    maxScore: 15,
    passed: faqList.length >= 3,
    detail: `有效问答 ${faqList.length} 组。`,
  });

  // 4. JSON-LD 合法性 (15 分)
  let jsonLdScore = 0;
  let jsonLdDetail = '未提供 JSON-LD';
  const rawLd = String(draft?.jsonLd || '').trim();
  if (rawLd) {
    try {
      const parsed = JSON.parse(rawLd);
      jsonLdScore = parsed && typeof parsed === 'object' && parsed['@context'] ? 15 : 8;
      jsonLdDetail = jsonLdScore === 15 ? 'JSON-LD 语法合法。' : '缺少 @context 字段。';
    } catch (err) {
      jsonLdDetail = `JSON-LD 解析失败：${String(err?.message || err)}`;
      warnings.push('JSON-LD 语法错误，发布前请修正。');
    }
  }
  checks.push({ key: 'json_ld', label: 'Schema JSON-LD 校验', score: jsonLdScore, maxScore: 15, passed: jsonLdScore === 15, detail: jsonLdDetail });

  // 5. 合规禁词与未登记严格认证拦截 (25 分)
  const forbiddenList = [...new Set([...DEFAULT_FORBIDDEN_HYPE, ...(profile?.forbiddenPhrases || [])])].map((s) => String(s).toLowerCase());
  const fullText = `${draft?.title || ''} ${draft?.blufSummary || ''} ${body}`.toLowerCase();
  const hitHype = forbiddenList.filter((p) => p && fullText.includes(p));

  const ownedCertsUpper = (profile?.certifications || []).map((c) => String(c).toUpperCase());
  const unverifiedCerts = STRICT_CERT_KEYWORDS.filter((cert) => {
    const re = new RegExp(`\\b${cert.replace(/\s+/g, '\\s*')}\\b`, 'i');
    return re.test(`${draft?.blufSummary || ''}\n${body}`) && !ownedCertsUpper.some((o) => o.includes(cert.toUpperCase()));
  });

  let compScore = 25;
  if (hitHype.length) {
    compScore -= 15;
    warnings.push(`检测到禁用/夸大表述：${hitHype.join(', ')}`);
  }
  if (unverifiedCerts.length) {
    compScore -= Math.min(10, unverifiedCerts.length * 5);
    warnings.push(`文中出现未登记的严格认证词：${unverifiedCerts.join(', ')}，严禁冒用资质。`);
  }
  compScore = Math.max(0, compScore);
  checks.push({
    key: 'fact_compliance',
    label: '反幻觉认证与禁用词检查',
    score: compScore,
    maxScore: 25,
    passed: hitHype.length === 0 && unverifiedCerts.length === 0,
    detail: hitHype.length === 0 && unverifiedCerts.length === 0 ? '未发现夸大词或未登记认证。' : `夸大词 ${hitHype.length} 处，未登记认证 ${unverifiedCerts.length} 处。`,
  });

  // 6. 证据真源闸门（CRM 切片 或 原子事实卡）
  const hasEvidence = (kbHitCount > 0 && kbEvidencePreview.length > 0) || atomicFactsCount > 0 || profileFactCount > 0;
  if (!hasEvidence) {
    warnings.push(kbError ? `CRM 知识检索失败：${kbError}，且未登记原子事实，禁止发布。` : '缺少 CRM 知识证据与原子事实，禁止发布。');
  }
  checks.push({
    key: 'kb_evidence',
    label: '真实知识证据绑定',
    score: 0,
    maxScore: 0,
    passed: hasEvidence,
    detail: kbHitCount > 0 ? `已注入 ${kbHitCount} 条 CRM 切片` : atomicFactsCount + profileFactCount > 0 ? `使用 ${atomicFactsCount + profileFactCount} 条企业原子事实` : '无证据绑定，闸门拦截',
  });

  // 7. 站内重复标题预警（仅新建模式）
  const existingPages = Array.isArray(options.ownedPages) ? options.ownedPages : [];
  if (draft?.mode !== 'refresh' && draft?.title && existingPages.length) {
    const tLow = String(draft.title).toLowerCase().trim();
    const dup = existingPages.find((p) => p.title && p.title.toLowerCase().trim() === tLow);
    if (dup) warnings.push(`与现网页面《${dup.title}》(${dup.url}) 标题重复，建议改为「旧页 GEO 改造」模式避免内容蚕食。`);
  }

  const score = checks.reduce((s, c) => s + c.score, 0);
  return {
    score,
    passed: score >= 75 && hitHype.length === 0 && unverifiedCerts.length === 0 && hasEvidence,
    checks,
    warnings,
    kbHitCount,
    kbEvidencePreview: kbEvidencePreview.slice(0, 400),
    kbError,
  };
}

/**
 * 调用已配置推理网关生成结构化 JSON（绝不返回硬编码假文）
 */
async function callGatewayForDraft(systemPrompt, userPrompt) {
  const endpoints = resolveLlmProbeEndpoints();
  if (!endpoints.length) {
    throw new Error('未检测到可用 AI 模型网关：请在 Deploy 工具箱配置 geo_probe 模型密钥，或启动 Free Token 网关，或勾选「使用 geo-content 业务模型」。');
  }
  const ep = endpoints[0];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50000);
  try {
    const res = await fetch(`${ep.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ep.apiKey}` },
      body: JSON.stringify({
        model: ep.model,
        temperature: 0.25,
        messages: [
          { role: 'system', content: `${systemPrompt}\nReturn ONLY valid JSON without markdown fences.` },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`模型网关 HTTP ${res.status}`);
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || '').trim();
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return JSON.parse(cleaned);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 加载现有 CMS 页面创建「旧页 GEO 改造」草稿
 */
export async function loadCmsPageForRefresh(projectId, { logical, entityId, targetQuery = '' }) {
  const profile = getProjectProfile(projectId);
  if (!profile.siteKey) throw new Error('请先在品牌资料绑定 CMS siteKey');
  const raw = await fetchCmsEntityDetail(profile.siteKey, logical || 'article', entityId);
  const doc = raw?.entity || raw?.doc || raw?.data || raw || {};
  const title = String(doc.title || doc.name || entityId);
  const slug = String(doc.slug || slugify(title));
  const blufSummary = String(doc.short_answer || doc._geo?.short_answer || doc.summary || '');
  const bodyMarkdown = String(doc.contentMarkdown || doc.content || '');
  const atomicFacts = listAtomicFacts(projectId);
  const gateReport = evaluateContentQualityGate({ mode: 'refresh', title, slug, blufSummary, bodyMarkdown, faq: [], jsonLd: '' }, profile, {
    atomicFactsCount: atomicFacts.length,
  });

  return upsertContentDraft(projectId, {
    mode: 'refresh',
    targetQuery: targetQuery || title,
    contentType: 'page_refresh',
    title,
    slug,
    cmsCollection: logical || 'article',
    targetCmsEntityId: String(entityId),
    blufSummary,
    bodyMarkdown,
    faq: [],
    jsonLd: '',
    gateScore: gateReport.score,
    gateReport,
    status: 'draft',
  });
}

/**
 * 基于真实证据（CRM KB + 原子事实卡 + 现网内链）经网关直接生成内容草稿
 */
export async function generateDraftViaGateway(projectId, params = {}) {
  const profile = getProjectProfile(projectId);
  const targetQuery = String(params.targetQuery || '').trim();
  if (!targetQuery) throw new Error('请指定目标买家问题（targetQuery）');

  const atomicFacts = listAtomicFacts(projectId);
  const ownedPages = listOwnedPages(projectId);
  const kb = await safeKbEvidenceForQuery(profile, targetQuery);

  if (!kb.hitCount && !atomicFacts.length && !(profile.verifiedFacts || []).length) {
    throw new Error('缺少真实证据底座：请先在「品牌实体与知识」补充原子事实卡或在 CRM 知识库上传产品资料，严禁无依据成文。');
  }

  const factLines = [
    ...atomicFacts.map((f) => `[FACT:${f.id.slice(0, 6)}] ${f.attribute}: ${f.value}${f.unit ? ` ${f.unit}` : ''} (Source: ${f.sourceRef || f.sourceType})`),
    ...(profile.verifiedFacts || []).map((f, i) => `[PROFILE-${i + 1}] ${f}`),
  ];
  const internalLinks = ownedPages.slice(0, 8).map((p) => `- ${p.title || p.slug}: ${p.url}`);

  const aiDraft = await callGatewayForDraft(
    'You are a senior B2B GEO technical writer. Strictly anchor every technical claim, MOQ, lead time, and certification to the provided Facts and CRM Knowledge Evidence. Never invent certifications or hype. Write blufSummary (50-95 English words) directly answering the query. Include a Markdown comparison table, at least 2 internal links from Owned Pages if provided, 3-5 FAQs, and valid FAQPage JSON-LD string.',
    JSON.stringify({
      mode: params.mode || 'create',
      targetQuery,
      contentType: params.contentType || 'comparison_guide',
      brand: { name: profile.brandName, siteUrl: profile.siteUrl, certifications: profile.certifications, forbiddenPhrases: profile.forbiddenPhrases },
      verifiedFacts: factLines,
      crmKbEvidence: kb.evidenceText || '',
      ownedPagesForInternalLinks: internalLinks,
      outputSchema: { title: 'string', slug: 'string', blufSummary: 'string', bodyMarkdown: 'string', faq: [{ question: 'string', answer: 'string' }], jsonLd: 'string', factRefs: ['string'] },
    })
  );

  if (!aiDraft?.title || !aiDraft?.bodyMarkdown) {
    throw new Error('模型返回结构不完整，请重试或切换使用 geo-content 业务模型。');
  }

  const gateReport = evaluateContentQualityGate(aiDraft, profile, {
    kbHitCount: kb.hitCount,
    kbEvidencePreview: kb.evidenceText,
    kbError: kb.error,
    atomicFactsCount: atomicFacts.length,
    ownedPages,
  });

  const saved = upsertContentDraft(projectId, {
    mode: params.mode || 'create',
    promptId: params.promptId || '',
    targetQuery,
    contentType: params.contentType || 'comparison_guide',
    cmsCollection: params.cmsCollection || 'article',
    targetCmsEntityId: params.targetCmsEntityId || '',
    title: aiDraft.title,
    slug: slugify(aiDraft.slug || aiDraft.title),
    blufSummary: aiDraft.blufSummary || '',
    bodyMarkdown: aiDraft.bodyMarkdown || '',
    faq: Array.isArray(aiDraft.faq) ? aiDraft.faq : [],
    jsonLd: typeof aiDraft.jsonLd === 'string' ? aiDraft.jsonLd : JSON.stringify(aiDraft.jsonLd || {}, null, 2),
    factRefs: Array.isArray(aiDraft.factRefs) ? aiDraft.factRefs : [],
    gateScore: gateReport.score,
    gateReport,
    status: 'draft',
  });
  return { mode: 'instant_gateway', draft: saved, kbHitCount: kb.hitCount };
}

/**
 * 审核发布草稿至 CMS，并自动挂钩 7 天复测与发布前提及率基线
 */
export async function publishDraftWithGate(projectId, draftId, options = {}) {
  if (options.confirm !== true) throw new Error('发布到 CMS 必须经过人工明确确认（confirm: true）');
  const draft = getContentDraft(projectId, draftId);
  if (!draft) throw new Error(`未找到内容草稿：${draftId}`);

  const profile = getProjectProfile(projectId);
  const siteKey = String(options.siteKey || profile.siteKey || '').trim();
  const gate = evaluateContentQualityGate(draft, profile, {
    kbHitCount: draft.gateReport?.kbHitCount,
    kbEvidencePreview: draft.gateReport?.kbEvidencePreview,
    kbError: draft.gateReport?.kbError,
    atomicFactsCount: listAtomicFacts(projectId).length,
    ownedPages: listOwnedPages(projectId),
  });
  if (!gate.passed && options.forceAllowLowScore !== true) {
    throw new Error(`发布闸门拦截（当前 ${gate.score} 分）：${(gate.warnings || []).join('；') || '请补齐证据与结构后再发布。'}`);
  }

  const logical = String(options.collection || draft.cmsCollection || 'article').trim();
  const mode = options.mode === 'publish' ? 'publish' : 'draft';
  const pushed = await pushContentToCms({ siteKey, logical, draft, mode, locale: options.locale || 'en', confirm: true });

  const matchedPrompt = listTrackingPrompts(projectId).find((p) => p.id === draft.promptId);
  const now = new Date();
  const recheckDueAt = mode === 'publish' ? new Date(now.getTime() + 7 * 86400000).toISOString() : draft.recheckDueAt;

  const updated = upsertContentDraft(projectId, {
    ...draft,
    cmsCollection: logical,
    gateScore: gate.score,
    gateReport: gate,
    status: mode === 'publish' ? 'published' : 'approved',
    cmsEntityId: pushed.entityId,
    baselineMentionRate: matchedPrompt?.latestMentionRate ?? draft.baselineMentionRate ?? null,
    publishedAt: mode === 'publish' ? now.toISOString() : draft.publishedAt,
    recheckDueAt,
  });

  let kbSync = null;
  if (mode === 'publish' && options.syncKb === true) {
    const crmSiteId = resolveCrmSiteId(profile);
    if (crmSiteId) {
      try {
        kbSync = await crmKbSyncFromCms(crmSiteId, true);
      } catch (err) {
        kbSync = { ok: false, error: String(err?.message || err) };
      }
    }
  }
  return { ok: true, draft: updated, cms: pushed.cms, shortAnswerWritten: pushed.shortAnswerWritten, kbSync };
}
