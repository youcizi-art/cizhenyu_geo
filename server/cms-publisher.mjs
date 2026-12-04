/**
 * 经 Deploy 能力桥调用 cmsmcp，将 SEO·GEO 文案写入 CMS 展示内容仓。
 * 字段对齐：short_answer（_geo）← blufSummary；content ← 正文 Markdown。
 */
import { callMcpTool } from './bridge-client.mjs';
import { getContentDraft, getProjectProfile, upsertContentDraft } from './db.mjs';
import { evaluateContentQualityGate } from './quality-gate.mjs';

const FALLBACK_COLLECTIONS = ['article', 'b2b_article', 'product', 'b2b_product', 'faq'];
const COLLECTION_CACHE_TTL_MS = 5 * 60 * 1000;
const collectionCache = new Map();

function normalizeCollections(list) {
  return list
    .map((c) => (typeof c === 'string' ? c : String(c?.slug || c?.logical || c?.name || '')))
    .filter(Boolean);
}

export async function listCmsCollectionsSafe(siteKey) {
  if (!siteKey) return FALLBACK_COLLECTIONS;
  const cached = collectionCache.get(siteKey);
  if (cached && Date.now() - cached.at < COLLECTION_CACHE_TTL_MS) return cached.list;

  let list = FALLBACK_COLLECTIONS;
  try {
    const res = await callMcpTool('cmsmcp', 'cms_collections_list', { siteKey }, 6000);
    let raw = res?.result;
    if (typeof raw === 'string') raw = JSON.parse(raw);
    const found = Array.isArray(raw?.collections) ? normalizeCollections(raw.collections) : [];
    if (found.length) list = found;
  } catch {
    // CMS 离线时保留常用 logical 供选择
  }
  collectionCache.set(siteKey, { at: Date.now(), list });
  return list;
}

function composePublishMarkdown(draft) {
  const sections = [];
  if (draft.blufSummary) {
    sections.push(`> **Executive Summary:** ${draft.blufSummary.trim()}`);
  }
  if (draft.bodyMarkdown) {
    sections.push(draft.bodyMarkdown.trim());
  }
  if (Array.isArray(draft.faq) && draft.faq.length > 0) {
    sections.push('## Frequently Asked Questions');
    for (const item of draft.faq) {
      if (item?.question && item?.answer) {
        sections.push(`### ${item.question.trim()}\n${item.answer.trim()}`);
      }
    }
  }
  return sections.join('\n\n');
}

function resolveLogicalCollection(raw) {
  const value = String(raw || 'article').trim();
  if (!value || value === 'posts' || value === 'pages') return 'article';
  if (value === 'faqs') return 'faq';
  // 完整 slug（site_article）交给 cmsmcp；logical 传短名
  if (value.includes('_') && !value.startsWith('b2b_')) {
    return value;
  }
  return value;
}

function buildRevalidatePaths(collectionLogical, slug, locale = 'en') {
  const slugSafe = String(slug || '').trim();
  const paths = ['/'];
  if (!slugSafe) return paths;
  const isProduct = /product/i.test(collectionLogical);
  const segment = isProduct ? 'products' : 'articles';
  paths.push(`/${locale}/${segment}/${slugSafe}`);
  paths.push(`/${segment}/${slugSafe}`);
  return paths;
}

/**
 * 将审校后的内容推送到 CMS（mode: 'draft' | 'publish'）
 */
