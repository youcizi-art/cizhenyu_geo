/**
 * 整站批量诊断聚合与归因引擎
 * 将多个模板代表页的真实九维诊断结果，聚合为：
 * 1. 整站加权总分与评级
 * 2. 分页模板体检矩阵（pageResults，每页可展开查看详情）
 * 3. 全站模板级共性缺陷（systemicIssues：影响 >=50% 页面的高 ROI 模板修复项）
 * 4. 整站三阶段整改路线（P0 全站模板 -> P1 高价值内容 -> P2 外部权威）
 */
import { TEMPLATE_META } from './site-template-discovery.mjs';

function gradeFromScore(score) {
  if (score >= 85) {
    return { code: 'A', label: '优秀', tone: 'ok', verdict: '整站已具备很强的 AI 搜索抓取与模板结构基础，建议持续扩充行业专题与外部权威背书。' };
  }
  if (score >= 70) {
    return { code: 'B', label: '良好', tone: 'info', verdict: '整站基础较好，优先修复下方「全站模板级共性缺陷」后，可一次性拉升全站 AI 引用率。' };
  }
  if (score >= 50) {
    return { code: 'C', label: '待提升', tone: 'warn', verdict: '整站存在多项跨页面共性短板，建议先从公共模板与结构化数据入手集中整改。' };
  }
  return { code: 'D', label: '亟需优化', tone: 'danger', verdict: '整站在抓取可达、模板结构化或首屏可读性上存在明显阻塞，极易被 AI 搜索忽视。' };
}

/**
 * 汇总多页诊断结果，生成整站报告结构（完全兼容单页报告视图，同时附加整站矩阵与共性归因）
 */
