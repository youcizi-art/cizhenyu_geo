/**
 * 经 Deploy bridge 调用 crmmcp 知识库工具（真源在 chatonline CRM）。
 */
import { callMcpTool } from './bridge-client.mjs';

function unwrapMcpPayload(res) {
  const raw = res?.result ?? res;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return { raw };
    }
  }
  if (raw && typeof raw === 'object' && Array.isArray(raw.content)) {
    const text = raw.content.find((c) => c?.type === 'text')?.text;
    if (typeof text === 'string') {
      try {
        return JSON.parse(text);
      } catch {
        return { raw: text };
      }
    }
  }
  return raw;
}

function assertNoMcpError(payload, label) {
  if (payload?.error) {
    throw new Error(`${label}：${payload.error}`);
  }
  if (payload?.isError) {
    throw new Error(`${label}：CRM 返回错误`);
  }
  return payload;
}

export function resolveCrmSiteId(profile = {}) {
  return String(profile.crmSiteId || profile.siteKey || '').trim();
}

export async function crmKbSearch(siteId, query, options = {}) {
  const sid = String(siteId || '').trim();
  const q = String(query || '').trim();
  if (!sid) throw new Error('请先配置 CRM 站点 ID（crmSiteId）');
  if (!q) throw new Error('检索词不能为空');
  const res = await callMcpTool(
    'crmmcp',
    'crm_kb_search',
    {
      site_id: sid,
      query: q,
      domain: options.domain || undefined,
      productId: options.productId || undefined,
      topK: options.topK || 5,
    },
    30000
  );
  return assertNoMcpError(unwrapMcpPayload(res), '知识库检索');
}

export async function crmKbDocumentsList(siteId, options = {}) {
  const sid = String(siteId || '').trim();
  if (!sid) throw new Error('请先配置 CRM 站点 ID（crmSiteId）');
  const res = await callMcpTool(
    'crmmcp',
    'crm_kb_documents_list',
    {
      site_id: sid,
      domain: options.domain || undefined,
      search: options.search || undefined,
      productId: options.productId || undefined,
    },
    20000
  );
  return assertNoMcpError(unwrapMcpPayload(res), '知识文档列表');
}

export async function crmKbDocumentsSave(siteId, doc, confirm = true) {
  const sid = String(siteId || '').trim();
  if (!sid) throw new Error('请先配置 CRM 站点 ID（crmSiteId）');
  if (confirm !== true) throw new Error('写入知识库必须 confirm: true');
  const res = await callMcpTool(
    'crmmcp',
    'crm_kb_documents_save',
    {
      site_id: sid,
      id: doc.id || undefined,
      title: doc.title,
      content: doc.content,
      domain: doc.domain || 'product',
      lang: doc.lang || 'en',
      rel_product_id: doc.relProductId || undefined,
      tags: doc.tags,
      confirm: true,
    },
    60000
  );
  return assertNoMcpError(unwrapMcpPayload(res), '保存知识文档');
}

export async function crmKbSyncFromCms(siteId, confirm = true) {
  const sid = String(siteId || '').trim();
  if (!sid) throw new Error('请先配置 CRM 站点 ID（crmSiteId）');
  if (confirm !== true) throw new Error('从 CMS 同步知识库必须 confirm: true');
  const res = await callMcpTool(
    'crmmcp',
    'crm_kb_sync_from_cms',
    { site_id: sid, confirm: true },
    120000
  );
  return assertNoMcpError(unwrapMcpPayload(res), 'CMS→知识库同步');
}

export async function crmKbCategoriesList(siteId) {
  const sid = String(siteId || '').trim();
  if (!sid) throw new Error('请先配置 CRM 站点 ID（crmSiteId）');
  const res = await callMcpTool(
    'crmmcp',
    'crm_kb_categories_list',
    { site_id: sid },
    15000
  );
  return assertNoMcpError(unwrapMcpPayload(res), '知识分类');
}

/**
 * 把检索命中整理成可注入生成 prompt 的证据摘要（失败时返回空串，不阻断生成）。
 */
export function formatKbHitsForPrompt(searchResult) {
  const hits = Array.isArray(searchResult?.hits) ? searchResult.hits : [];
  if (!hits.length) return '';
  const lines = hits.slice(0, 6).map((hit, i) => {
    const chunk = hit?.chunk || hit;
    const title = hit?.title || chunk?.title || `证据${i + 1}`;
    const text = String(chunk?.content || hit?.content || hit?.excerpt || '').trim();
    const score = hit?.score != null ? ` score=${hit.score}` : '';
    return `[${i + 1}] ${title}${score}\n${text.slice(0, 500)}`;
  });
  return lines.join('\n\n');
}

export async function safeKbEvidenceForQuery(profile, targetQuery) {
  const siteId = resolveCrmSiteId(profile);
  if (!siteId || !targetQuery) {
    return { siteId: siteId || '', evidenceText: '', hitCount: 0, error: '' };
  }
  try {
    const result = await crmKbSearch(siteId, targetQuery, { topK: 5 });
    const evidenceText = formatKbHitsForPrompt(result);
    return {
      siteId,
      evidenceText,
      hitCount: Array.isArray(result?.hits) ? result.hits.length : 0,
      error: '',
    };
  } catch (err) {
    return {
      siteId,
      evidenceText: '',
      hitCount: 0,
      error: String(err?.message || err),
    };
  }
}
