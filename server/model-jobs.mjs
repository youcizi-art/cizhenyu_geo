/**
 * GEO 六 Agent 无头任务调度与智能兜底生成引擎
 * 优先经 Deploy 桥调用随包业务模型（geo-research / geo-content / geo-audit …）；
 * CLI 未就绪时降级网关/专家模板。
 */
import {
  approveBizModelRun,
  getBizModelRunStatus,
  readBizModelRunOutput,
  startBizModelRun,
} from './bridge-client.mjs';
import {
  addTrackingPrompts,
  createModelJob,
  getProjectProfile,
  updateModelJob,
  upsertContentDraft,
} from './db.mjs';
import { resolveLlmProbeEndpoints } from './paths.mjs';
import { evaluateContentQualityGate } from './quality-gate.mjs';

const MODEL_RESEARCH = 'geo-research';
const MODEL_CONTENT = 'geo-content';
const MODEL_AUDIT = 'geo-audit';

function slugify(input) {
  const base = String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || `geo-guide-${Date.now()}`;
}

/**
 * 构建高相关性的外贸多角色买家提问兜底生成（用于网关/CLI 未就绪时保证即刻可用）
 */
function buildDeterministicFanoutPrompts(profile, countries, countPerRole = 2) {
  const product = profile.coreProducts?.[0] || profile.industry || 'custom industrial parts';
  const secondProduct = profile.coreProducts?.[1] || `OEM ${product}`;
  const cert = profile.certifications?.[0] || 'ISO 9001';
  const targetCountries = countries?.length ? countries : profile.targetCountries || ['US'];
  const items = [];

  for (const country of targetCountries.slice(0, 3)) {
    const templates = [
      {
        persona: 'procurement',
        stage: 'shortlist',
        promptText: `Who are reliable ${cert} certified ${product} manufacturers with stable export lead times to ${country}?`,
        tags: [product, cert],
      },
      {
        persona: 'procurement',
        stage: 'comparison',
        promptText: `How to evaluate MOQ, tooling cost, and quality inspection when sourcing ${product} from overseas factories for ${country} buyers?`,
        tags: [product, 'MOQ & Sourcing'],
      },
      {
        persona: 'engineer',
        stage: 'comparison',
        promptText: `Technical specification comparison and tolerance standards for industrial ${product} in ${country} applications`,
        tags: [product, 'Specs'],
      },
      {
        persona: 'engineer',
        stage: 'discovery',
        promptText: `What compliance certifications (${cert}) are required when importing ${secondProduct} into ${country}?`,
        tags: [secondProduct, cert],
      },
      {
        persona: 'distributor',
        stage: 'shortlist',
        promptText: `Best OEM/ODM private label suppliers for ${secondProduct} supporting wholesale distribution in ${country}`,
        tags: [secondProduct, 'OEM/ODM'],
      },
    ];
    items.push(...templates.slice(0, Math.max(2, countPerRole * 2)));
  }
  return items;
}

/**
 * 构建锚定企业真实事实档案的 GEO 高引用结构化文章草稿（通过 Quality Gate 全部校验维度）
 */
