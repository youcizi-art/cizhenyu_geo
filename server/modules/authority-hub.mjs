/**
 * 模块 06：外部权威与品牌声誉建设（Follow-the-Citations 真实信源驱动 + 人工外发工单）
 * 1. 聚合本项目监测样本中的外部被引域名 + DataForSEO LLM Mentions Top Domains + 外链摘要；
 * 2. 将外部信源自动归类为 5 类（list_review / directory_assoc / forum_community / editorial_media / competitor_owned）；
 * 3. 可选调用 Firecrawl 搜索第三方品牌提及；
 * 4. 生成可执行外部曝光工单（需人工外发并回填上线 URL，禁止自动群发或买链）。
 */
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import { getProjectProfile } from '../core/db-queries.mjs';
import {
  listAuthorityWorkOrders,
  listCitationSources,
  replaceCitationSources,
  upsertAuthorityWorkOrder,
} from '../core/db-records.mjs';
import { dfsBacklinksSummary, dfsLlmMentionsTopDomains } from '../integrations/dfs-client.mjs';
import {
  classifyCitationDomain,
  firecrawlSearchQuiet,
  registrableDomain,
} from '../integrations/search-crawl.mjs';
import { buildMonitorInsights } from './monitor-metrics.mjs';

export async function scoutAuthoritySources(projectId, { includeWebSearch = true } = {}) {
  const profile = getProjectProfile(projectId);
  const ownReg = registrableDomain(profile.siteUrl);
  const insights = buildMonitorInsights(projectId);

  const merged = new Map();
  for (const s of [...listCitationSources(projectId), ...(insights.citationSources || [])]) {
    if (!s.domain || s.domain === ownReg) continue;
    const cur = merged.get(s.domain) || {
      domain: s.domain,
      sourceType: s.sourceType || classifyCitationDomain(s.domain, s.sampleUrls?.[0], ownReg, profile.competitors),
      sampleUrls: new Set(),
      citationCount: 0,
      listsOwn: false,
      competitors: new Set(),
      notes: s.notes || '',
    };
    cur.citationCount = Math.max(cur.citationCount, Number(s.citationCount || 0));
    if (s.listsOwn) cur.listsOwn = true;
    (s.sampleUrls || []).forEach((u) => cur.sampleUrls.add(u));
    (s.competitors || []).forEach((c) => cur.competitors.add(c));
    merged.set(s.domain, cur);
  }

  const errors = [];
  const seedProduct = profile.coreProducts?.[0] || profile.industry || '';

  // 1) 调用 DataForSEO LLM Mentions Top Domains 获取全网 AI 高频引用域
  if (seedProduct) {
    try {
      const topRes = await dfsLlmMentionsTopDomains({
        keyword: seedProduct,
        platform: 'google',
        mode: 'domains',
        country: profile.targetCountries?.[0] || 'US',
        limit: 25,
      });
      for (const row of topRes?.rows || []) {
        const dom = registrableDomain(row.key);
        if (!dom || dom === ownReg) continue;
        const cur = merged.get(dom) || {
          domain: dom,
          sourceType: classifyCitationDomain(dom, '', ownReg, profile.competitors),
          sampleUrls: new Set(),
          citationCount: 0,
          listsOwn: false,
          competitors: new Set(),
          notes: `DFS LLM Mentions 频次 ${row.mentions || 0}`,
        };
        cur.citationCount += Number(row.mentions || 1);
        merged.set(dom, cur);
      }
    } catch (err) {
      errors.push(`DFS 高频引用域：${String(err?.message || err)}`);
    }
  }

  // 2) 外链与引用域基本面（通用权威信号）
  let backlinks = null;
  if (ownReg) {
    try {
      backlinks = await dfsBacklinksSummary(ownReg);
    } catch (err) {
      errors.push(`DFS 外链摘要：${String(err?.message || err)}`);
    }
  }

  // 3) 第三方品牌提及扫描（Firecrawl）
  let thirdPartyMentions = [];
  if (includeWebSearch && profile.brandName) {
    const q = ownReg ? `"${profile.brandName}" -site:${ownReg}` : `"${profile.brandName}"`;
    const fc = await firecrawlSearchQuiet(q, 10);
    if (fc.ok) {
      thirdPartyMentions = fc.items.map((it) => ({
        url: String(it.url || ''),
        domain: registrableDomain(it.url || ''),
        title: String(it.title || ''),
        snippet: String(it.description || it.markdown || '').slice(0, 260),
      }));
    } else if (fc.error) {
      errors.push(`第三方提及搜索：${fc.error}`);
    }
  }

  const sourcesList = [...merged.values()]
    .map((x) => ({
      domain: x.domain,
      sourceType: x.sourceType,
      sampleUrls: [...x.sampleUrls].slice(0, 6),
      citationCount: x.citationCount,
      listsOwn: x.listsOwn,
      competitors: [...x.competitors],
      notes: x.notes,
    }))
    .sort((a, b) => b.citationCount - a.citationCount);

  const savedSources = replaceCitationSources(projectId, sourcesList);

  // 为高优空白信源（非竞品官网、引用频次高、未列我方）自动建议待审工单（去重）
  const existingDomains = new Set(listAuthorityWorkOrders(projectId).map((w) => w.targetDomain));
  const gapTargets = savedSources
    .filter((s) => !s.listsOwn && s.sourceType !== 'competitor_owned' && s.sourceType !== 'own_site')
    .slice(0, 5);
  for (const t of gapTargets) {
    if (existingDomains.has(t.domain)) continue;
    upsertAuthorityWorkOrder(projectId, {
      channel: t.sourceType,
      targetDomain: t.domain,
      targetUrl: t.sampleUrls?.[0] || `https://${t.domain}`,
      title: `争取入驻或投稿高频 AI 信源：${t.domain}`,
      actionBrief: `该域名在目标问题中被 AI 引用 ${t.citationCount} 次${t.competitors?.length ? `（已出现竞品：${t.competitors.join(', ')}）` : ''}。请人工核查页面后提交品牌真实资料或评测合作，完成后回填上线 URL。`,
      priority: t.competitors?.length ? 1 : 2,
      status: 'pending',
    });
  }

  const workOrders = listAuthorityWorkOrders(projectId);
  const authorityPlan = {
    generatedAt: new Date().toISOString(),
    brandName: profile.brandName,
    sourceCount: savedSources.length,
    backlinks,
    topSources: savedSources.slice(0, 20),
    workOrderCount: workOrders.length,
    errors,
  };
  const mentionsPack = {
    generatedAt: authorityPlan.generatedAt,
    brandName: profile.brandName,
    mentions: thirdPartyMentions,
    errors,
  };

  try {
    await Promise.all([
      upsertProjectArtifact({ projectId, sourceId: 'geo-authority', sourceName: 'GEO Authority', outputKey: 'authority-plan', label: '权威信源与外部曝光计划', fileName: 'authority_plan.json', format: 'json', tags: ['authority-plan'], content: authorityPlan }),
      upsertProjectArtifact({ projectId, sourceId: 'geo-authority', sourceName: 'GEO Authority', outputKey: 'third-party-mentions', label: '第三方品牌提及报告', fileName: 'third_party_mentions.json', format: 'json', tags: ['third-party-mentions'], content: mentionsPack }),
    ]);
    return { mode: 'artifact', sources: savedSources, workOrders, backlinks, thirdPartyMentions, errors };
  } catch (err) {
    return { mode: 'local_only', sources: savedSources, workOrders, backlinks, thirdPartyMentions, errors, artifactError: String(err?.message || err) };
  }
}
