/**
 * 6 个随包 GEO 业务模型无头调度器（经 Deploy 能力桥触发 + 轮询 + Schema 校验入池）
 * 不再伪造降级假数据：Deploy 业务模型运行失败时明确透出错误，由用户决定是否切换网关。
 */
import {
  approveBizModelRun,
  getBizModelRunStatus,
  readBizModelRunOutput,
  startBizModelRun,
  upsertProjectArtifact,
} from '../core/bridge-client.mjs';
import { addTrackingPrompts, getProjectProfile, listAtomicFacts, listBrandEntities } from '../core/db-queries.mjs';
import {
  createModelJob,
  listDeliverableReports,
  listOwnedPages,
  saveDeliverableReport,
  updateModelJob,
  upsertContentDraft,
} from '../core/db-records.mjs';
import { safeKbEvidenceForQuery } from '../integrations/cms-crm.mjs';
import { extractKeywordSeedsFromPoolText, getKeywordPoolArtifact } from '../integrations/search-crawl.mjs';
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

const AGENT_DIAGNOSIS_RETURN_FORMAT = {
  diagnosis_report: {
    required: ['summary', 'evidence', 'issues', 'recommendations', 'limitations'],
    evidenceItem: { tool: 'string', action: 'string', urlOrQuery: 'string', finding: 'string' },
    issueItem: {
      priority: 'P0|P1|P2',
      category: 'string',
      title: 'string',
      evidenceRef: 'string',
      action: 'string',
    },
  },
  rules: [
    'Return valid UTF-8 JSON only in the declared output files.',
    'Do not invent scores, crawl results, backlinks, DR, or rankings without live tool evidence.',
    'Every issue and recommendation must reference evidence[] via evidenceRef when possible.',
    'List missing tools, auth failures, and fetch errors honestly in limitations[].',
    'Scope is on-site SEO/GEO technical readiness only; do not claim cross-LLM Q&A visibility (AEO).',
  ],
};

function summarizePriorSiteDiagnosis(report) {
  if (!report?.payload || typeof report.payload !== 'object') return null;
  const p = report.payload;
  const categories = Array.isArray(p.categories) ? p.categories : [];
  const fails = [];
  const warns = [];
  for (const cat of categories) {
    for (const item of cat.items || []) {
      const row = { category: cat.name || cat.id || '', title: item.title || item.name || '', status: item.status };
      if (item.status === 'fail' || item.status === 'error') fails.push(row);
      else if (item.status === 'warn' || item.status === 'warning') warns.push(row);
    }
  }
  return {
    reportId: report.id,
    title: report.title,
    createdAt: report.createdAt,
    totalScore: p.totalScore ?? null,
    grade: p.grade || null,
    priorityAction: p.priorityAction || p.recommendations?.[0] || null,
    topFails: fails.slice(0, 12),
    topWarns: warns.slice(0, 12),
  };
}

