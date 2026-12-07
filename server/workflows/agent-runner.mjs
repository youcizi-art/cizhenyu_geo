/**
 * 6 个随包 GEO 业务模型无头调度器（经 Deploy 能力桥触发 + 轮询 + Schema 校验入池）
 * 不再伪造降级假数据：Deploy 业务模型运行失败时明确透出错误，由用户决定是否切换网关。
 */
import {
  approveBizModelRun,
  getBizModelRunStatus,
  readBizModelRunOutput,
  startBizModelRun,
} from '../core/bridge-client.mjs';
import { addTrackingPrompts, getProjectProfile, listAtomicFacts } from '../core/db-queries.mjs';
import { createModelJob, listOwnedPages, updateModelJob, upsertContentDraft } from '../core/db-records.mjs';
import { safeKbEvidenceForQuery } from '../integrations/cms-crm.mjs';
import { extractKeywordSeedsFromPoolText, getKeywordPoolArtifact } from '../integrations/search-crawl.mjs';
import { evaluateContentQualityGate } from '../modules/content-studio.mjs';
import { buildMonitorInsights } from '../modules/monitor-metrics.mjs';

function pollBizRunInBackground(projectId, jobId, modelId, runId, outputFile, onParsedOutput) {
  let attempts = 0;
  const timer = setInterval(async () => {
    attempts += 1;
    if (attempts > 90) {
      clearInterval(timer);
      updateModelJob(projectId, jobId, { status: 'failed', message: '业务模型执行超时（超过 6 分钟）' });
      return;
    }
    try {
      const st = await getBizModelRunStatus(runId, projectId, modelId);
      const statusStr = st?.live?.status || st?.run?.meta?.status || 'running';
      if (statusStr === 'succeeded' || statusStr === 'completed') {
        clearInterval(timer);
        const out = await readBizModelRunOutput(projectId, modelId, runId, outputFile);
        if (out?.parsedJson) {
          const result = await onParsedOutput(out.parsedJson);
          try {
            await approveBizModelRun(projectId, modelId, runId);
          } catch {
            // 归档失败不阻断落库
          }
          updateModelJob(projectId, jobId, { status: 'completed', message: `${modelId} 已完成并落库`, result });
        } else {
          updateModelJob(projectId, jobId, { status: 'failed', message: `${modelId} 未输出有效 JSON（${outputFile}）` });
        }
      } else if (statusStr === 'failed' || statusStr === 'cancelled') {
        clearInterval(timer);
        updateModelJob(projectId, jobId, { status: 'failed', message: st?.run?.meta?.lastError || `任务终止 (${statusStr})` });
      }
    } catch (err) {
      if (attempts > 5) {
        clearInterval(timer);
        updateModelJob(projectId, jobId, { status: 'failed', message: String(err?.message || err) });
      }
    }
  }, 4000);
}

/**
 * 触发 geo-research 多角色提问裂变
 */
export async function launchGeoResearchFanout(projectId, options = {}) {
  const profile = getProjectProfile(projectId);
  const countries = Array.isArray(options.countries) && options.countries.length ? options.countries : profile.targetCountries || ['US'];
  const kp = await getKeywordPoolArtifact(projectId);
  const keywordSeeds = kp.found ? extractKeywordSeedsFromPoolText(kp.content, 30) : [];

  const started = await startBizModelRun({
    projectId,
    modelId: 'geo-research',
    inputValues: {
      brandFactsJson: JSON.stringify({ ...profile, atomicFacts: listAtomicFacts(projectId) }),
      taskParamsJson: JSON.stringify({ countries, count: Number(options.count || 12), keywordSeeds }),
    },
    enabledSteps: ['prompt_fanout'],
    selectedTools: ['dataforseo'],
  });

  const job = createModelJob(projectId, 'prompt_fanout', 'geo-research', started.runId, 'geo-research 正在裂变多角色买家问题…', { countries });
  pollBizRunInBackground(projectId, job.id, 'geo-research', started.runId, 'prompts_fanout.json', async (parsed) => {
    const res = addTrackingPrompts(projectId, Array.isArray(parsed.prompts) ? parsed.prompts : []);
    return { added: res.added };
  });
  return { mode: 'async_biz_model', job };
}

/**
 * 触发 geo-content 基于真实证据生成内容草稿
 */
export async function launchGeoContentAgent(projectId, params = {}) {
  const profile = getProjectProfile(projectId);
  const targetQuery = String(params.targetQuery || '').trim();
  if (!targetQuery) throw new Error('请指定要攻克的目标问题（targetQuery）');

  const atomicFacts = listAtomicFacts(projectId);
  const ownedPages = listOwnedPages(projectId);
  const kb = await safeKbEvidenceForQuery(profile, targetQuery);

  const started = await startBizModelRun({
    projectId,
    modelId: 'geo-content',
    inputValues: {
      brandFactsJson: JSON.stringify({ ...profile, atomicFacts, crmKbEvidence: kb.evidenceText }),
      taskParamsJson: JSON.stringify({ targetQuery, contentType: params.contentType || 'comparison_guide', mode: params.mode || 'create', ownedPages: ownedPages.slice(0, 10) }),
    },
    enabledSteps: ['citation_content'],
    selectedTools: ['firecrawl'],
  });

  const job = createModelJob(projectId, 'citation_content', 'geo-content', started.runId, `geo-content 正在撰写「${targetQuery.slice(0, 40)}」…`, { targetQuery });
  pollBizRunInBackground(projectId, job.id, 'geo-content', started.runId, 'content_draft.json', async (parsed) => {
    const gateReport = evaluateContentQualityGate(parsed, profile, {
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
      ...parsed,
      gateScore: gateReport.score,
      gateReport,
      status: 'draft',
      bizRunId: started.runId,
    });
    return { draftId: saved.id, gateScore: saved.gateScore };
  });
  return { mode: 'async_biz_model', job, kbHitCount: kb.hitCount };
}

/**
 * 触发 geo-audit 差距归因与 30/60 天夺位计划
 */
export async function launchGeoAuditGapPlan(projectId, params = {}) {
  const profile = getProjectProfile(projectId);
  const insights = buildMonitorInsights(projectId, params.runId || '');
  const started = await startBizModelRun({
    projectId,
    modelId: 'geo-audit',
    inputValues: {
      brandFactsJson: JSON.stringify(profile),
      taskParamsJson: JSON.stringify({
        metrics: insights.metrics,
        opportunities: insights.opportunities.slice(0, 15),
        battlecards: insights.battlecards,
        topCitationSources: insights.citationSources.slice(0, 15),
      }),
    },
    enabledSteps: ['gap_strategy'],
    selectedTools: ['dataforseo', 'firecrawl'],
  });

  const job = createModelJob(projectId, 'gap_strategy', 'geo-audit', started.runId, 'geo-audit 正在生成差距归因与夺位计划…', {});
  pollBizRunInBackground(projectId, job.id, 'geo-audit', started.runId, 'gap_plan.json', async (parsed) => ({ plan: parsed }));
  return { mode: 'async_biz_model', job };
}