export async function pushDraftToCms(draftId, options = {}) {
  if (options.confirm !== true) {
    throw new Error('CMS 写入操作必须经过人工明确确认（confirm: true）');
  }
  const draft = getContentDraft(draftId);
  if (!draft) {
    throw new Error(`未找到内容草稿：${draftId}`);
  }
  const profile = getProjectProfile(draft.projectId);
  const siteKey = String(options.siteKey || profile.siteKey || '').trim();
  if (!siteKey) {
    throw new Error('请先在品牌资料中填写绑定的 CMS 站点标识（siteKey）');
  }

  const gate = evaluateContentQualityGate(draft, profile, {
    kbHitCount: draft.gateReport?.kbHitCount,
    kbEvidencePreview: draft.gateReport?.kbEvidencePreview,
    kbError: draft.gateReport?.kbError,
  });
  if (!gate.passed && options.forceAllowLowScore !== true) {
    const evidenceFail = (gate.checks || []).some((c) => c.key === 'kb_evidence' && !c.passed);
    throw new Error(
      evidenceFail
        ? `发布闸门拦截：缺少知识库证据或企业事实卡（质检 ${gate.score} 分）。请先在「知识库」补证据或在「连接与资料」登记可核验事实后再发布。`
        : `内容尚未通过质量门禁（当前 ${gate.score} 分，需 ≥70 分且无违规夸大词）。请先根据门禁提示修订后再发布。`,
    );
  }

  const logical = resolveLogicalCollection(options.collection || draft.cmsCollection || 'article');
  const fullMarkdown = composePublishMarkdown(draft);
  const mode = options.mode === 'publish' ? 'publish' : 'draft';
  const locale = String(options.locale || 'en').trim() || 'en';
  const shortAnswer = String(draft.blufSummary || '').trim();

  const payloadData = {
    title: draft.title,
    slug: draft.slug,
    status: mode === 'publish' ? 'published' : 'draft',
    short_answer: shortAnswer,
    summary: shortAnswer || String(draft.title || ''),
    excerpt: shortAnswer,
    content: fullMarkdown,
    contentMarkdown: fullMarkdown,
    seo_title: draft.title,
    seo_description: shortAnswer.slice(0, 160),
    schema_type: /product/i.test(logical) ? 'Product' : 'Article',
  };

  const mcpToolName = mode === 'publish' ? 'cms_content_publish' : 'cms_content_draft';
  const cmsRes = await callMcpTool(
    'cmsmcp',
    mcpToolName,
    {
      siteKey,
      logical,
      slug: draft.slug,
      title: draft.title,
      content: fullMarkdown,
      metaDescription: shortAnswer.slice(0, 160),
      locale,
      data: payloadData,
      confirm: true,
    },
    30000
  );

  if (mode === 'publish') {
    try {
      await callMcpTool(
        'cmsmcp',
        'cms_revalidate',
        { siteKey, paths: buildRevalidatePaths(logical, draft.slug, locale) },
        12000
      );
    } catch {
      // 缓存刷新失败不阻塞主发布状态记录
    }
  }

  const now = new Date();
  const recheckDate = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
  let entityId = draft.slug;
  try {
    let raw = cmsRes?.result;
    if (typeof raw === 'string') raw = JSON.parse(raw);
    entityId = String(raw?.entityId || raw?.id || raw?.doc?.id || raw?.result?.entityId || draft.slug);
  } catch {
    entityId = draft.slug;
  }

  const updated = upsertContentDraft({
    ...draft,
    cmsCollection: logical,
    gateScore: gate.score,
    gateReport: gate,
    status: mode === 'publish' ? 'published' : 'approved',
    cmsEntityId: entityId,
    publishedAt: mode === 'publish' ? now.toISOString() : draft.publishedAt,
    recheckDueAt: mode === 'publish' ? recheckDate : draft.recheckDueAt,
  });

  let kbSync = null;
  if (mode === 'publish' && options.syncKb === true) {
    try {
      const { crmKbSyncFromCms, resolveCrmSiteId } = await import('./crm-kb-client.mjs');
      const crmSiteId = resolveCrmSiteId(profile);
      if (crmSiteId) {
        kbSync = await crmKbSyncFromCms(crmSiteId, true);
      } else {
        kbSync = { skipped: true, reason: '未配置 crmSiteId' };
      }
    } catch (err) {
      kbSync = { ok: false, error: String(err?.message || err) };
    }
  }

  return {
    ok: true,
    draft: updated,
    cms: cmsRes,
    shortAnswerWritten: Boolean(shortAnswer),
    kbSync,
  };
}
