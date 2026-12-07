/**
 * CMS MCP（现网页面资产读取、旧页拉取、草稿/发布与缓存刷新）+ CRM MCP（知识库真源与 GA4 AI 引流）集成层
 */
import { callMcpTool } from '../core/bridge-client.mjs';
import { getProjectProfile } from '../core/db-queries.mjs';
import { upsertOwnedPages } from '../core/db-records.mjs';
import { unwrapMcpResult } from './dfs-client.mjs';

const FALLBACK_COLLECTIONS = ['article', 'b2b_article', 'product', 'b2b_product', 'faq'];
const collectionCache = new Map();

export function resolveCrmSiteId(profile = {}) {
  return String(profile?.crmSiteId || profile?.siteKey || '').trim();
}

export async function listCmsCollectionsSafe(siteKey) {
  if (!siteKey) return FALLBACK_COLLECTIONS;
  const cached = collectionCache.get(siteKey);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.list;
  let list = FALLBACK_COLLECTIONS;
  try {
    const raw = unwrapMcpResult(await callMcpTool('cmsmcp', 'cms_collections_list', { siteKey }, 8000));
    const found = (Array.isArray(raw?.collections) ? raw.collections : [])
      .map((c) => (typeof c === 'string' ? c : String(c?.slug || c?.logical || c?.name || '')))
      .filter(Boolean);
    if (found.length) list = found;
  } catch {
    // CMS 离线时保留常用 logical 集合
  }
  collectionCache.set(siteKey, { at: Date.now(), list });
  return list;
}

/**
 * 从 CMS 同步站点现网页面资产（文章/产品/FAQ）到本地 owned_pages 表，供 Prompt 页面映射与旧页 GEO 改造使用
 */
export async function syncCmsOwnedPages(projectId) {
  const profile = getProjectProfile(projectId);
  const siteKey = String(profile.siteKey || '').trim();
  const origin = String(profile.siteUrl || '').replace(/\/$/, '');
  if (!siteKey) {
    return { ok: false, synced: 0, error: '未绑定 CMS siteKey，无法拉取现网页面资产' };
  }
  const collections = await listCmsCollectionsSafe(siteKey);
  const targetCols = collections.filter((c) => /article|product|faq|post|page|solution/i.test(c)).slice(0, 6);
  const collected = [];
  const errors = [];

  for (const col of targetCols.length ? targetCols : ['article', 'product']) {
    try {
      const res = unwrapMcpResult(
        await callMcpTool('cmsmcp', 'cms_entities_list', { siteKey, logical: col, limit: 50 }, 12000)
      );
      const items = Array.isArray(res?.items) ? res.items : Array.isArray(res?.docs) ? res.docs : Array.isArray(res) ? res : [];
      for (const it of items) {
        const slug = String(it?.slug || it?.data?.slug || '').trim();
        const title = String(it?.title || it?.data?.title || it?.name || slug).trim();
        const id = String(it?.id || it?._id || '').trim();
        const shortAnswer = String(it?.short_answer || it?.data?.short_answer || it?._geo?.short_answer || '').trim();
        if (!slug && !id) continue;
        const segment = /product/i.test(col) ? 'products' : /faq/i.test(col) ? 'faq' : 'articles';
        const url = origin ? `${origin}/${segment}/${slug || id}` : `/${segment}/${slug || id}`;
        collected.push({ url, slug: slug || id, title, collection: col, cmsEntityId: id, shortAnswer });
      }
    } catch (err) {
      errors.push(`${col}: ${String(err?.message || err)}`);
    }
  }

  const pages = upsertOwnedPages(projectId, collected);
  return { ok: true, synced: collected.length, total: pages.length, pages, errors };
}

/**
 * 拉取单篇现网 CMS 实体全文，用于「旧页 GEO 改造（Content Refresh）」
 */
export async function fetchCmsEntityDetail(siteKey, logical, entityId) {
  if (!siteKey || !entityId) throw new Error('拉取 CMS 实体需要 siteKey 与 entityId');
  return unwrapMcpResult(
    await callMcpTool('cmsmcp', 'cms_entity_get', { siteKey, logical, id: entityId }, 12000)
  );
}

/**
 * 将审校后的草稿写入 CMS（支持新建与更新现网实体，强制 confirm=true）
 */