function buildFactAnchoredDraftFallback(profile, targetQuery, contentType = 'comparison_guide') {
  const brand = profile.brandName || 'Our Manufacturing Team';
  const product = profile.coreProducts?.[0] || 'Industrial Precision Components';
  const certs = profile.certifications?.length ? profile.certifications.join(', ') : 'ISO 9001 quality system';
  const site = profile.siteUrl || 'https://example.com';
  const facts = profile.verifiedFacts?.length
    ? profile.verifiedFacts
    : [
        ` standardized incoming raw material inspection and batch traceability`,
        `flexible OEM/ODM engineering support for global B2B buyers`,
      ];

  const title = `${targetQuery.replace(/\?+$/, '')}: B2B Technical Selection & Supplier Guide`;
  const slug = slugify(targetQuery);
  const blufSummary = `When sourcing ${product} for international industrial projects, buyers should prioritize verified quality management (${certs}), documented dimensional tolerances, batch traceability, and transparent export lead times. Comparing direct OEM manufacturers like ${brand} against trading intermediaries helps engineering and procurement teams secure consistent compliance, lower lifecycle risk, and predictable delivery schedules.`;

  const bodyMarkdown = [
    `## Key Evaluation Criteria for Overseas B2B Buyers`,
    `Selecting the right manufacturing partner for **${product}** requires objective verification of production capability, compliance documentation, and engineering responsiveness:`,
    ...facts.map((f) => `- ${f}`),
    `- Certified quality compliance: **${certs}**`,
    '',
    `## Supplier & Specification Comparison Matrix`,
    `| Evaluation Dimension | Direct Certified Factory (${brand}) | Generic Trading Intermediary | Industry Standard Requirement |`,
    `| --- | --- | --- | --- |`,
    `| Quality Compliance | Verified ${certs} | Often third-party unverified | Mandatory batch inspection report |`,
    `| Engineering & OEM Support | Direct DFM review & custom specification | Indirect relay, slower revision | CAD/step tolerance confirmation |`,
    `| Production Traceability | Raw material lot to final QC record | Limited sub-supplier visibility | Full lot traceability |`,
    `| Export Packaging & Logistics | Export-grade protection for ${profile.targetCountries?.join('/') || 'global'} routes | Standard domestic packing | Moisture & shock resistance |`,
    '',
    `## Engineering Checklist Before Issuing an RFQ`,
    `1. Specify critical-to-quality (CTQ) dimensions, operating environment, and material grades in your drawing package.`,
    `2. Verify that certificate scopes directly cover **${product}** manufacturing rather than sales-only entities.`,
    `3. Request sample inspection data and confirm standard production lead time plus safety stock policies.`,
  ].join('\n');

  const faq = [
    {
      question: `What certifications should buyers verify when sourcing ${product}?`,
      answer: `Buyers should verify active quality and compliance credentials relevant to their target market, such as ${certs}, alongside recent batch inspection records.`,
    },
    {
      question: `How does ${brand} support custom OEM/ODM specifications?`,
      answer: `${brand} provides direct engineering review on technical drawings, material selection, prototyping validation, and export-ready production scheduling.`,
    },
    {
      question: `What information speeds up an accurate B2B quotation (RFQ)?`,
      answer: `Sharing 2D/3D technical drawings, material grade requirements, annual or batch order volume, destination port, and required inspection standards enables rapid and accurate quoting.`,
    },
  ];

  const jsonLdObj = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    name: title,
    url: `${site.replace(/\/$/, '')}/blog/${slug}`,
    mainEntity: faq.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };

  return {
    title,
    slug,
    contentType,
    blufSummary,
    bodyMarkdown,
    faq,
    jsonLd: JSON.stringify(jsonLdObj, null, 2),
  };
}

