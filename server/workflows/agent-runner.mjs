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
import { addTrackingPrompts, getProjectProfile, listAtomicFacts, listBrandEntities } from '../core/db-queries.mjs';
import {
  createModelJob,
  listOwnedPages,
  updateModelJob,
  upsertContentDraft,
} from '../core/db-records.mjs';
import { safeKbEvidenceForQuery } from '../integrations/cms-crm.mjs';
import { extractKeywordSeedsFromPoolText, getKeywordPoolArtifact } from '../integrations/search-crawl.mjs';
import {
  normalizeAgentDailyDiagnosis,
  normalizeAgentSiteDiagnosis,
  persistAgentDailyDiagnosis,
  persistAgentSiteDiagnosis,
} from '../modules/agent-diagnosis-persist.mjs';
import { evaluateContentQualityGate } from '../modules/content-studio.mjs';
import { buildMonitorInsights } from '../modules/monitor-metrics.mjs';

/**
 * @param {string} projectId
 * @param {string} jobId
 * @param {string} modelId
 * @param {string} runId
 * @param {string|string[]} outputFile - single filename or list of filenames
 * @param {(parsed: any) => Promise<any>} onParsedOutput - receives parsedJson, or { [fileName]: parsedJson } when multiple
 */
function pollBizRunInBackground(projectId, jobId, modelId, runId, outputFile, onParsedOutput) {
  const outputFiles = Array.isArray(outputFile) ? outputFile.filter(Boolean) : [outputFile].filter(Boolean);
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
        if (!outputFiles.length) {
          updateModelJob(projectId, jobId, { status: 'failed', message: `${modelId} 未配置输出文件` });
          return;
        }
        const parsedByFile = {};
        for (const file of outputFiles) {
          const out = await readBizModelRunOutput(projectId, modelId, runId, file);
          if (out?.parsedJson) parsedByFile[file] = out.parsedJson;
        }
        const primary = outputFiles.length === 1 ? parsedByFile[outputFiles[0]] : null;
        if (primary || (outputFiles.length > 1 && Object.keys(parsedByFile).length > 0)) {
          try {
            const result = await onParsedOutput(outputFiles.length === 1 ? primary : parsedByFile);
            try {
              await approveBizModelRun(projectId, modelId, runId);
            } catch {
              // 归档失败不阻断落库
            }
            updateModelJob(projectId, jobId, { status: 'completed', message: `${modelId} 已完成并落库`, result });
          } catch (err) {
            updateModelJob(projectId, jobId, {
              status: 'failed',
              message: String(err?.message || err || `${modelId} 结果校验失败`),
            });
          }
        } else {
          updateModelJob(projectId, jobId, {
            status: 'failed',
            message: `${modelId} 未输出有效 JSON（${outputFiles.join(', ')}）`,
          });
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

/** Same report contract as the rule engine — Agent must fill this shape via live tools. */
const SITE_DIAGNOSIS_RETURN_FORMAT = {
  outputFile: 'diagnosis_report.json',
  requiredTopLevel: [
    'totalScore',
    'grade',
    'priorityAction',
    'categories',
    'recommendations',
    'evidence',
    'strengths',
    'gaps',
    'funnel',
    'risks',
  ],
  categoryItem: {
    key: 'string',
    name: 'string',
    enName: 'string',
    weight: 'number',
    score: 'number 0-100',
    passCount: 'number',
    warnCount: 'number',
    failCount: 'number',
    items: [{ key: 'string', label: 'string', status: 'pass|warn|fail', value: 'string', score: 'number', tip: 'string', priority: 'P0|P1|P2' }],
  },
  grade: { code: 'A|B|C|D', label: 'string', tone: 'ok|info|warn|danger', verdict: 'string' },
  evidenceObject: {
    finalUrl: 'string',
    statusCode: 'number',
    ttfbMs: 'number',
    htmlSizeKb: 'number',
    effectiveWords: 'number',
    title: 'string',
    description: 'string',
    h1: 'string',
    schemaTypes: 'string[]',
    robotsFound: 'boolean',
    sitemapFound: 'boolean',
    llmsFound: 'boolean',
    imgCount: 'number',
    tableCount: 'number',
    listCount: 'number',
  },
  rules: [
    'Write diagnosis_report.json as a SiteDiagnosisReport isomorphic to the rule-engine site diagnosis.',
    'Use live tools only. Never invent crawl status codes, scores, backlinks, DR, or rankings.',
    'Respect taskParams.mode: single = one URL deep audit; site = multi-page / template sampling when tools allow.',
    'Do not claim cross-LLM Q&A visibility (AEO). Put missing tools / failures in limitations[] (optional array).',
  ],
};

const DAILY_DIAGNOSIS_RETURN_FORMAT = {
  outputFile: 'diagnosis_report.json',
  requiredTopLevel: ['summary', 'kpis', 'alerts', 'sources'],
  summary: { redCount: 'number', yellowCount: 'number', greenCount: 'number', connectedCount: 'number', totalSources: 'number' },
  sourceItem: { id: 'string', name: 'string', status: 'ok|unconfigured|error|skipped', summary: 'string', data: 'object|null' },
  alertItem: {
    level: 'red|yellow|green',
    module: 'string',
    title: 'string',
    detail: 'string',
    actionLabel: 'string',
    actionTab: 'string',
  },
  rules: [
    'Write diagnosis_report.json as a DailyDiagnosisReport isomorphic to the rule-engine daily diagnosis.',
    'Honor taskParams.days (7 or 28) as the comparison window.',
    'Probe available tools (gsc, dataforseo, firecrawl/crawl4ai, etc.). Mark unavailable sources as unconfigured — never invent metrics.',
    'includePaidDfs=false means skip paid DataForSEO AI sampling unless explicitly enabled.',
  ],
};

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

/**
 * Agent diagnosis — same deliverable as rule engine (site_diagnosis / daily_diagnosis).
 * Constraints (mode single|site, days 7|28, includePaidDfs) are passed in the English brief.
 */
export async function launchGeoAuditAgentDiagnosis(projectId, params = {}) {
  const profile = getProjectProfile(projectId);
  const kind = params.kind === 'daily' ? 'daily' : 'site';
  const targetUrl = String(params.url || params.siteUrl || profile.siteUrl || '').trim();
  if (!targetUrl) throw new Error('请先填写目标网站网址');

  let hostname = targetUrl;
  try {
    hostname = new URL(targetUrl.includes('://') ? targetUrl : `https://${targetUrl}`).hostname;
  } catch {
    /* keep raw */
  }

  const mode = params.mode === 'site' ? 'site' : 'single';
  const days = Number(params.days) === 28 ? 28 : 7;
  const includePaidDfs = Boolean(params.includePaidDfs);
  const atomicFacts = listAtomicFacts(projectId);
  const entities = listBrandEntities(projectId);
  const ownedPages = listOwnedPages(projectId);
  const insights = buildMonitorInsights(projectId, params.runId || '');
  const toolsUsed = ['firecrawl', 'gsc', 'dataforseo', 'crawl4ai'];

  const brandFacts = {
    ...profile,
    atomicFacts,
    entities,
    competitors: profile.competitors || [],
  };

  const taskParams =
    kind === 'daily'
      ? {
          instruction:
            'Run a live daily operations diagnosis for the target site. Honor days (7 or 28) as the comparison window and includePaidDfs. Probe GSC / Bing / analytics / crawl tools when available. Write diagnosis_report.json as a DailyDiagnosisReport identical in shape to the rule-engine daily diagnosis (summary, kpis, alerts, sources). Never invent metrics for unconfigured sources.',
          diagnosisKind: 'daily',
          targetUrl,
          siteUrl: targetUrl,
          days,
          includePaidDfs,
          brandName: profile.brandName || '',
          cmsBinding: {
            bound: Boolean(profile.crmSiteId || profile.siteKey),
            crmSiteId: profile.crmSiteId || '',
            siteKey: profile.siteKey || '',
          },
          localMonitorMetrics: {
            metrics: insights.metrics || null,
            opportunityCount: Array.isArray(insights.opportunities) ? insights.opportunities.length : 0,
          },
          returnFormat: DAILY_DIAGNOSIS_RETURN_FORMAT,
        }
      : {
          instruction:
            'Run a live on-site SEO/GEO technical diagnosis. Honor mode: single = deep audit of the target URL only; site = whole-site / multi-page sampling when tools allow. Write diagnosis_report.json as a SiteDiagnosisReport identical in shape to the rule-engine site diagnosis (totalScore, grade, categories[], recommendations[], evidence object, strengths, gaps, funnel, risks). Also produce tech_audit_plan.json and gap_plan.json when useful. Never invent crawl results, scores, backlinks, DR, or rankings.',
          diagnosisKind: 'site',
          targetUrl,
          mode,
          includePaidDfs,
          cmsBinding: {
            bound: Boolean(profile.crmSiteId || profile.siteKey),
            crmSiteId: profile.crmSiteId || '',
            siteKey: profile.siteKey || '',
            ownedPageCount: ownedPages.length,
          },
          localMonitorMetrics: {
            metrics: insights.metrics || null,
            opportunityCount: Array.isArray(insights.opportunities) ? insights.opportunities.length : 0,
            topCitationSources: (insights.citationSources || []).slice(0, 10),
          },
          returnFormat: SITE_DIAGNOSIS_RETURN_FORMAT,
        };

  const started = await startBizModelRun({
    projectId,
    modelId: 'geo-audit',
    inputValues: {
      brandFactsJson: JSON.stringify(brandFacts),
      taskParamsJson: JSON.stringify(taskParams),
    },
    enabledSteps: kind === 'daily' ? ['gap_strategy'] : ['tech_audit', 'gap_strategy'],
    selectedTools: toolsUsed,
  });

  if (!started?.runId) {
    throw new Error(started?.error || 'Deploy 桥未启动 geo-audit，请确认客户端已连接且模型已就绪');
  }

  const jobLabel =
    kind === 'daily'
      ? `Agent 日常诊断进行中：${hostname}（近 ${days} 天）…`
      : `Agent 诊断进行中：${hostname}（${mode === 'site' ? '整站' : '单页'}）…`;

  const job = createModelJob(projectId, 'agent_diagnosis', 'geo-audit', started.runId, jobLabel, {
    targetUrl,
    mode,
    kind,
    days,
    includePaidDfs,
  });

  const startedAt = Date.now();
  pollBizRunInBackground(projectId, job.id, 'geo-audit', started.runId, 'diagnosis_report.json', async (parsed) => {
    const durationMs = Date.now() - startedAt;
    if (kind === 'daily') {
      const report = normalizeAgentDailyDiagnosis(parsed, {
        projectId,
        targetUrl,
        siteUrl: targetUrl,
        brandName: profile.brandName || '',
        days,
        includePaidDfs,
        bizRunId: started.runId,
        toolsUsed,
        durationMs,
      });
      const saved = await persistAgentDailyDiagnosis(projectId, report);
      return { reportId: saved.id, reportType: 'daily_diagnosis', kind };
    }

    const report = normalizeAgentSiteDiagnosis(parsed, {
      projectId,
      targetUrl,
      mode,
      bizRunId: started.runId,
      toolsUsed,
      durationMs,
    });
    const saved = await persistAgentSiteDiagnosis(projectId, report);
    return { reportId: saved.id, reportType: 'site_diagnosis', kind, totalScore: report.totalScore };
  });

  return { mode: 'async_biz_model', job, diagnosisKind: kind };
}
