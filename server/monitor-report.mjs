/**
 * geo-monitor P4：多引擎趋势、周环比与月报素材工件。
 */
import { upsertProjectArtifact } from './bridge-client.mjs';
import {
  getProjectProfile,
  listContentDrafts,
  listVisibilityResults,
  listVisibilityRuns,
} from './db.mjs';
import { buildVisibilityInsights } from './visibility-runner.mjs';
import { upsertMonitorPanelArtifact } from './monitor-panel.mjs';

function rate(part, total) {
  const n = Math.max(1, Number(total) || 0);
  return Math.round((Number(part) || 0) / n * 100);
}

function summarizeRun(projectId, run) {
  const results = listVisibilityResults(projectId, run.id);
  const mentioned = results.filter((r) => r.mentioned).length;
  const recommended = results.filter((r) => r.recommended).length;
  const byEngineMap = {};
  for (const r of results) {
    const eng = r.engine || 'unknown';
    const cur = byEngineMap[eng] || { engine: eng, samples: 0, mentions: 0, recommended: 0 };
    cur.samples += 1;
    if (r.mentioned) cur.mentions += 1;
    if (r.recommended) cur.recommended += 1;
    byEngineMap[eng] = cur;
  }
  return {
    runId: run.id,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
    sampleCount: results.length,
    mentionRate: results.length ? rate(mentioned, results.length) : Number(run.mentionRate || 0),
    recommendedRate: results.length ? rate(recommended, results.length) : 0,
    avgScore: Number(run.avgScore || 0),
    byEngine: Object.values(byEngineMap).map((e) => ({
      ...e,
      mentionRate: rate(e.mentions, e.samples),
      recommendedRate: rate(e.recommended, e.samples),
    })),
  };
}

function weekBucket(iso) {
  const d = new Date(iso || Date.now());
  if (Number.isNaN(d.getTime())) return 'unknown';
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const day = new Date(utc).getUTCDay() || 7;
  const monday = new Date(utc);
  monday.setUTCDate(monday.getUTCDate() - day + 1);
  return monday.toISOString().slice(0, 10);
}

/**
 * 多引擎趋势 + 周环比（纯本地，不依赖桥）
 */
export function buildMonitorTrend(projectId) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');
  const runs = listVisibilityRuns(pid, 24);
  const series = runs.map((r) => summarizeRun(pid, r)).reverse();

  const latest = series[series.length - 1] || null;
  const prev = series.length >= 2 ? series[series.length - 2] : null;

  const wow = latest
    ? {
        mentionRateDelta: prev ? latest.mentionRate - prev.mentionRate : 0,
        recommendedRateDelta: prev ? latest.recommendedRate - prev.recommendedRate : 0,
        avgScoreDelta: prev ? Math.round((latest.avgScore - prev.avgScore) * 10) / 10 : 0,
        sampleCountDelta: prev ? latest.sampleCount - prev.sampleCount : 0,
        hasPrevious: Boolean(prev),
      }
    : null;

  const engineKeys = new Set();
  for (const s of series) {
    for (const e of s.byEngine) engineKeys.add(e.engine);
  }
  const engineTrends = [...engineKeys].map((engine) => {
    const points = series.map((s) => {
      const hit = s.byEngine.find((e) => e.engine === engine);
      return {
        runId: s.runId,
        createdAt: s.createdAt,
        mentionRate: hit ? hit.mentionRate : null,
        samples: hit ? hit.samples : 0,
      };
    });
    const filled = points.filter((p) => p.mentionRate != null);
    const last = filled[filled.length - 1];
    const before = filled.length >= 2 ? filled[filled.length - 2] : null;
    return {
      engine,
      latestMentionRate: last?.mentionRate ?? null,
      delta: last && before ? last.mentionRate - before.mentionRate : 0,
      points,
    };
  });

  const byWeekMap = {};
  for (const s of series) {
    const wk = weekBucket(s.createdAt);
    const cur = byWeekMap[wk] || {
      weekStart: wk,
      runs: 0,
      mentionRateSum: 0,
      recommendedRateSum: 0,
      samples: 0,
    };
    cur.runs += 1;
    cur.mentionRateSum += s.mentionRate;
    cur.recommendedRateSum += s.recommendedRate;
    cur.samples += s.sampleCount;
    byWeekMap[wk] = cur;
  }
  const weeks = Object.values(byWeekMap)
    .sort((a, b) => String(a.weekStart).localeCompare(String(b.weekStart)))
    .map((w) => ({
      weekStart: w.weekStart,
      runs: w.runs,
      samples: w.samples,
      avgMentionRate: Math.round(w.mentionRateSum / Math.max(1, w.runs)),
      avgRecommendedRate: Math.round(w.recommendedRateSum / Math.max(1, w.runs)),
    }));
  const lastWeek = weeks[weeks.length - 1] || null;
  const prevWeek = weeks.length >= 2 ? weeks[weeks.length - 2] : null;
  const weekOverWeek = lastWeek
    ? {
        weekStart: lastWeek.weekStart,
        avgMentionRate: lastWeek.avgMentionRate,
        avgRecommendedRate: lastWeek.avgRecommendedRate,
        mentionRateDelta: prevWeek ? lastWeek.avgMentionRate - prevWeek.avgMentionRate : 0,
        recommendedRateDelta: prevWeek
          ? lastWeek.avgRecommendedRate - prevWeek.avgRecommendedRate
          : 0,
        hasPreviousWeek: Boolean(prevWeek),
      }
    : null;

  return {
    generatedAt: new Date().toISOString(),
    runCount: series.length,
    series,
    latest,
    wow,
    weekOverWeek,
    weeks,
    engineTrends,
  };
}