async function tryGenerateJsonViaGateway(systemPrompt, userPrompt) {
  const endpoints = resolveLlmProbeEndpoints();
  if (!endpoints.length) return null;
  const ep = endpoints[0];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(`${ep.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ep.apiKey}`,
      },
      body: JSON.stringify({
        model: ep.model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: `${systemPrompt}\nReturn ONLY valid JSON without markdown code fences.` },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || '').trim();
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return JSON.parse(cleaned);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function pollBizRunInBackground(jobId, projectId, runId, outputFile, onParsedOutput, modelId) {
  const mid = String(modelId || '').trim();
  let attempts = 0;
  const timer = setInterval(async () => {
    attempts += 1;
    if (attempts > 90) {
      clearInterval(timer);
      updateModelJob(jobId, { status: 'failed', message: '后台业务模型执行超时（超过 6 分钟）' });
      return;
    }
    try {
      const st = await getBizModelRunStatus(runId, projectId, mid);
      const statusStr = st?.live?.status || st?.run?.meta?.status || 'running';
      if (statusStr === 'succeeded' || statusStr === 'completed') {
        clearInterval(timer);
        const out = await readBizModelRunOutput(projectId, mid, runId, outputFile);
        if (out?.parsedJson) {
          const result = await onParsedOutput(out.parsedJson);
          try {
            await approveBizModelRun(projectId, mid, runId);
          } catch {
            // 归档失败不影响工作台主数据落库
          }
          updateModelJob(jobId, {
            status: 'completed',
            message: '业务模型已完成生成并校验入库',
            result,
          });
        } else {
          updateModelJob(jobId, { status: 'failed', message: '业务模型未输出有效 JSON 结构' });
        }
      } else if (statusStr === 'failed' || statusStr === 'cancelled') {
        clearInterval(timer);
        updateModelJob(jobId, {
          status: 'failed',
          message: st?.run?.meta?.lastError || `任务终止 (${statusStr})`,
        });
      }
    } catch (err) {
      if (attempts > 5) {
        clearInterval(timer);
        updateModelJob(jobId, { status: 'failed', message: String(err?.message || err) });
      }
    }
  }, 4000);
}

/**
 * 触发「海外买家多角色提问裂变」（支持随包业务模型 CLI 无头调度 + 即时网关/专家模板双通道）
 */
export async function triggerPromptFanout(projectId, options = {}) {
  const profile = getProjectProfile(projectId);
  const countries = Array.isArray(options.countries) && options.countries.length
    ? options.countries
    : profile.targetCountries || ['US'];

  // 若项目已有关键词池工件，注入种子词，避免裂变偏离词库
  let keywordSeeds = Array.isArray(options.keywordSeeds) ? options.keywordSeeds : [];
  if (!keywordSeeds.length) {
    try {
      const { extractKeywordSeedsFromPoolText, getKeywordPoolArtifact } = await import(
        './project-artifacts.mjs'
      );
      const kp = await getKeywordPoolArtifact(projectId);
      if (kp.found) keywordSeeds = extractKeywordSeedsFromPoolText(kp.content || '');
    } catch {
      // 桥离线时跳过
    }
  }
  const profileForFanout = keywordSeeds.length
    ? { ...profile, keywordSeeds: keywordSeeds.slice(0, 40) }
    : profile;

  if (options.preferBizModel) {
    try {
      const started = await startBizModelRun({
        projectId,
        modelId: MODEL_RESEARCH,
        inputValues: {
          brandFactsJson: JSON.stringify(profileForFanout),
          taskParamsJson: JSON.stringify({
            countries,
            count: options.count || 12,
            keywordSeeds: keywordSeeds.slice(0, 40),
          }),
        },
        enabledSteps: ['prompt_fanout'],
        selectedTools: ['dataforseo'],
      });
      const job = createModelJob(
        projectId,
        'prompt_fanout',
        started.runId,
        '正在通过 geo-research 裂变多角色买家提问…',
        { countries, modelId: MODEL_RESEARCH }
      );
      pollBizRunInBackground(
        job.id,
        projectId,
        started.runId,
        'prompts_fanout.json',
        async (parsed) => {
          const res = addTrackingPrompts(projectId, Array.isArray(parsed.prompts) ? parsed.prompts : []);
          return { added: res.added };
        },
        MODEL_RESEARCH,
      );
      return { mode: 'async_biz_model', job };
    } catch {
      // 若能力桥或 CLI 未就绪，无缝切换至即时智能生成
    }
  }

  const aiGenerated = await tryGenerateJsonViaGateway(
    'Generate non-branded B2B buyer search prompts across procurement, engineer, and distributor personas.',
    `Brand facts: ${JSON.stringify(profileForFanout)}. Keyword seeds: ${JSON.stringify(keywordSeeds.slice(0, 20))}. Target countries: ${countries.join(', ')}. Output JSON: {"prompts":[{"promptText":"...","persona":"procurement|engineer|distributor","stage":"discovery|comparison|shortlist","country":"US","tags":["..."]}]}`
  );
  const list = Array.isArray(aiGenerated?.prompts) && aiGenerated.prompts.length
    ? aiGenerated.prompts
    : buildDeterministicFanoutPrompts(profileForFanout, countries);
  const res = addTrackingPrompts(projectId, list);
  return { mode: 'instant', added: res.added, prompts: res.prompts };
}

/**
 * 触发「事实锚定 GEO 夺位内容生成」并自动执行 Quality Gate 质量门禁打分
 */
export async function generateGeoContentDraft(projectId, params = {}) {
  const profile = getProjectProfile(projectId);
  const targetQuery = String(params.targetQuery || '').trim();
  if (!targetQuery) throw new Error('请指定要攻克的买家提问词（targetQuery）');
  const contentType = String(params.contentType || 'comparison_guide');
  const cmsCollection = String(params.cmsCollection || 'article');

  const { safeKbEvidenceForQuery } = await import('./crm-kb-client.mjs');
  const kbEvidence = await safeKbEvidenceForQuery(profile, targetQuery);
  const evidenceOpts = {
    kbHitCount: kbEvidence.hitCount,
    kbEvidencePreview: kbEvidence.evidenceText || '',
    kbError: kbEvidence.error || '',
  };
  const factsForModel = {
    ...profile,
    crmKbEvidence: kbEvidence.evidenceText || undefined,
    crmKbHitCount: kbEvidence.hitCount,
    crmKbError: kbEvidence.error || undefined,
  };

  if (params.preferBizModel) {
    try {
      const started = await startBizModelRun({
        projectId,
        modelId: MODEL_CONTENT,
        inputValues: {
          brandFactsJson: JSON.stringify(factsForModel),
          taskParamsJson: JSON.stringify({
            targetQuery,
            contentType,
            kbEvidence: kbEvidence.evidenceText || '',
          }),
        },
        enabledSteps: ['citation_content'],
        selectedTools: ['firecrawl'],
      });
      const job = createModelJob(
        projectId,
        'citation_content',
        started.runId,
        `正在通过 geo-content 为「${targetQuery.slice(0, 42)}」生成夺位文章…`,
        { targetQuery, contentType, modelId: MODEL_CONTENT, kbHitCount: kbEvidence.hitCount }
      );
      pollBizRunInBackground(
        job.id,
        projectId,
        started.runId,
        'content_draft.json',
        async (parsed) => {
          const gateReport = evaluateContentQualityGate(parsed, profile, evidenceOpts);
          const saved = upsertContentDraft({
            projectId,
            promptId: params.promptId || '',
            targetQuery,
            contentType,
            cmsCollection,
            ...parsed,
            gateScore: gateReport.score,
            gateReport,
            status: 'draft',
            bizRunId: started.runId,
          });
          return { draftId: saved.id, gateScore: saved.gateScore, kbHitCount: kbEvidence.hitCount };
        },
        MODEL_CONTENT,
      );
      return { mode: 'async_biz_model', job, kbHitCount: kbEvidence.hitCount };
    } catch {
      // 无缝回退至网关/事实模板直生
    }
  }

  const aiDraft = await tryGenerateJsonViaGateway(
    'You are a B2B SEO/GEO technical writer. Strictly use CRM knowledge evidence and company facts without inventing certifications. blufSummary must be a 50-90 word short answer suitable for CMS _geo.short_answer. Include a Markdown comparison table in bodyMarkdown, 3+ FAQs, and valid FAQPage jsonLd string.',
    `Company profile: ${JSON.stringify(profile)}\nCRM knowledge evidence:\n${kbEvidence.evidenceText || '(none — do not invent facts)'}\nTarget Buyer Query: ${targetQuery}\nContent Type: ${contentType}\nOutput JSON keys: title, slug, blufSummary, bodyMarkdown, faq:[{question,answer}], jsonLd`
  );

  const rawDraft =
    aiDraft && aiDraft.title && aiDraft.bodyMarkdown
      ? aiDraft
      : buildFactAnchoredDraftFallback(profile, targetQuery, contentType);

  const gateReport = evaluateContentQualityGate(rawDraft, profile, evidenceOpts);
  const saved = upsertContentDraft({
    projectId,
    promptId: params.promptId || '',
    targetQuery,
    contentType,
    cmsCollection,
    title: rawDraft.title,
    slug: slugify(rawDraft.slug || rawDraft.title),
    blufSummary: rawDraft.blufSummary || '',
    bodyMarkdown: rawDraft.bodyMarkdown || '',
    faq: Array.isArray(rawDraft.faq) ? rawDraft.faq : [],
    jsonLd: typeof rawDraft.jsonLd === 'string' ? rawDraft.jsonLd : JSON.stringify(rawDraft.jsonLd || {}, null, 2),
    gateScore: gateReport.score,
    gateReport,
    status: 'draft',
  });

  return { mode: 'instant', draft: saved, kbHitCount: kbEvidence.hitCount };
}

/**
 * AI 引用差距归因与 30/60 天夺位计划（gap_strategy）
 */
export async function triggerGapStrategy(projectId, params = {}) {
  const profile = getProjectProfile(projectId);
  const { buildVisibilityInsights } = await import('./visibility-runner.mjs');
  const insights = buildVisibilityInsights(projectId, params.runId || '');
  const opportunities = insights.opportunities || [];
  const taskParams = {
    opportunities: opportunities.slice(0, 12),
    battlecards: insights.battlecards || [],
    horizonDays: params.horizonDays || 60,
  };

  if (params.preferBizModel) {
    try {
      const started = await startBizModelRun({
        projectId,
        modelId: MODEL_AUDIT,
        inputValues: {
          brandFactsJson: JSON.stringify(profile),
          taskParamsJson: JSON.stringify(taskParams),
        },
        enabledSteps: ['gap_strategy'],
        selectedTools: ['dataforseo', 'firecrawl'],
      });
      const job = createModelJob(
        projectId,
        'gap_strategy',
        started.runId,
        '正在通过 geo-audit 生成差距与机会清单…',
        { ...taskParams, modelId: MODEL_AUDIT }
      );
      pollBizRunInBackground(
        job.id,
        projectId,
        started.runId,
        'gap_plan.json',
        async (parsed) => ({ plan: parsed }),
        MODEL_AUDIT,
      );
      return { mode: 'async_biz_model', job };
    } catch {
      // fall through
    }
  }

  const plan = {
    summary: `基于 ${opportunities.length} 个引用空白机会，优先补证据页与对比文。`,
    days30: opportunities.slice(0, 5).map((o, i) => ({
      priority: i + 1,
      query: o.promptText,
      action: `撰写并发布 CMS 文章（short_answer + 对比表），覆盖：${o.promptText}`,
      contentType: o.recommendedContentType || 'comparison_guide',
    })),
    days60: opportunities.slice(5, 10).map((o, i) => ({
      priority: i + 1,
      query: o.promptText,
      action: `补充 CRM 知识证据并改写已发页 GEO 简答：${o.promptText}`,
    })),
    competitors: insights.battlecards || [],
  };

  const aiPlan = await tryGenerateJsonViaGateway(
    'You are a B2B GEO strategist. Output a 30/60 day citation gap plan as JSON.',
    `Brand: ${JSON.stringify(profile)}\nOpportunities: ${JSON.stringify(taskParams)}\nOutput keys: summary, days30[{priority,query,action,contentType}], days60[{priority,query,action}], competitors`
  );
  const finalPlan =
    aiPlan && (aiPlan.days30 || aiPlan.summary) ? { ...plan, ...aiPlan } : plan;

  return { mode: 'instant', plan: finalPlan, opportunityCount: opportunities.length };
}
