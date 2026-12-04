/**
 * 组装可交付的「AI 搜索可见度诊断包」并回写项目工件池。
 */
import { upsertProjectArtifact } from './bridge-client.mjs';
import {
  getLatestTechAudit,
  getProjectProfile,
  listTrackingPrompts,
  listVisibilityResults,
  listVisibilityRuns,
} from './db.mjs';
import { buildVisibilityInsights } from './visibility-runner.mjs';

export async function buildDiagnosisPack(projectId) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');

  const profile = getProjectProfile(pid);
  const runs = listVisibilityRuns(pid).slice(0, 5);
  const latestRun = runs[0] || null;
  const results = latestRun ? listVisibilityResults(pid, latestRun.id) : [];
  const insights = buildVisibilityInsights(pid, latestRun?.id || '');
  const latestAudit = getLatestTechAudit(pid);
  const prompts = listTrackingPrompts(pid);

  const mentioned = results.filter((r) => r.mentioned).length;
  const citedOwn = results.filter((r) =>
    (r.citations || []).some((u) =>
      String(u || '')
        .toLowerCase()
        .includes(String(profile.siteUrl || '').replace(/^https?:\/\//, '').split('/')[0].toLowerCase()),
    ),
  ).length;
  const recommended = results.filter((r) => r.recommended).length;

  const diagnosis = {
    generatedAt: new Date().toISOString(),
    brandName: profile.brandName,
    siteUrl: profile.siteUrl,
    summary: latestRun
      ? `最近一轮监测提及率 ${latestRun.mentionRate}%，均分 ${latestRun.avgScore}；机会 ${insights.opportunities.length} 个。`
      : '尚未完成 AI 监测；请先建立 Prompt 库并跑初轮监测。',
    brandVisibility: {
      mentionRate: latestRun?.mentionRate ?? null,
      avgScore: latestRun?.avgScore ?? null,
      recommendedRate:
        results.length > 0 ? Math.round((recommended / results.length) * 100) : null,
      citationRate: results.length > 0 ? Math.round((citedOwn / results.length) * 100) : null,
      sampleCount: results.length,
      promptCount: prompts.length,
    },
    competitorSummary: {
      battlecards: insights.battlecards || [],
      topThreats: (insights.battlecards || [])
        .filter((b) => !b.isOwn)
        .slice(0, 5)
        .map((b) => ({ name: b.name, mentions: b.mentions })),
    },
    opportunities: (insights.opportunities || []).slice(0, 20),
    techAudit: latestAudit
      ? {
          totalScore: latestAudit.totalScore,
          failed: (latestAudit.dimensions || []).filter((d) => d.status !== 'pass').length,
          id: latestAudit.id,
        }
      : null,
    nextActions: [
      !prompts.length ? '用 geo-research 建立 Prompt 库' : null,
      !latestRun ? '跑初轮 AI 监测' : null,
      insights.opportunities.length ? '针对空白机会进入内容工厂' : null,
      !latestAudit ? '跑网站技术审计' : null,
      '完善 CRM 知识库事实后再成文',
    ].filter(Boolean),
  };

  const opportunityList = {
    generatedAt: diagnosis.generatedAt,
    count: diagnosis.opportunities.length,
    items: diagnosis.opportunities,
  };

  let diagnosisArtifact = null;
  let opportunityArtifact = null;
  try {
    diagnosisArtifact = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-audit',
      sourceName: 'GEO Audit Agent',
      outputKey: 'diagnosis',
      label: 'AI 搜索可见度诊断报告',
      fileName: 'geo-diagnosis.json',
      format: 'json',
      tags: ['geo-diagnosis'],
      content: diagnosis,
    });
    opportunityArtifact = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-audit',
      sourceName: 'GEO Audit Agent',
      outputKey: 'opportunity-list',
      label: 'GEO 优化机会清单',
      fileName: 'geo-opportunity-list.json',
      format: 'json',
      tags: ['geo-opportunity-list'],
      content: opportunityList,
    });
  } catch (err) {
    return {
      ok: true,
      mode: 'local_only',
      diagnosis,
      opportunityList,
      artifactError: err instanceof Error ? err.message : String(err),
    };
  }

  return {
    ok: true,
    mode: 'artifact',
    diagnosis,
    opportunityList,
    diagnosisArtifact,
    opportunityArtifact,
  };
}