function validateAgentDiagnosisReport(diagnosis) {
  if (!diagnosis || typeof diagnosis !== 'object') {
    throw new Error('diagnosis_report.json missing or invalid');
  }
  const required = AGENT_DIAGNOSIS_RETURN_FORMAT.diagnosis_report.required;
  const missing = required.filter((k) => !(k in diagnosis));
  if (missing.length) {
    throw new Error(`diagnosis_report missing required fields: ${missing.join(', ')}`);
  }
  if (typeof diagnosis.summary !== 'string' || !diagnosis.summary.trim()) {
    throw new Error('diagnosis_report.summary must be a non-empty string');
  }
  for (const key of ['evidence', 'issues', 'recommendations', 'limitations']) {
    if (!Array.isArray(diagnosis[key])) {
      throw new Error(`diagnosis_report.${key} must be an array`);
    }
  }
  if (!diagnosis.evidence.length) {
    throw new Error('diagnosis_report.evidence must include at least one tool-backed finding');
  }
  return true;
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

/**
 * Agent diagnosis: geo-audit tech_audit + gap_strategy with live tools.
 * English brief/schema only. Persists reportType agent_diagnosis (does not replace rule-engine site_diagnosis).
 */
export async function launchGeoAuditAgentDiagnosis(projectId, params = {}) {
  const profile = getProjectProfile(projectId);
  const targetUrl = String(params.url || params.siteUrl || profile.siteUrl || '').trim();
  if (!targetUrl) throw new Error('请先填写目标网站网址');

  let hostname = targetUrl;
  try {
    hostname = new URL(targetUrl.includes('://') ? targetUrl : `https://${targetUrl}`).hostname;
  } catch {
    /* keep raw */
  }

  const mode = params.mode === 'site' ? 'site' : 'single';
  const atomicFacts = listAtomicFacts(projectId);
  const entities = listBrandEntities(projectId);
  const ownedPages = listOwnedPages(projectId);
  const insights = buildMonitorInsights(projectId, params.runId || '');
  const priorReports = listDeliverableReports(projectId, 12);
  const priorSite = priorReports.find((r) => r.reportType === 'site_diagnosis');
  const priorRuleSummary = summarizePriorSiteDiagnosis(priorSite);

  const brandFacts = {
    ...profile,
    atomicFacts,
    entities,
    competitors: profile.competitors || [],
  };

  const taskParams = {
    instruction:
      'Run a live on-site SEO/GEO technical diagnosis for the target URL. Use selected tools to fetch real evidence. Produce diagnosis_report.json, tech_audit_plan.json, and gap_plan.json. Never invent crawl results, scores, backlinks, DR, or rankings. If a tool is unavailable, record it in limitations[].',
    targetUrl,
    mode,
    cmsBinding: {
      bound: Boolean(profile.crmSiteId || profile.siteKey),
      crmSiteId: profile.crmSiteId || '',
      siteKey: profile.siteKey || '',
      ownedPageCount: ownedPages.length,
    },
    priorRuleEngineSummary: priorRuleSummary,
    localMonitorMetrics: {
      metrics: insights.metrics || null,
      opportunityCount: Array.isArray(insights.opportunities) ? insights.opportunities.length : 0,
      topCitationSources: (insights.citationSources || []).slice(0, 10),
    },
    scope: {
      include: ['on-site SEO/GEO technical readiness', 'crawlability', 'schema', 'AI-bot access', 'content extractability'],
      exclude: ['cross-LLM Q&A visibility (AEO)', 'invented backlink/DR/rank figures without tools'],
    },
    returnFormat: AGENT_DIAGNOSIS_RETURN_FORMAT,
  };

  const started = await startBizModelRun({
    projectId,
    modelId: 'geo-audit',
    inputValues: {
      brandFactsJson: JSON.stringify(brandFacts),
      taskParamsJson: JSON.stringify(taskParams),
    },
    enabledSteps: ['tech_audit', 'gap_strategy'],
    selectedTools: ['firecrawl', 'gsc', 'dataforseo', 'crawl4ai'],
  });

  if (!started?.runId) {
    throw new Error(started?.error || 'Deploy 桥未启动 geo-audit，请确认客户端已连接且模型已就绪');
  }

  const job = createModelJob(
    projectId,
    'agent_diagnosis',
    'geo-audit',
    started.runId,
    `Agent 诊断进行中：${hostname}…`,
    { targetUrl, mode }
  );

  const outputFiles = ['diagnosis_report.json', 'tech_audit_plan.json', 'gap_plan.json'];
  pollBizRunInBackground(projectId, job.id, 'geo-audit', started.runId, outputFiles, async (parsedByFile) => {
    const diagnosis = parsedByFile['diagnosis_report.json'];
    const techAudit = parsedByFile['tech_audit_plan.json'] || null;
    const gapPlan = parsedByFile['gap_plan.json'] || null;
    validateAgentDiagnosisReport(diagnosis);

    const payload = {
      kind: 'agent_diagnosis',
      generatedAt: new Date().toISOString(),
      targetUrl,
      mode,
      source: 'geo-audit',
      bizRunId: started.runId,
      toolsUsed: ['firecrawl', 'gsc', 'dataforseo', 'crawl4ai'],
      priorRuleEngineSummary: priorRuleSummary,
      diagnosis,
      techAuditPlan: techAudit,
      gapPlan,
    };

    const saved = saveDeliverableReport(projectId, {
      reportType: 'agent_diagnosis',
      title: `${hostname} · Agent 诊断（工具实测）`,
      summary: String(diagnosis.summary).slice(0, 240),
      payload,
      artifactMode: 'local_only',
    });

    const artifactJobs = [
      upsertProjectArtifact({
        projectId,
        sourceId: 'geo-audit',
        sourceName: 'GEO Audit',
        outputKey: 'diagnosis',
        label: 'Agent diagnosis report',
        fileName: 'diagnosis_report.json',
        format: 'json',
        tags: ['geo-diagnosis'],
        content: diagnosis,
      }),
    ];
    if (gapPlan) {
      artifactJobs.push(
        upsertProjectArtifact({
          projectId,
          sourceId: 'geo-audit',
          sourceName: 'GEO Audit',
          outputKey: 'opportunity-list',
          label: 'GEO opportunity list',
          fileName: 'gap_plan.json',
          format: 'json',
          tags: ['geo-opportunity-list'],
          content: gapPlan,
        })
      );
    }
    if (techAudit) {
      artifactJobs.push(
        upsertProjectArtifact({
          projectId,
          sourceId: 'geo-audit',
          sourceName: 'GEO Audit',
          outputKey: 'tech-audit',
          label: 'Tech audit GEO plan',
          fileName: 'tech_audit_plan.json',
          format: 'json',
          tags: ['tech-audit-geo'],
          content: techAudit,
        })
      );
    }
    await Promise.allSettled(artifactJobs);

    return { reportId: saved.id, evidenceCount: diagnosis.evidence.length, issueCount: diagnosis.issues.length };
  });

  return { mode: 'async_biz_model', job };
}