export function aggregateWholeSiteDiagnosis({ projectId, homepage, hostname, durationMs, createdAt, discovery, pageEntries }) {
  const homeEntry = pageEntries.find((e) => e.meta.templateType === 'home') || pageEntries[0];
  const baseAnalysis = homeEntry.analysis;
  const totalPages = pageEntries.length;

  // 1. 按模板权重计算整站加权评分
  let weightedSum = 0;
  let weightTotal = 0;
  for (const entry of pageEntries) {
    const w = TEMPLATE_META[entry.meta.templateType]?.weight || 10;
    weightedSum += entry.analysis.totalScore * w;
    weightTotal += w;
  }
  const totalScore = Math.round(weightedSum / Math.max(1, weightTotal));
  const grade = gradeFromScore(totalScore);

  // 2. 合并九大维度平均分（保留首页细项结构，同时把分数更新为整站均值）
  const categories = baseAnalysis.categories.map((cat) => {
    const avgScore = Math.round(
      pageEntries.reduce((s, e) => {
        const hit = e.analysis.categories.find((c) => c.key === cat.key);
        return s + (hit?.score ?? cat.score);
      }, 0) / Math.max(1, totalPages)
    );
    return { ...cat, score: avgScore };
  });

  // 2.1 合并整站站内双柱分（SEO 站内 / GEO 站内）
  const catAvgMap = Object.fromEntries(categories.map((c) => [c.key, c.score]));
  const pillarScores = {
    seoOnSite: Math.round(catAvgMap.basic * 0.35 + catAvgMap.crawl * 0.35 + catAvgMap.perf * 0.2 + catAvgMap.social * 0.1),
    geoOnSite: Math.round(catAvgMap.access * 0.28 + catAvgMap.core * 0.22 + catAvgMap.schema * 0.2 + catAvgMap.cite * 0.18 + catAvgMap.local * 0.12),
  };

  // 3. 识别「全站模板级共性缺陷」（同一检测项在 >= 50% 页面均未通过）
  const issueBuckets = new Map();
  for (const entry of pageEntries) {
    for (const cat of entry.analysis.categories) {
      for (const item of cat.items) {
        if (item.status === 'pass') continue;
        // 首页豁免 Article / Product Schema，避免计入全站共性误报
        if (entry.meta.templateType === 'home' && (item.key === 'schema_article' || item.key === 'schema_product')) {
          continue;
        }
        const bucketKey = `${cat.key}:${item.key}`;
        const cur = issueBuckets.get(bucketKey) || {
          key: bucketKey,
          category: cat.name,
          label: item.label,
          priority: item.status === 'fail' && item.priority === 'P0' ? 'P0' : item.status === 'fail' ? 'P1' : item.priority,
          action: item.tip,
          affectedPages: [],
          failCount: 0,
        };
        cur.affectedPages.push({ url: entry.meta.url, templateLabel: entry.meta.templateLabel, value: item.value, status: item.status });
        if (item.status === 'fail') cur.failCount += 1;
        issueBuckets.set(bucketKey, cur);
      }
    }
  }

  const priorityRank = { P0: 0, P1: 1, P2: 2 };
  const systemicIssues = [...issueBuckets.values()]
    .filter((b) => (totalPages >= 2 ? b.affectedPages.length >= Math.ceil(totalPages * 0.5) : true))
    .map((b) => ({
      key: b.key,
      category: b.category,
      label: b.label,
      priority: b.priority,
      affectedCount: b.affectedPages.length,
      totalPages,
      affectedPercent: Math.round((b.affectedPages.length / Math.max(1, totalPages)) * 100),
      affectedTemplates: [...new Set(b.affectedPages.map((p) => p.templateLabel))],
      action: b.action,
    }))
    .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || b.affectedCount - a.affectedCount)
    .slice(0, 10);

  // 4. 分页模板体检矩阵
  const pageResults = pageEntries.map((entry) => {
    const a = entry.analysis;
    const topRec = a.recommendations[0];
    return {
      url: entry.meta.url,
      templateType: entry.meta.templateType,
      templateLabel: entry.meta.templateLabel,
      source: entry.meta.source,
      reason: entry.meta.reason,
      statusCode: a.evidence.statusCode,
      ttfbMs: a.evidence.ttfbMs,
      effectiveWords: a.evidence.effectiveWords,
      totalScore: a.totalScore,
      gradeLabel: a.grade.label,
      gradeTone: a.grade.tone,
      schemaTypes: a.evidence.schemaTypes,
      topGap: topRec ? `${topRec.category} · ${topRec.title}` : '核心项表现良好',
      categories: a.categories,
    };
  });

  // 5. 整站汇总指标、漏斗与三阶段整改方案
  const avgTtfbMs = Math.round(pageResults.reduce((s, p) => s + (p.ttfbMs || 0), 0) / Math.max(1, totalPages));
  const uniqueTemplates = new Set(pageResults.map((p) => p.templateType)).size;
  const allDetectedSchemas = [...new Set(pageResults.flatMap((p) => p.schemaTypes))];

  const catMap = Object.fromEntries(categories.map((c) => [c.key, c.score]));
  const funnel = [
    { key: 'reach', label: '抓取可达', score: Math.round((catMap.access + catMap.crawl) / 2), desc: '全站爬虫放行与 HTML 首屏直出能力' },
    { key: 'entity', label: '实体理解', score: Math.round((catMap.schema + catMap.local) / 2), desc: '各模板页 Schema 与品牌实体清晰度' },
    { key: 'answer', label: '答案表达', score: Math.round((catMap.core + catMap.cite) / 2), desc: '内容结构化、表格参数与问答表达' },
    { key: 'trust', label: '体验与信任', score: Math.round((catMap.basic + catMap.perf + catMap.social) / 3), desc: '全站基础规范、响应速度与社交展示' },
    { key: 'ready', label: '整站引用就绪', score: totalScore, desc: '全站综合被 AI 搜索稳定引用的准备度' },
  ];

  const roadmap = [
    {
      phase: 'P0',
      title: '全站公共模板修复（改 1 次全站生效）',
      summary: systemicIssues.length
        ? `优先在全站公共布局/模板中统一补齐 ${systemicIssues.slice(0, 3).map((s) => s.label).join('、')}，预计一次性覆盖 ${systemicIssues[0].affectedPercent}% 以上页面。`
        : '全站基础模板规范良好，保持爬虫放行与 HTTPS/Sitemap 稳定。',
      target: '达成标准：全站共性阻塞项清零，AI 访问性与可抓取性稳定 90+',
    },
    {
      phase: 'P1',
      title: '高价值模板页内容与结构化改造',
      summary: `针对抽检中得分偏低的模板页（${[...pageResults].sort((a, b) => a.totalScore - b.totalScore).slice(0, 2).map((p) => `${p.templateLabel} ${p.totalScore}分`).join('、')}），补齐首屏直答、对比表与对应 Schema。`,
      target: '达成标准：全部核心模板页单页评分达到 80 分以上',
    },
    {
      phase: 'P2',
      title: '全站实体一致与外部权威加固',
      summary: '在关于页/联系页强化 NAP 信息与企业事实，并在核心文章页增加行业权威来源外链与站内专题互链。',
      target: '达成标准：整站综合评分稳定在 85+ 优秀区间',
    },
  ];

  const priorityAction = systemicIssues[0]
    ? `优先修复全站共性问题「${systemicIssues[0].label}」（影响 ${systemicIssues[0].affectedCount}/${totalPages} 页）：${systemicIssues[0].action}`
    : baseAnalysis.priorityAction;

  return {
    ...baseAnalysis,
    projectId,
    mode: 'site',
    targetUrl: homepage,
    hostname,
    createdAt,
    durationMs,
    totalScore,
    pillarScores,
    grade,
    priorityAction,
    categories,
    funnel,
    roadmap,
    schemaAudit: {
      detected: allDetectedSchemas,
      sameAs: baseAnalysis.schemaAudit?.sameAs || [],
      missing: baseAnalysis.schemaAudit?.missing.filter((m) => !allDetectedSchemas.some((d) => d.toLowerCase().includes(m.type.toLowerCase()))) || [],
    },
    siteSummary: {
      mode: 'site',
      totalDiscovered: discovery.totalDiscovered,
      auditedPageCount: totalPages,
      templateCount: uniqueTemplates,
      siteType: discovery.siteType,
      avgTtfbMs,
      agentUsed: discovery.agentUsed,
      agentEngine: discovery.agentEngine,
      agentNote: discovery.agentNote,
    },
    pageResults,
    systemicIssues,
  };
}
