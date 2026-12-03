/**
 * Payload CMS 人工确认直发与缓存刷新集成模块
 * 通过 Deploy 能力桥调用 cmsmcp（遵循 confirm: true 显式人工写操作护栏），发布后自动登记 7 天复测计划。
 */
import { callMcpTool } from './bridge-client.mjs';
import { getContentDraft, getProjectProfile, upsertContentDraft } from './db.mjs';
import { evaluateContentQualityGate } from './quality-gate.mjs';

export async function listCmsCollectionsSafe(siteKey) {
  if (!siteKey) return ['posts', 'pages', 'faqs'];
  try {
    const res = await callMcpTool('cmsmcp', 'cms_collections_list', { siteKey }, 10000);
    const raw = res?.result;
    if (Array.isArray(raw?.collections)) return raw.collections;
    if (typeof raw === 'string') {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.collections)) return parsed.collections;
    }
  } catch {
    // 若远端 CMS 尚未配置或离线，返回标准集合列表供用户选择
  }
  return ['posts', 'pages', 'faqs'];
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

/**
 * 将审校后的 GEO 内容推送到 Payload CMS（mode: 'draft' | 'publish'）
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
    throw new Error('请先在「企业可信事实卡」填写绑定的 CMS 站点标识（siteKey）');
  }

  // 发布前强制复核一次质量门禁
  const gate = evaluateContentQualityGate(draft, profile);
  if (!gate.passed && options.forceAllowLowScore !== true) {
    throw new Error(
      `内容尚未通过质量门禁（当前 ${gate.score} 分，需 ≥70 分且无违规夸大词）。请先根据门禁提示修订后再发布。`
    );
  }

  const collection = String(options.collection || draft.cmsCollection || 'posts').trim();
  const fullMarkdown = composePublishMarkdown(draft);
  const mode = options.mode === 'publish' ? 'publish' : 'draft';

  const payloadData = {
    title: draft.title,
    slug: draft.slug,
    excerpt: draft.blufSummary,
    contentMarkdown: fullMarkdown,
    faq: draft.faq,
    schemaJsonLd: draft.jsonLd,
    status: mode === 'publish' ? 'published' : 'draft',
  };

  const mcpToolName = mode === 'publish' ? 'cms_content_publish' : 'cms_content_draft';
  const cmsRes = await callMcpTool(
    'cmsmcp',
    mcpToolName,
    {
      siteKey,
      collection,
      slug: draft.slug,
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
        { siteKey, paths: [`/${collection}/${draft.slug}`, `/blog/${draft.slug}`, '/'] },
        12000
      );
    } catch {
      // 缓存刷新失败不阻塞主发布状态记录
    }
  }

  const now = new Date();
  const recheckDate = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
  const entityId = String(cmsRes?.result?.id || cmsRes?.result?.doc?.id || draft.slug);

  const updated = upsertContentDraft({
    ...draft,
    cmsCollection: collection,
    gateScore: gate.score,
    gateReport: gate,
    status: mode === 'publish' ? 'published' : 'approved',
    cmsEntityId: entityId,
    publishedAt: mode === 'publish' ? now.toISOString() : draft.publishedAt,
    recheckDueAt: mode === 'publish' ? recheckDate : draft.recheckDueAt,
  });

  return {
    ok: true,
    mode,
    draft: updated,
    cmsResponse: cmsRes?.result || cmsRes,
  };
}