export async function pushContentToCms({ siteKey, logical, draft, mode = 'draft', locale = 'en', confirm = false }) {
  if (confirm !== true) throw new Error('CMS 写入操作必须经过人工明确确认（confirm: true）');
  if (!siteKey) throw new Error('缺少 CMS 站点标识 siteKey');

  const sections = [];
  if (draft.blufSummary) sections.push(`> **Executive Summary:** ${draft.blufSummary.trim()}`);
  if (draft.bodyMarkdown) sections.push(draft.bodyMarkdown.trim());
  if (Array.isArray(draft.faq) && draft.faq.length > 0) {
    sections.push('## Frequently Asked Questions');
    for (const item of draft.faq) {
      if (item?.question && item?.answer) {
        sections.push(`### ${item.question.trim()}\n${item.answer.trim()}`);
      }
    }
  }
  const fullMarkdown = sections.join('\n\n');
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

  let cmsRes;
  if (draft.mode === 'refresh' && draft.targetCmsEntityId) {
    cmsRes = await callMcpTool(
      'cmsmcp',
      'cms_entity_save',
      { siteKey, logical, id: draft.targetCmsEntityId, data: payloadData, confirm: true },
      30000
    );
  } else {
    const toolName = mode === 'publish' ? 'cms_content_publish' : 'cms_content_draft';
    cmsRes = await callMcpTool(
      'cmsmcp',
      toolName,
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
  }

  if (mode === 'publish') {
    try {
      const seg = /product/i.test(logical) ? 'products' : 'articles';
      await callMcpTool(
        'cmsmcp',
        'cms_revalidate',
        { siteKey, paths: ['/', `/${seg}/${draft.slug}`, `/${locale}/${seg}/${draft.slug}`] },
        12000
      );
    } catch {
      // 刷新缓存失败不阻断发布记录
    }
  }

  const parsed = unwrapMcpResult(cmsRes);
  const entityId = String(parsed?.entityId || parsed?.id || parsed?.doc?.id || draft.targetCmsEntityId || draft.slug);
  return { cms: parsed, entityId, shortAnswerWritten: Boolean(shortAnswer) };
}

/* ---------- CRM 知识库与 GA4 状态 ---------- */

export async function crmKbSearch(siteId, query, options = {}) {
  if (!siteId) return { ok: false, hits: [], count: 0, error: '未配置 CRM site_id' };
  const raw = unwrapMcpResult(
    await callMcpTool(
      'crmmcp',
      'crm_kb_search',
      { site_id: siteId, query: String(query || '').trim(), top_k: Number(options.topK || 6) },
      18000
    )
  );
  const hits = Array.isArray(raw?.hits) ? raw.hits : Array.isArray(raw?.results) ? raw.results : [];
  return { ok: true, hits, count: hits.length };
}

export async function crmKbDocumentsList(siteId, options = {}) {
  if (!siteId) return { ok: false, documents: [], count: 0, error: '未配置 CRM site_id' };
  const raw = unwrapMcpResult(
    await callMcpTool('crmmcp', 'crm_kb_documents_list', { site_id: siteId, search: options.search || undefined }, 15000)
  );
  const documents = Array.isArray(raw?.documents) ? raw.documents : Array.isArray(raw?.items) ? raw.items : [];
  return { ok: true, documents, count: documents.length };
}

export async function crmKbDocumentsSave(siteId, doc, confirm = false) {
  if (confirm !== true) throw new Error('写入 CRM 知识库必须 confirm: true');
  if (!siteId) throw new Error('未配置 CRM site_id');
  return unwrapMcpResult(
    await callMcpTool(
      'crmmcp',
      'crm_kb_documents_save',
      {
        site_id: siteId,
        title: String(doc.title || '').trim(),
        content: String(doc.content || '').trim(),
        domain: String(doc.domain || 'product'),
        lang: String(doc.lang || 'en'),
        confirm: true,
      },
      25000
    )
  );
}

export async function crmKbSyncFromCms(siteId, confirm = false) {
  if (confirm !== true) throw new Error('从 CMS 同步知识库必须 confirm: true');
  if (!siteId) throw new Error('未配置 CRM site_id');
  return unwrapMcpResult(await callMcpTool('crmmcp', 'crm_kb_sync_from_cms', { site_id: siteId, confirm: true }, 45000));
}

export async function safeKbEvidenceForQuery(profile, targetQuery) {
  const siteId = resolveCrmSiteId(profile);
  if (!siteId) return { hitCount: 0, evidenceText: '', hits: [], error: '未配置 CRM site_id' };
  try {
    const res = await crmKbSearch(siteId, targetQuery, { topK: 6 });
    const lines = (res.hits || [])
      .slice(0, 6)
      .map((h, i) => `[KB-${i + 1}] ${h.title || '文档'}: ${String(h.chunk?.content || h.content || '').slice(0, 320)}`);
    return { hitCount: res.hits.length, evidenceText: lines.join('\n'), hits: res.hits, error: '' };
  } catch (err) {
    return { hitCount: 0, evidenceText: '', hits: [], error: String(err?.message || err) };
  }
}

export async function fetchCrmStatsAndGaSafe(siteId = '') {
  const out = { crmStats: null, gaStatus: null, errors: [] };
  try {
    out.crmStats = unwrapMcpResult(await callMcpTool('crmmcp', 'crm_stats', {}, 8000));
  } catch (err) {
    out.errors.push(`CRM 统计：${String(err?.message || err)}`);
  }
  try {
    out.gaStatus = unwrapMcpResult(await callMcpTool('crmmcp', 'crm_ga_status', siteId ? { site_id: siteId } : {}, 8000));
  } catch (err) {
    out.errors.push(`GA 状态：${String(err?.message || err)}`);
  }
  return out;
}
