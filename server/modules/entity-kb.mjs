/**
 * 模块 03：品牌知识与实体建设（结构化实体 + 原子事实卡 + 跨源一致性真实核查）
 * 对比四个真实信源：结构化原子事实 vs 官网首页/CMS 页面 vs CRM 知识库文档 vs 最近 AI 回答中的品牌描述。
 */
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import {
  getProjectProfile,
  listAtomicFacts,
  listBrandEntities,
} from '../core/db-queries.mjs';
import { listMonitorSamples, listOwnedPages } from '../core/db-records.mjs';
import { crmKbDocumentsList, resolveCrmSiteId } from '../integrations/cms-crm.mjs';

async function fetchHomepageTextQuiet(url) {
  if (!url) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const u = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const res = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CizhenyuGEO/2.0)' }, signal: controller.signal });
    if (!res.ok) return '';
    const html = await res.text();
    return html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 构建品牌实体包、知识图谱、分页面 Schema 方案，并执行真实跨源事实一致性核查
 */
export async function buildKnowledgeEntityPack(projectId) {
  const profile = getProjectProfile(projectId);
  if (!profile.brandName && !profile.siteUrl) {
    throw new Error('请先在「连接与资料」填写品牌名与官网 URL');
  }

  const entities = listBrandEntities(projectId);
  const facts = listAtomicFacts(projectId);
  const ownedPages = listOwnedPages(projectId);
  const recentSamples = listMonitorSamples(projectId, '', 80).filter((s) => s.status === 'ok' && s.mentioned);

  let kbDocs = [];
  let kbError = '';
  const crmSiteId = resolveCrmSiteId(profile);
  if (crmSiteId) {
    try {
      const listed = await crmKbDocumentsList(crmSiteId, {});
      kbDocs = listed.documents || [];
    } catch (err) {
      kbError = String(err?.message || err);
    }
  }
  const homepageText = await fetchHomepageTextQuiet(profile.siteUrl);
  const aiAnswerCorpus = recentSamples.map((s) => s.answerExcerpt).join('\n');
  const nowStr = new Date().toISOString();

  // 组装品牌实体档案
  const products = [
    ...new Set([
      ...(profile.coreProducts || []),
      ...entities.filter((e) => e.entityType === 'Product').map((e) => e.name),
    ]),
  ].filter(Boolean);
  const certs = [...new Set(profile.certifications || [])].filter(Boolean);

  const brandEntity = {
    generatedAt: nowStr,
    brandName: profile.brandName,
    aliases: profile.brandAliases || [],
    excludes: profile.brandExcludes || [],
    siteUrl: profile.siteUrl,
    industry: profile.industry,
    sameAs: profile.sameAs || [],
    products,
    certifications: certs,
    markets: profile.targetCountries || [],
    entities,
    atomicFacts: facts,
    forbiddenPhrases: profile.forbiddenPhrases || [],
    crmKbDocCount: kbDocs.length,
  };

  // 实体关系知识图谱
  const nodes = [
    { id: 'org', type: 'Organization', label: profile.brandName || 'Brand' },
    ...(profile.industry ? [{ id: 'industry', type: 'Industry', label: profile.industry }] : []),
    ...products.map((p, i) => ({ id: `prod_${i}`, type: 'Product', label: p })),
    ...certs.map((c, i) => ({ id: `cert_${i}`, type: 'Certification', label: c })),
    ...(profile.targetCountries || []).map((m, i) => ({ id: `mkt_${i}`, type: 'Market', label: m })),
    ...entities.filter((e) => !['Product', 'Organization'].includes(e.entityType)).map((e) => ({ id: e.id, type: e.entityType, label: e.name })),
  ];
  const edges = [
    ...(profile.industry ? [{ from: 'org', to: 'industry', rel: 'operates_in' }] : []),
    ...products.map((_, i) => ({ from: 'org', to: `prod_${i}`, rel: 'manufactures' })),
    ...certs.map((_, i) => ({ from: 'org', to: `cert_${i}`, rel: 'certified_by' })),
    ...(profile.targetCountries || []).map((_, i) => ({ from: 'org', to: `mkt_${i}`, rel: 'serves_market' })),
  ];
  const brandKg = { generatedAt: nowStr, nodes, edges };

  // 基于真实 CMS 现网页面生成 Schema 实施方案
  const schemaPlan = {
    generatedAt: nowStr,
    priorityPages: [
      { path: '/', schemas: ['Organization', 'WebSite'], note: '绑定官方域名、品牌别名与 sameAs 外部主页' },
      { path: '/about', schemas: ['Organization', 'AboutPage'], note: '写明工厂能力、成立年份、资质与真实联系地址' },
      ...ownedPages.slice(0, 8).map((pg) => ({
        path: pg.url,
        schemas: /product/i.test(pg.collection) ? ['Product', 'BreadcrumbList'] : ['Article', 'FAQPage'],
        hasShortAnswer: Boolean(pg.shortAnswer),
      })),
    ],
    recommendations: [
      'Organization Schema 中的 sameAs 需与 LinkedIn / 行业目录 / YouTube 等官方档案保持一致',
      'Product Schema 仅填写已登记在原子事实卡中的真实规格、材质与认证',
      'Schema 帮助机器理解实体关系，但不单独保证 AI 推荐，必须配合可核验正文与外部权威',
    ],
  };

  // 真实跨源一致性核查
  const issues = [];
  if (!profile.brandName) issues.push({ severity: 'high', source: 'profile', issue: '缺少统一品牌名称' });
  if (!profile.sameAs?.length) issues.push({ severity: 'medium', source: 'entity', issue: '未登记官方 external sameAs 档案链接（如 LinkedIn / 行业目录），实体消歧较弱' });
  if (kbDocs.length === 0) {
    issues.push({ severity: 'high', source: 'crm_kb', issue: kbError ? `CRM 知识库不可用：${kbError}` : 'CRM 知识库无文档，内容生产缺少长文档真源' });
  }
  if (facts.length === 0 && !(profile.verifiedFacts || []).length) {
    issues.push({ severity: 'high', source: 'atomic_facts', issue: '未建立原子事实卡，无法在成文与监测中校验品牌准确率' });
  }

  // 检查过期事实、官网缺失已登记认证、AI 回答中未覆盖核心事实
  for (const f of facts) {
    if (f.validUntil && f.validUntil < nowStr.slice(0, 10)) {
      issues.push({ severity: 'medium', source: 'atomic_facts', issue: `事实「${f.attribute}: ${f.value}」已超过有效期（${f.validUntil}），请复核更新` });
    }
    if (!f.sourceRef) {
      issues.push({ severity: 'low', source: 'atomic_facts', issue: `事实「${f.attribute}」缺少出处链接或 CRM 文档引用` });
    }
  }
  if (homepageText) {
    for (const cert of certs) {
      if (!homepageText.toLowerCase().includes(cert.toLowerCase())) {
        issues.push({ severity: 'medium', source: 'website_vs_facts', issue: `已登记资质「${cert}」在官网首页可见文本中未出现，建议在首页或 About 页明确展示` });
      }
    }
  }
  const missingShortAnswerPages = ownedPages.filter((p) => !p.shortAnswer).length;
  if (ownedPages.length > 0 && missingShortAnswerPages > 0) {
    issues.push({ severity: 'medium', source: 'cms_pages', issue: `已同步的 ${ownedPages.length} 个 CMS 页面中，有 ${missingShortAnswerPages} 个缺少 _geo.short_answer 结论摘要` });
  }
  if (aiAnswerCorpus && certs.length > 0) {
    const unmentionedCerts = certs.filter((c) => !aiAnswerCorpus.toLowerCase().includes(c.toLowerCase()));
    if (unmentionedCerts.length === certs.length) {
      issues.push({ severity: 'medium', source: 'ai_answers_vs_facts', issue: `最近 AI 提及我方的回答中均未体现核心认证（${certs.join(', ')}），需强化资质证据页与外部背书` });
    }
  }

  const penalty = issues.reduce((s, i) => s + (i.severity === 'high' ? 20 : i.severity === 'medium' ? 10 : 4), 0);
  const factCheck = {
    generatedAt: nowStr,
    score: Math.max(0, 100 - penalty),
    issues,
    sourcesChecked: {
      atomicFactCount: facts.length,
      crmKbDocCount: kbDocs.length,
      cmsOwnedPageCount: ownedPages.length,
      homepageFetched: Boolean(homepageText),
      aiMentionedSamples: recentSamples.length,
    },
  };

  try {
    await Promise.all([
      upsertProjectArtifact({ projectId, sourceId: 'geo-knowledge', sourceName: 'GEO Knowledge', outputKey: 'brand-entity', label: '品牌实体资料库', fileName: 'brand-entity.json', format: 'json', tags: ['brand-entity'], content: brandEntity }),
      upsertProjectArtifact({ projectId, sourceId: 'geo-knowledge', sourceName: 'GEO Knowledge', outputKey: 'brand-kg', label: '企业知识图谱', fileName: 'brand-kg.json', format: 'json', tags: ['brand-kg'], content: brandKg }),
      upsertProjectArtifact({ projectId, sourceId: 'geo-knowledge', sourceName: 'GEO Knowledge', outputKey: 'schema-plan', label: '结构化数据方案', fileName: 'schema-plan.json', format: 'json', tags: ['schema-plan'], content: schemaPlan }),
      upsertProjectArtifact({ projectId, sourceId: 'geo-knowledge', sourceName: 'GEO Knowledge', outputKey: 'fact-consistency', label: '品牌事实一致性检查报告', fileName: 'fact-consistency.json', format: 'json', tags: ['fact-consistency'], content: factCheck }),
    ]);
    return { mode: 'artifact', brandEntity, brandKg, schemaPlan, factCheck };
  } catch (err) {
    return { mode: 'local_only', brandEntity, brandKg, schemaPlan, factCheck, artifactError: String(err?.message || err) };
  }
}
