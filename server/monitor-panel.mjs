/**
 * 将最近一轮监测汇总为 geo-monitor-panel 工件（不以传统排名冒充 GEO）。
 */
import { upsertProjectArtifact } from './bridge-client.mjs';
import { getProjectProfile, listVisibilityResults, listVisibilityRuns } from './db.mjs';
import { buildVisibilityInsights } from './visibility-runner.mjs';

export async function upsertMonitorPanelArtifact(projectId, runId = '') {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');
  const profile = getProjectProfile(pid);
  const runs = listVisibilityRuns(pid, 1);
  const rid = String(runId || runs[0]?.id || '').trim();
  if (!rid) return { ok: false, message: '无监测批次' };

  const results = listVisibilityResults(pid, rid);
  const insights = buildVisibilityInsights(pid, rid);
  const mentioned = results.filter((r) => r.mentioned).length;
  const recommended = results.filter((r) => r.recommended).length;
  const cited = results.filter((r) =>
    (r.citations || []).some((u) =>
      String(u || '')
        .toLowerCase()
        .includes(
          String(profile.siteUrl || '')
            .replace(/^https?:\/\//, '')
            .split('/')[0]
            .toLowerCase(),
        ),
    ),
  ).length;
  const n = Math.max(1, results.length);

  const panel = {
    generatedAt: new Date().toISOString(),
    runId: rid,
    brandName: profile.brandName,
    metrics: {
      mentionRate: Math.round((mentioned / n) * 100),
      recommendedRate: Math.round((recommended / n) * 100),
      citationRate: Math.round((cited / n) * 100),
      sampleCount: results.length,
      opportunityCount: insights.opportunities?.length || 0,
    },
    byEngine: Object.entries(
      results.reduce((acc, r) => {
        const k = r.engine || 'unknown';
        const cur = acc[k] || { engine: k, samples: 0, mentions: 0 };
        cur.samples += 1;
        if (r.mentioned) cur.mentions += 1;
        acc[k] = cur;
        return acc;
      }, {}),
    ).map(([, v]) => v),
    competitors: insights.battlecards || [],
    samples: results.slice(0, 50).map((r) => ({
      promptText: r.promptText,
      engine: r.engine,
      country: r.country,
      mentioned: r.mentioned,
      recommended: r.recommended,
      citations: r.citations,
      snapshotPath: r.snapshotPath,
      createdAt: r.createdAt,
    })),
  };

  try {
    const art = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-monitor',
      sourceName: 'GEO Monitor Agent',
      outputKey: 'monitor-panel',
      label: 'AI 搜索监测面板',
      fileName: 'geo-monitor-panel.json',
      format: 'json',
      tags: ['geo-monitor-panel'],
      content: panel,
    });
    return { ok: true, mode: 'artifact', panel, art };
  } catch (err) {
    return {
      ok: true,
      mode: 'local_only',
      panel,
      artifactError: err instanceof Error ? err.message : String(err),
    };
  }
}
