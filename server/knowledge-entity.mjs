/**
 * geo-knowledge：从项目资料 + CRM KB 摘要生成实体/图谱/Schema/一致性工件。
 */
import { upsertProjectArtifact } from './bridge-client.mjs';
import { crmKbDocumentsList, resolveCrmSiteId } from './crm-kb-client.mjs';
import { getProjectProfile } from './db.mjs';

function uniq(list) {
  return [...new Set((list || []).map((x) => String(x || '').trim()).filter(Boolean))];
}

export async function buildKnowledgeEntityPack(projectId) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');
  const profile = getProjectProfile(pid);
  if (!profile.brandName && !profile.siteUrl) {
    throw new Error('请先在「连接与资料」填写品牌名与官网');
  }

  let kbDocs = [];
  let kbError = '';
  try {
    const siteId = resolveCrmSiteId(profile);
    if (siteId) {
      const listed = await Promise.race([
        crmKbDocumentsList(siteId, {}),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('CRM 知识库列表超时')), 5000),
        ),
      ]);
      kbDocs = Array.isArray(listed?.documents) ? listed.documents : [];
    }
  } catch (err) {
    kbError = err instanceof Error ? err.message : String(err);
  }

  const products = uniq(profile.coreProducts);
  const certs = uniq(profile.certifications);
  const markets = uniq(profile.targetCountries);
  const facts = uniq(profile.verifiedFacts);
  const aliases = uniq(profile.brandAliases);

  const brandEntity = {
    generatedAt: new Date().toISOString(),
    brandName: profile.brandName || '',
    aliases,
    siteUrl: profile.siteUrl || '',
    industry: profile.industry || '',
    products,
    capabilities: facts.filter((f) => /OEM|ODM|manufactur|factory|产能|定制/i.test(f)),
    certifications: certs,
    markets,
    customerTypes: ['Wholesalers', 'Retailers', 'Distributors'],
    verifiedFacts: facts,
    crmKbDocCount: kbDocs.length,
  };

  const nodes = [
    { id: 'org', type: 'Organization', label: brandEntity.brandName || 'Brand' },
    { id: 'industry', type: 'Industry', label: brandEntity.industry || 'Industry' },
    ...products.map((p, i) => ({ id: `product_${i}`, type: 'Product', label: p })),
    ...certs.map((c, i) => ({ id: `cert_${i}`, type: 'Certification', label: c })),
    ...markets.map((m, i) => ({ id: `market_${i}`, type: 'Market', label: m })),
  ];
  const edges = [
    { from: 'org', to: 'industry', rel: 'operates_in' },
    ...products.map((_, i) => ({ from: 'org', to: `product_${i}`, rel: 'offers' })),
    ...certs.map((_, i) => ({ from: 'org', to: `cert_${i}`, rel: 'holds' })),
    ...markets.map((_, i) => ({ from: 'org', to: `market_${i}`, rel: 'serves' })),
  ];
  const brandKg = { generatedAt: brandEntity.generatedAt, nodes, edges };

  const schemaPlan = {
    generatedAt: brandEntity.generatedAt,
    priorityPages: [
      { path: '/', schemas: ['Organization', 'WebSite'] },
      { path: '/about', schemas: ['Organization', 'AboutPage'] },
      ...products.slice(0, 5).map((p) => ({
        path: `/products/${encodeURIComponent(p.toLowerCase().replace(/\s+/g, '-'))}`,
        schemas: ['Product', 'BreadcrumbList'],
        productName: p,
      })),
      { path: '/faq', schemas: ['FAQPage'] },
    ],
    recommendations: [
      '首页 Organization 与官网 URL、品牌别名保持一致',
      '产品页 Product 填写型号、材料、MOQ 等可核验属性，禁止编造认证',
      '核心问答页使用 FAQPage；问题应对齐 Prompt 库',
      'Schema 只辅助机器理解，不能替代第三方权威与内容质量',
    ],
  };

  const issues = [];
  if (!brandEntity.brandName) issues.push({ severity: 'high', issue: '缺少统一品牌名' });
  if (!brandEntity.siteUrl) issues.push({ severity: 'high', issue: '缺少官网 URL' });
  if (!products.length) issues.push({ severity: 'high', issue: '未登记核心产品' });
  if (!facts.length) issues.push({ severity: 'medium', issue: '缺少可核验事实，成文易幻觉' });
  if (!certs.length) issues.push({ severity: 'low', issue: '未登记认证，对比文需避免提及严格认证词' });
  if (kbDocs.length === 0) {
    issues.push({
      severity: 'high',
      issue: kbError
        ? `CRM 知识库不可用：${kbError}`
        : 'CRM 知识库尚无文档，内容工厂缺少证据真源',
    });
  }
  const score = Math.max(
    0,
    100 -
      issues.reduce(
        (s, x) => s + (x.severity === 'high' ? 25 : x.severity === 'medium' ? 12 : 5),
        0,
      ),
  );
  const factCheck = {
    generatedAt: brandEntity.generatedAt,
    score,
    issues,
    kbDocCount: kbDocs.length,
    kbTitles: kbDocs.slice(0, 12).map((d) => d.title || d.id),
  };

  const pack = { brandEntity, brandKg, schemaPlan, factCheck };
  try {
    const writeAll = Promise.all([
      upsertProjectArtifact({
        projectId: pid,
        sourceId: 'geo-knowledge',
        sourceName: 'GEO Knowledge Agent',
        outputKey: 'brand-entity',
        label: '品牌实体资料库',
        fileName: 'brand-entity.json',
        format: 'json',
        tags: ['brand-entity'],
        content: brandEntity,
      }),
      upsertProjectArtifact({
        projectId: pid,
        sourceId: 'geo-knowledge',
        sourceName: 'GEO Knowledge Agent',
        outputKey: 'brand-kg',
        label: '企业知识图谱草案',
        fileName: 'brand-kg.json',
        format: 'json',
        tags: ['brand-kg'],
        content: brandKg,
      }),
      upsertProjectArtifact({
        projectId: pid,
        sourceId: 'geo-knowledge',
        sourceName: 'GEO Knowledge Agent',
        outputKey: 'schema-plan',
        label: '结构化数据优化方案',
        fileName: 'schema-plan.json',
        format: 'json',
        tags: ['schema-plan'],
        content: schemaPlan,
      }),
      upsertProjectArtifact({
        projectId: pid,
        sourceId: 'geo-knowledge',
        sourceName: 'GEO Knowledge Agent',
        outputKey: 'fact-check',
        label: '品牌事实一致性检查',
        fileName: 'fact-consistency.json',
        format: 'json',
        tags: ['fact-consistency'],
        content: factCheck,
      }),
    ]);
    const results = await Promise.race([
      writeAll,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('工件池写入超时')), 12000),
      ),
    ]);
    const [brandEntityArt, brandKgArt, schemaPlanArt, factCheckArt] = results;
    return {
      ok: true,
      mode: 'artifact',
      ...pack,
      artifacts: {
        brandEntity: brandEntityArt,
        brandKg: brandKgArt,
        schemaPlan: schemaPlanArt,
        factCheck: factCheckArt,
      },
    };
  } catch (err) {
    return {
      ok: true,
      mode: 'local_only',
      ...pack,
      artifactError: err instanceof Error ? err.message : String(err),
    };
  }
}
