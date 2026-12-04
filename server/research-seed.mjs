/**
 * geo-research 种子：从 Prompt 库派生意图分类与选题规划，并写入工件池。
 */
import { upsertProjectArtifact } from './bridge-client.mjs';
import { listTrackingPrompts } from './db.mjs';

const INTENT_RULES = [
  { intent: 'product_cognition', label: '产品认知', re: /\bwhat is\b|\bdefine\b|是什么|介绍/i },
  { intent: 'product_selection', label: '产品选择', re: /\bbest\b|\bwhich\b|选哪|推荐哪/i },
  { intent: 'product_comparison', label: '产品对比', re: /\bvs\b|\bversus\b|对比|比较/i },
  { intent: 'sourcing', label: '采购需求', re: /\bsupplier\b|\bmanufacturer\b|\bimport\b|供应商|厂家|采购/i },
  { intent: 'business_decision', label: '商业决策', re: /\bwholesale\b|\bretailer\b|\bMOQ\b|批发|决策/i },
  { intent: 'technical', label: '产品技术', re: /\bhow does\b|\bspec\b|\btolerance\b|技术|参数/i },
  { intent: 'supplier_eval', label: '供应商评估', re: /\bevaluate\b|\baudit\b|\bcertif|验厂|评估/i },
];

function classifyIntent(text) {
  for (const rule of INTENT_RULES) {
    if (rule.re.test(text)) return rule;
  }
  return { intent: 'sourcing', label: '采购需求' };
}

function contentTypeForIntent(intent) {
  switch (intent) {
    case 'product_comparison':
      return 'comparison_guide';
    case 'technical':
      return 'technical_doc';
    case 'product_cognition':
      return 'product_knowledge';
    case 'supplier_eval':
      return 'buying_guide';
    default:
      return 'faq_hub';
  }
}

export async function buildResearchSeedArtifacts(projectId) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');

  const prompts = listTrackingPrompts(pid);
  if (!prompts.length) {
    throw new Error('当前没有 Prompt，请先裂变或导入客户问题');
  }

  const buckets = new Map();
  for (const p of prompts) {
    const rule = classifyIntent(p.promptText);
    const cur = buckets.get(rule.intent) || {
      intent: rule.intent,
      label: rule.label,
      promptCount: 0,
      examplePrompts: [],
    };
    cur.promptCount += 1;
    if (cur.examplePrompts.length < 3) cur.examplePrompts.push(p.promptText);
    buckets.set(rule.intent, cur);
  }

  const intents = [...buckets.values()].sort((a, b) => b.promptCount - a.promptCount);
  const intentMap = {
    summary: `已对 ${prompts.length} 条 Prompt 完成意图归类，覆盖 ${intents.length} 类意图。`,
    intents,
  };

  const topics = prompts.slice(0, 40).map((p, i) => {
    const rule = classifyIntent(p.promptText);
    return {
      title: p.promptText.slice(0, 96),
      intent: rule.intent,
      contentType: contentTypeForIntent(rule.intent),
      targetPrompt: p.promptText,
      priority: i + 1,
      promptId: p.id,
      country: p.country,
    };
  });
  const topicPlan = {
    summary: `基于 Prompt 库生成 ${topics.length} 条选题，优先覆盖 sourcing / comparison / technical。`,
    topics,
  };

  const promptDb = {
    generatedAt: new Date().toISOString(),
    count: prompts.length,
    prompts: prompts.map((p) => ({
      id: p.id,
      promptText: p.promptText,
      persona: p.persona,
      stage: p.stage,
      country: p.country,
      tags: p.tags,
      intent: classifyIntent(p.promptText).intent,
    })),
  };

  const artifacts = {};
  try {
    artifacts.promptDb = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-research',
      sourceName: 'GEO Research Agent',
      outputKey: 'prompt-db',
      label: 'GEO Prompt 关键词数据库',
      fileName: 'geo-prompt-db.json',
      format: 'json',
      tags: ['geo-prompt-db', 'geo-prompts'],
      content: promptDb,
    });
    artifacts.intentMap = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-research',
      sourceName: 'GEO Research Agent',
      outputKey: 'intent-map',
      label: '用户搜索意图分类表',
      fileName: 'geo-intent-map.json',
      format: 'json',
      tags: ['geo-intent-map'],
      content: intentMap,
    });
    artifacts.topicPlan = await upsertProjectArtifact({
      projectId: pid,
      sourceId: 'geo-research',
      sourceName: 'GEO Research Agent',
      outputKey: 'topic-plan',
      label: 'GEO 内容选题规划表',
      fileName: 'geo-topic-plan.json',
      format: 'json',
      tags: ['geo-topic-plan'],
      content: topicPlan,
    });
  } catch (err) {
    return {
      ok: true,
      mode: 'local_only',
      intentMap,
      topicPlan,
      promptDb,
      artifactError: err instanceof Error ? err.message : String(err),
    };
  }

  return { ok: true, mode: 'artifact', intentMap, topicPlan, promptDb, artifacts };
}