/**
 * 生成月报素材并写入 geo-monthly-report；同步刷新监测面板。
 */
export async function buildMonthlyMonitorReport(projectId) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');
  const profile = getProjectProfile(pid);
  const trend = buildMonitorTrend(pid);
  if (!trend.latest) {
    throw new Error('尚无监测批次，请先跑一轮 AI 监测');
  }

  const insights = buildVisibilityInsights(pid, trend.latest.runId);
  const drafts = listContentDrafts(pid);
  const published = drafts.filter((d) => d.status === 'published').length;
  const ready = drafts.filter((d) => d.status !== 'published' && d.gateReport?.passed).length;
  const opps = insights.opportunities || [];

  const wins = [];
  if ((trend.wow?.mentionRateDelta || 0) > 0) {
    wins.push(`提及率较上一轮 +${trend.wow.mentionRateDelta} 个百分点`);
  }
  if ((trend.weekOverWeek?.mentionRateDelta || 0) > 0) {
    wins.push(`周环比提及率 +${trend.weekOverWeek.mentionRateDelta} 个百分点`);
  }
  if (published > 0) wins.push(`本周期已发布 CMS 内容 ${published} 篇`);
  if ((trend.latest.recommendedRate || 0) > 0) {
    wins.push(`最新推荐率 ${trend.latest.recommendedRate}%（样本 ${trend.latest.sampleCount}）`);
  }
  if (!wins.length) wins.push('已建立固定 Prompt 复测基线，可持续对比引擎表现');

  const gaps = opps.slice(0, 8).map((o) => ({
    query: o.promptText,
    urgency: o.urgency,
    competitors: o.competitorHits || [],
    recommendedContentType: o.recommendedContentType,
    action: '用 geo-content 基于 CRM 证据成文并发布',
  }));
  if (!gaps.length && (trend.latest.mentionRate || 0) < 40) {
    gaps.push({
      query: '',
      urgency: 'high',
      action: '提及率偏低：补知识证据与对比文，再复测固定 Prompt',
    });
  }

  const nextTasks = [
    {
      agent: 'geo-content',
      title: opps[0] ? `攻克空白：「${String(opps[0].promptText).slice(0, 48)}」` : '针对低分 Prompt 成文',
      priority: 1,
    },
    {
      agent: 'geo-knowledge',
      title: '刷新实体/一致性工件并补 CRM 知识切片',
      priority: 2,
    },
    {
      agent: 'geo-audit',
      title: '生成差距计划（30/60 天）并复核技术审计',
      priority: 3,
    },
    {
      agent: 'geo-authority',
      title: '推进外部曝光计划中需人工确认的条目',
      priority: 4,
    },
    {
      agent: 'geo-monitor',
      title: '3–7 天后复测同一 Prompt 集，对比周环比',
      priority: 5,
    },
  ];

  const monthlyReport = {
    generatedAt: new Date().toISOString(),
    brandName: profile.brandName,
    period: {
      from: trend.series[0]?.createdAt || trend.latest.createdAt,
      to: trend.latest.createdAt,
      runCount: trend.runCount,
    },
    summary: [
      `「${profile.brandName || '品牌'}」GEO 监测月报素材：共 ${trend.runCount} 轮复测。`,
      `最新提及率 ${trend.latest.mentionRate}%、推荐率 ${trend.latest.recommendedRate}%、均分 ${trend.latest.avgScore}。`,
      trend.weekOverWeek?.hasPreviousWeek
        ? `周环比提及率 ${trend.weekOverWeek.mentionRateDelta >= 0 ? '+' : ''}${trend.weekOverWeek.mentionRateDelta} pt。`
        : '尚不足两周数据，周环比待积累。',
      `空白机会 ${opps.length} 个；草稿 ${drafts.length}（可发布 ${ready}，已发 ${published}）。`,
    ].join(' '),
    metrics: {
      mentionRate: trend.latest.mentionRate,
      recommendedRate: trend.latest.recommendedRate,
      avgScore: trend.latest.avgScore,
      opportunityCount: opps.length,
      publishedCount: published,
      readyDraftCount: ready,
    },
    wow: trend.wow,
    weekOverWeek: trend.weekOverWeek,
    engineTrends: trend.engineTrends,
    wins,
    gaps,
    nextTasks,
  };

  let panelRes = null;
  try {
    panelRes = await upsertMonitorPanelArtifact(pid, trend.latest.runId);
  } catch {
    panelRes = null;
  }

  try {
    const art = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-monitor',
      sourceName: 'GEO Monitor Agent',
      outputKey: 'monthly-report',
      label: 'GEO 运营月报素材',
      fileName: 'geo-monthly-report.json',
      format: 'json',
      tags: ['geo-monthly-report'],
      content: monthlyReport,
    });
    return {
      ok: true,
      mode: 'artifact',
      monthlyReport,
      trend,
      panel: panelRes,
      art,
    };
  } catch (err) {
    return {
      ok: true,
      mode: 'local_only',
      monthlyReport,
      trend,
      panel: panelRes,
      artifactError: err instanceof Error ? err.message : String(err),
    };
  }
}
