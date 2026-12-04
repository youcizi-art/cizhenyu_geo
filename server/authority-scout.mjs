/**
 * geo-authority 最小可交付：基于监测竞品对战卡生成曝光计划与提及草稿。
 */
import { upsertProjectArtifact } from './bridge-client.mjs';
import { getProjectProfile } from './db.mjs';
import { buildVisibilityInsights } from './visibility-runner.mjs';

export async function buildAuthorityScoutPack(projectId) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');
  const profile = getProjectProfile(pid);
  const insights = buildVisibilityInsights(pid);
  const threats = (insights.battlecards || []).filter((b) => !b.isOwn).slice(0, 8);

  const mentions = {
    generatedAt: new Date().toISOString(),
    brandName: profile.brandName,
    mentions: threats.map((t) => ({
      source: 'ai-monitor-battlecard',
      competitorOrOutlet: t.name,
      mentionCount: t.mentions,
      note: '来自 AI 答案监测对战卡，需人工核验第三方页面',
    })),
    errorsFound: [],
  };

  const authorityPlan = {
    generatedAt: new Date().toISOString(),
    summary: `围绕「${profile.brandName || '品牌'}」制定外部权威建设计划；所有外发须人工确认。`,
    actions: [
      {
        channel: 'industry_directory',
        priority: 1,
        action: '完善行业协会/目录中的品牌与产品条目，保持与 CRM 事实一致',
        needsHumanConfirm: true,
      },
      {
        channel: 'third_party_review',
        priority: 2,
        action: '联系真实客户或第三方做产品评测（禁止伪造背书）',
        needsHumanConfirm: true,
      },
      {
        channel: 'partner_mention',
        priority: 3,
        action: '推动合作伙伴站点提及品牌与产品能力',
        needsHumanConfirm: true,
      },
      {
        channel: 'monitor_errors',
        priority: 4,
        action: '定期检索第三方错误信息并纠错',
        needsHumanConfirm: true,
      },
      ...threats.slice(0, 3).map((t, i) => ({
        channel: 'competitor_gap',
        priority: 5 + i,
        action: `研究竞品 ${t.name} 被 AI 提及的第三方来源并制定追赶内容`,
        needsHumanConfirm: true,
      })),
    ],
  };

  try {
    const planArt = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-authority',
      sourceName: 'GEO Authority Agent',
      outputKey: 'authority-plan',
      label: '品牌外部曝光计划',
      fileName: 'authority-plan.json',
      format: 'json',
      tags: ['authority-plan'],
      content: authorityPlan,
    });
    const mentionArt = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-authority',
      sourceName: 'GEO Authority Agent',
      outputKey: 'mentions',
      label: '第三方品牌提及报告',
      fileName: 'third-party-mentions.json',
      format: 'json',
      tags: ['third-party-mentions'],
      content: mentions,
    });
    return { ok: true, mode: 'artifact', authorityPlan, mentions, planArt, mentionArt };
  } catch (err) {
    return {
      ok: true,
      mode: 'local_only',
      authorityPlan,
      mentions,
      artifactError: err instanceof Error ? err.message : String(err),
    };
  }
}
