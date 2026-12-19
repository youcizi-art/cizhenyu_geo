/**
 * 日常运营诊断 — 6 大真实数据源 MCP 探测适配器
 * 全部通过 Deploy 能力桥（127.0.0.1:13991）直接调用工具箱内已接入工具：
 * 1. GSC (gsc)              2. Bing Webmaster (bing-webmaster)
 * 3. Google Analytics (ga-mcp) + CRM  4. Google Ads (google-ads)
 * 5. GEO 可见度（本地监测 + 可选 DataForSEO）  6. 现网可用性（Crawl4AI 优先，Firecrawl 兜底）
 * 任何未授权/离线工具均诚实标记为 unconfigured / error，绝不伪造数据。
 */
import { callMcpTool } from '../core/bridge-client.mjs';
import { getProjectProfile, listTrackingPrompts } from '../core/db-queries.mjs';
import { listOwnedPages } from '../core/db-records.mjs';
import { fetchCrmStatsAndGaSafe, resolveCrmSiteId } from '../integrations/cms-crm.mjs';
import { dfsLlmMentionsTopDomains, unwrapMcpResult } from '../integrations/dfs-client.mjs';
import { crawlPageLocalFirst, registrableDomain, resolveGscProperty } from '../integrations/search-crawl.mjs';
import { buildMonitorInsights, buildMonitorTrend } from './monitor-metrics.mjs';

const AI_REFERRAL_RE = /(?:chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|anthropic\.com|gemini\.google\.com|copilot\.microsoft\.com|you\.com|phind\.com)/i;

function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

function dateWindow(days) {
  const now = new Date();
  const endCurr = new Date(now.getTime() - 2 * 86400000);
  const startCurr = new Date(endCurr.getTime() - (days - 1) * 86400000);
  const endPrev = new Date(startCurr.getTime() - 86400000);
  const startPrev = new Date(endPrev.getTime() - (days - 1) * 86400000);
  return {
    days,
    currStart: fmtDate(startCurr),
    currEnd: fmtDate(endCurr),
    prevStart: fmtDate(startPrev),
    prevEnd: fmtDate(endPrev),
  };
}

function pctDelta(curr, prev) {
  if (!prev) return curr > 0 ? 100 : 0;
  return Number((((curr - prev) / prev) * 100).toFixed(1));
}

function classifyAuthError(err) {
  const msg = String(err?.message || err || '');
  if (/unauth|401|403|token|credential|api.?key|未授权|未配置|not configured|missing|login/i.test(msg)) {
    return { status: 'unconfigured', message: msg };
  }
  return { status: 'error', message: msg };
}

function normalizeGscRows(raw) {
  const rows = raw?.rows || raw?.data?.rows || raw?.result?.rows || (Array.isArray(raw) ? raw : []);
  return rows.map((r) => ({
    key: Array.isArray(r.keys) ? String(r.keys[0] || '') : String(r.query || r.page || ''),
    clicks: Number(r.clicks || 0),
    impressions: Number(r.impressions || 0),
    ctr: Number(r.ctr || 0),
    position: Number(r.position || 0),
  }));
}

export async function probeGscDaily(profile, days = 7) {
  const win = dateWindow(days);
  const domain = registrableDomain(profile.siteUrl);
  let prop = resolveGscProperty(profile);
  if (!prop) {
    return { id: 'gsc', name: 'Google Search Console', status: 'unconfigured', summary: '尚未填写站点域名或 GSC 属性', data: null };
  }
  try {
    // 优先向 gsc_sites 核对真实授权的属性格式（区分 sc-domain:xxx 与 https://xxx/）
    try {
      const sitesRaw = unwrapMcpResult(await callMcpTool('gsc', 'gsc_sites', {}, 15000));
      const siteList = Array.isArray(sitesRaw?.sites || sitesRaw?.siteEntry || sitesRaw) ? (sitesRaw.sites || sitesRaw.siteEntry || sitesRaw) : [];
      const matched = siteList.find((s) => registrableDomain(s?.siteUrl || s?.site_url || s) === domain);
      if (matched) prop = String(matched?.siteUrl || matched?.site_url || matched);
    } catch {
      // 查列表失败时保留推导属性
    }
    const [currPagesRaw, prevPagesRaw, currQueriesRaw, sitemapsRaw, qpRaw, breakdownRaw] = await Promise.all([
      callMcpTool('gsc', 'gsc_query', { site_url: prop, start_date: win.currStart, end_date: win.currEnd, dimensions: ['page'], row_limit: 50 }, 30000).then(unwrapMcpResult),
      callMcpTool('gsc', 'gsc_query', { site_url: prop, start_date: win.prevStart, end_date: win.prevEnd, dimensions: ['page'], row_limit: 50 }, 30000).then(unwrapMcpResult),
      callMcpTool('gsc', 'gsc_query', { site_url: prop, start_date: win.currStart, end_date: win.currEnd, dimensions: ['query'], row_limit: 60 }, 30000).then(unwrapMcpResult),
      callMcpTool('gsc', 'gsc_sitemaps', { site_url: prop }, 20000).then(unwrapMcpResult).catch(() => null),
      callMcpTool('gsc', 'gsc_query', { site_url: prop, start_date: win.currStart, end_date: win.currEnd, dimensions: ['query', 'page'], row_limit: 120 }, 30000).then(unwrapMcpResult).catch(() => null),
      callMcpTool('gsc', 'gsc_breakdown', { site_url: prop, days }, 20000).then(unwrapMcpResult).catch(() => null),
    ]);

    const currPages = normalizeGscRows(currPagesRaw);
    const prevPages = normalizeGscRows(prevPagesRaw);
    const currQueries = normalizeGscRows(currQueriesRaw);

    const sumClicks = currPages.reduce((s, r) => s + r.clicks, 0);
    const prevClicks = prevPages.reduce((s, r) => s + r.clicks, 0);
    const sumImpr = currPages.reduce((s, r) => s + r.impressions, 0);
    const prevImpr = prevPages.reduce((s, r) => s + r.impressions, 0);
    const avgCtr = sumImpr > 0 ? Number(((sumClicks / sumImpr) * 100).toFixed(2)) : 0;
    const avgPos = currQueries.length ? Number((currQueries.reduce((s, r) => s + r.position, 0) / currQueries.length).toFixed(1)) : 0;

    const prevMap = new Map(prevPages.map((p) => [p.key, p]));
    const decliningPages = currPages
      .map((p) => {
        const prev = prevMap.get(p.key);
        const delta = prev ? pctDelta(p.clicks, prev.clicks) : 0;
        return { url: p.key, clicks: p.clicks, prevClicks: prev?.clicks || 0, deltaPct: delta, impressions: p.impressions };
      })
      .filter((p) => p.prevClicks >= 10 && p.deltaPct <= -30)
      .sort((a, b) => a.deltaPct - b.deltaPct)
      .slice(0, 6);

    const lowCtrPages = currPages
      .filter((p) => p.impressions >= 300 && p.ctr < 0.015)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 6)
      .map((p) => ({ url: p.key, impressions: p.impressions, clicks: p.clicks, ctrPct: Number((p.ctr * 100).toFixed(2)) }));

    const strikingQueries = currQueries
      .filter((q) => q.position >= 4 && q.position <= 15 && q.impressions >= 50)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 8)
      .map((q) => ({ query: q.key, position: Number(q.position.toFixed(1)), impressions: q.impressions, clicks: q.clicks }));

    const sitemaps = Array.isArray(sitemapsRaw?.sitemap || sitemapsRaw?.sitemaps || sitemapsRaw)
      ? (sitemapsRaw.sitemap || sitemapsRaw.sitemaps || sitemapsRaw)
      : [];
    const sitemapErrors = sitemaps.reduce((s, sm) => s + Number(sm?.errors || 0), 0);

    // 关键词蚕食检测（同一高曝光词被 ≥2 个 URL 分流）
    const qpRows = qpRaw?.rows || qpRaw?.data?.rows || qpRaw?.result?.rows || (Array.isArray(qpRaw) ? qpRaw : []);
    const byQuery = new Map();
    for (const r of qpRows) {
      if (!Array.isArray(r.keys) || r.keys.length < 2) continue;
      const q = String(r.keys[0] || '');
      const u = String(r.keys[1] || '');
      if (!q || !u) continue;
      const list = byQuery.get(q) || [];
      list.push({ url: u, clicks: Number(r.clicks || 0), impressions: Number(r.impressions || 0), position: Number(r.position || 0) });
      byQuery.set(q, list);
    }
    const cannibalization = [...byQuery.entries()]
      .filter(([, arr]) => arr.length >= 2 && arr.reduce((s, x) => s + x.impressions, 0) >= 30)
      .map(([query, pages]) => ({ query, pageCount: pages.length, totalImpressions: pages.reduce((s, x) => s + x.impressions, 0), pages: pages.sort((a, b) => b.impressions - a.impressions).slice(0, 3) }))
      .sort((a, b) => b.totalImpressions - a.totalImpressions)
      .slice(0, 5);

    // 移动 / 桌面排名断层检测
    const devRows = breakdownRaw?.device || breakdownRaw?.devices || breakdownRaw?.by_device || [];
    const desktopRow = Array.isArray(devRows) ? devRows.find((d) => /desktop/i.test(String(d?.key || d?.keys?.[0] || d?.device || ''))) : null;
    const mobileRow = Array.isArray(devRows) ? devRows.find((d) => /mobile/i.test(String(d?.key || d?.keys?.[0] || d?.device || ''))) : null;
    const mobileRankGap = desktopRow && mobileRow
      ? Number((Number(mobileRow.position || 0) - Number(desktopRow.position || 0)).toFixed(1))
      : 0;

    return {
      id: 'gsc',
      name: 'Google Search Console',
      status: 'ok',
      summary: `近 ${days} 天点击 ${sumClicks}（${pctDelta(sumClicks, prevClicks) >= 0 ? '+' : ''}${pctDelta(sumClicks, prevClicks)}%），曝光 ${sumImpr}，CTR ${avgCtr}%${cannibalization.length ? ` · 蚕食词 ${cannibalization.length}` : ''}`,
      data: {
        property: prop,
        clicks: sumClicks,
        prevClicks,
        clicksDeltaPct: pctDelta(sumClicks, prevClicks),
        impressions: sumImpr,
        impressionsDeltaPct: pctDelta(sumImpr, prevImpr),
        avgCtrPct: avgCtr,
        avgPosition: avgPos,
        sitemapCount: sitemaps.length,
        sitemapErrors,
        decliningPages,
        lowCtrPages,
        strikingQueries,
        cannibalization,
        mobileRankGap,
        topPages: currPages.slice(0, 10),
      },
    };
  } catch (err) {
    const c = classifyAuthError(err);
    return { id: 'gsc', name: 'Google Search Console', status: c.status, summary: c.message, data: null };
  }
}

export async function probeBingDaily(profile) {
  const domain = registrableDomain(profile.siteUrl);
  if (!domain) {
    return { id: 'bing', name: 'Bing Webmaster Tools', status: 'unconfigured', summary: '尚未填写官网 URL', data: null };
  }
  try {
    const sitesRaw = unwrapMcpResult(await callMcpTool('bing-webmaster', 'bing_sites', {}, 20000));
    const list = Array.isArray(sitesRaw?.d || sitesRaw?.sites || sitesRaw) ? (sitesRaw.d || sitesRaw.sites || sitesRaw) : [];
    const matched = list.find((s) => registrableDomain(s?.Url || s?.url || s) === domain);
    const siteUrl = String(matched?.Url || matched?.url || (typeof matched === 'string' ? matched : '') || profile.siteUrl);

    const [crawlRaw, trafficRaw, queryRaw] = await Promise.all([
      callMcpTool('bing-webmaster', 'bing_crawl_stats', { site_url: siteUrl }, 20000).then(unwrapMcpResult).catch(() => null),
      callMcpTool('bing-webmaster', 'bing_rank_traffic', { site_url: siteUrl }, 20000).then(unwrapMcpResult).catch(() => null),
      callMcpTool('bing-webmaster', 'bing_query_stats', { site_url: siteUrl }, 20000).then(unwrapMcpResult).catch(() => null),
    ]);

    const crawlArr = Array.isArray(crawlRaw?.d || crawlRaw) ? (crawlRaw.d || crawlRaw) : [];
    const latestCrawl = crawlArr[crawlArr.length - 1] || {};
    const trafficArr = Array.isArray(trafficRaw?.d || trafficRaw) ? (trafficRaw.d || trafficRaw) : [];
    const recentTraffic = trafficArr.slice(-7);
    const clicks = recentTraffic.reduce((s, r) => s + Number(r?.Clicks || r?.clicks || 0), 0);
    const impressions = recentTraffic.reduce((s, r) => s + Number(r?.Impressions || r?.impressions || 0), 0);
    const indexedPages = Number(latestCrawl?.InIndex || latestCrawl?.inIndex || 0);
    const crawlErrors = Number(latestCrawl?.CrawlErrors || latestCrawl?.crawlErrors || 0) + Number(latestCrawl?.Code5xx || 0);
    const queryArr = Array.isArray(queryRaw?.d || queryRaw) ? (queryRaw.d || queryRaw).slice(0, 10) : [];

    return {
      id: 'bing',
      name: 'Bing Webmaster Tools',
      status: 'ok',
      summary: `索引 ${indexedPages} 页 · 近 7 日点击 ${clicks} · 抓取报错 ${crawlErrors} 条（影响 ChatGPT/Copilot 检索）`,
      data: { siteUrl, indexedPages, clicks, impressions, crawlErrors, topQueries: queryArr },
    };
  } catch (err) {
    const c = classifyAuthError(err);
    return { id: 'bing', name: 'Bing Webmaster Tools', status: c.status, summary: c.message, data: null };
  }
}

export async function probeGa4Daily(profile, days = 7) {
  const domain = registrableDomain(profile.siteUrl);
  const crmSiteId = resolveCrmSiteId(profile);
  let crmInfo = null;
  if (crmSiteId) {
    try {
      crmInfo = await fetchCrmStatsAndGaSafe(crmSiteId);
    } catch {
      crmInfo = null;
    }
  }

  try {
    const summariesRaw = unwrapMcpResult(await callMcpTool('ga-mcp', 'get_account_summaries', {}, 25000));
    const accounts = Array.isArray(summariesRaw?.account_summaries || summariesRaw) ? (summariesRaw.account_summaries || summariesRaw) : [];
    const allProps = accounts.flatMap((a) => (Array.isArray(a?.property_summaries) ? a.property_summaries : []));
    const matchedProp =
      allProps.find((p) => domain && String(p?.display_name || '').toLowerCase().includes(domain.split('.')[0])) || allProps[0];
    const propertyId = String(matchedProp?.property || '').replace(/^properties\//, '');
    if (!propertyId) {
      return { id: 'ga4', name: 'Google Analytics (GA4)', status: 'unconfigured', summary: '未在 GA4 账号中找到可用属性', data: { crmInfo } };
    }

    const range = [{ start_date: `${days}daysAgo`, end_date: 'yesterday' }];
    const [sourceRep, landingRep] = await Promise.all([
      callMcpTool('ga-mcp', 'run_report', {
        property_id: propertyId,
        date_ranges: range,
        dimensions: ['sessionSource'],
        metrics: ['sessions', 'conversions', 'engagementRate'],
        limit: 50,
      }, 30000).then(unwrapMcpResult),
      callMcpTool('ga-mcp', 'run_report', {
        property_id: propertyId,
        date_ranges: range,
        dimensions: ['landingPagePlusQueryString'],
        metrics: ['sessions', 'conversions', 'bounceRate'],
        limit: 30,
      }, 30000).then(unwrapMcpResult),
    ]);

    const parseRows = (rep) => (Array.isArray(rep?.rows) ? rep.rows : []).map((r) => ({
      dim: String(r?.dimension_values?.[0]?.value || r?.dimensionValues?.[0]?.value || ''),
      m0: Number(r?.metric_values?.[0]?.value || r?.metricValues?.[0]?.value || 0),
      m1: Number(r?.metric_values?.[1]?.value || r?.metricValues?.[1]?.value || 0),
      m2: Number(r?.metric_values?.[2]?.value || r?.metricValues?.[2]?.value || 0),
    }));

    const sources = parseRows(sourceRep);
    const landings = parseRows(landingRep);
    const totalSessions = sources.reduce((s, r) => s + r.m0, 0);
    const totalConversions = sources.reduce((s, r) => s + r.m1, 0);
    const aiRows = sources.filter((r) => AI_REFERRAL_RE.test(r.dim));
    const aiSessions = aiRows.reduce((s, r) => s + r.m0, 0);
    const zeroConvHighTraffic = landings
      .filter((l) => l.m0 >= 30 && l.m1 === 0)
      .sort((a, b) => b.m0 - a.m0)
      .slice(0, 6)
      .map((l) => ({ path: l.dim, sessions: l.m0, bounceRatePct: Number((l.m2 * 100).toFixed(1)) }));

    return {
      id: 'ga4',
      name: 'Google Analytics (GA4)',
      status: 'ok',
      summary: `近 ${days} 天会话 ${totalSessions} · AI 引流 ${aiSessions} 次 · 转化 ${totalConversions} 次`,
      data: {
        propertyId,
        propertyName: matchedProp?.display_name || propertyId,
        totalSessions,
        totalConversions,
        aiSessions,
        aiSources: aiRows.map((r) => ({ source: r.dim, sessions: r.m0, conversions: r.m1 })),
        zeroConvHighTraffic,
        crmInfo,
      },
    };
  } catch (err) {
    const c = classifyAuthError(err);
    return { id: 'ga4', name: 'Google Analytics (GA4)', status: c.status, summary: c.message, data: crmInfo ? { crmInfo } : null };
  }
}

export async function probeGoogleAdsDaily(days = 7) {
  try {
    const custRaw = unwrapMcpResult(await callMcpTool('google-ads', 'customers_list_accessible_customers', {}, 25000));
    const ids = Array.isArray(custRaw?.result || custRaw?.resource_names || custRaw?.customers || custRaw)
      ? (custRaw.result || custRaw.resource_names || custRaw.customers || custRaw).map((x) => String(x).replace(/^customers\//, ''))
      : [];
    if (!ids.length) {
      return { id: 'ads', name: 'Google Ads MCP', status: 'unconfigured', summary: '未检测到可访问的 Google Ads 账户', data: null };
    }
    const during = days >= 28 ? 'LAST_30_DAYS' : 'LAST_7_DAYS';
    // 并行展开可访问账号：若为 MCC 经理账号，自动发现其下非经理子客户账号并携带 login_customer_id
    const queryTargets = [];
    const managerAccounts = [];
    await Promise.all(
      ids.slice(0, 4).map(async (cid) => {
        let isManager = false;
        try {
          const subRaw = unwrapMcpResult(
            await callMcpTool(
              'google-ads',
              'search_search',
              {
                customer_id: cid,
                resource: 'customer_client',
                fields: ['customer_client.id', 'customer_client.descriptive_name', 'customer_client.manager', 'customer_client.status'],
                limit: 20,
              },
              20000
            )
          );
          const subRows = Array.isArray(subRaw?.result || subRaw?.results || subRaw) ? (subRaw.result || subRaw.results || subRaw) : [];
          for (const r of subRows) {
            const subId = String(r?.['customer_client.id'] || r?.customer_client?.id || r?.customerClient?.id || '').trim();
            const subMgr = Boolean(r?.['customer_client.manager'] ?? r?.customer_client?.manager ?? r?.customerClient?.manager);
            const subName = String(r?.['customer_client.descriptive_name'] || r?.customer_client?.descriptive_name || '').trim();
            if (subId === cid && subMgr) {
              isManager = true;
              managerAccounts.push(subName ? `${subName} (${cid})` : cid);
            } else if (subId && !subMgr) {
              queryTargets.unshift({ customerId: subId, loginCustomerId: cid });
            }
          }
        } catch {
          // 非经理账号或无直接权限时忽略
        }
        if (!isManager) {
          queryTargets.push({ customerId: cid, loginCustomerId: undefined });
        }
      })
    );

    let customerId = ids[0];
    let rep = null;
    let lastErr = '';
    for (const target of queryTargets.slice(0, 6)) {
      try {
        rep = unwrapMcpResult(
          await callMcpTool(
            'google-ads',
            'search_search',
            {
              customer_id: target.customerId,
              ...(target.loginCustomerId ? { login_customer_id: target.loginCustomerId } : {}),
              resource: 'search_term_view',
              fields: ['search_term_view.search_term', 'metrics.clicks', 'metrics.impressions', 'metrics.conversions', 'metrics.cost_micros'],
              conditions: [`segments.date DURING ${during}`, 'metrics.clicks > 0'],
              limit: 30,
            },
            30000
          )
        );
        customerId = target.customerId;
        break;
      } catch (e) {
        const errMsg = String(e?.message || e);
        if (/manager account/i.test(errMsg)) {
          if (!managerAccounts.some((m) => m.includes(target.customerId))) {
            managerAccounts.push(target.customerId);
          }
        } else {
          lastErr = errMsg;
        }
      }
    }
    if (!rep) {
      if (managerAccounts.length > 0) {
        return {
          id: 'ads',
          name: 'Google Ads MCP',
          status: 'ok',
          summary: `已连接 MCC 经理账号 ${managerAccounts.join('、')}，名下暂无投放子账号（新建或关联子账号后自动拉取转化词）`,
          data: { customerId: ids[0], managerOnly: true, totalTerms: 0, convertingTerms: [] },
        };
      }
      return { id: 'ads', name: 'Google Ads MCP', status: 'error', summary: lastErr || '无法查询 Google Ads 搜索词报表', data: null };
    }
    const rows = Array.isArray(rep?.result || rep?.results || rep?.rows || rep) ? (rep.result || rep.results || rep.rows || rep) : [];
    const terms = rows.map((r) => ({
      term: String(r?.search_term_view?.search_term || r?.searchTermView?.searchTerm || ''),
      clicks: Number(r?.metrics?.clicks || 0),
      conversions: Number(r?.metrics?.conversions || 0),
      costUsd: Number((Number(r?.metrics?.cost_micros || r?.metrics?.costMicros || 0) / 1_000_000).toFixed(2)),
    })).filter((t) => t.term);
    const convertingTerms = terms.filter((t) => t.conversions > 0).sort((a, b) => b.conversions - a.conversions).slice(0, 8);

    return {
      id: 'ads',
      name: 'Google Ads MCP',
      status: 'ok',
      summary: `账户 ${customerId} 拉取 ${terms.length} 个投放词，其中 ${convertingTerms.length} 个有真实转化可反哺 GEO/SEO`,
      data: { customerId, totalTerms: terms.length, convertingTerms },
    };
  } catch (err) {
    const c = classifyAuthError(err);
    return { id: 'ads', name: 'Google Ads MCP', status: c.status, summary: c.message, data: null };
  }
}

export async function probeGeoVisibilityDaily(projectId, includePaidDfs = false) {
  const profile = getProjectProfile(projectId);
  const insights = buildMonitorInsights(projectId);
  const trend = buildMonitorTrend(projectId);
  const domain = registrableDomain(profile.siteUrl);

  let dfsTopDomains = null;
  let dfsError = '';
  if (includePaidDfs && domain) {
    try {
      const prompts = listTrackingPrompts(projectId).filter((p) => p.enabled).slice(0, 2);
      const kw = prompts[0]?.promptText || profile.coreProducts?.[0] || profile.brandName || domain;
      dfsTopDomains = await dfsLlmMentionsTopDomains({ keyword: kw, country: profile.targetCountries?.[0] || 'US' });
    } catch (err) {
      dfsError = String(err?.message || err);
    }
  }

  const m = insights.metrics;
  const hasSamples = m.validSamples > 0;
  return {
    id: 'geo',
    name: includePaidDfs ? 'GEO 可见度 + DataForSEO' : 'GEO 可见度（本地监测库）',
    status: dfsError ? 'error' : hasSamples || dfsTopDomains ? 'ok' : 'unconfigured',
    summary: hasSamples
      ? `提及率 ${m.mentionRate.rate ?? 0}% · 官网引用率 ${m.citationRate.rate ?? 0}% · 有效样本 ${m.validSamples} 条${includePaidDfs ? (dfsError ? `（DataForSEO 异常：${dfsError}）` : ' · 已含 DataForSEO AI 抽检') : '（免费档未调用 DataForSEO）'}`
      : '尚未执行 AI 搜索监测采样，可前往「07 · AI 效果监测」发起首轮采样',
    data: {
      mentionRate: m.mentionRate.rate,
      citationRate: m.citationRate.rate,
      recommendedRate: m.recommendedRate.rate,
      validSamples: m.validSamples,
      wow: trend.wow,
      opportunitiesCount: insights.opportunities.length,
      dfsTopDomains,
      dfsError,
    },
  };
}

export async function probeLivePagesCrawlDaily(projectId, profile, gscData) {
  const owned = listOwnedPages(projectId);
  const candidates = new Set();
  if (profile.siteUrl) candidates.add(profile.siteUrl);
  for (const p of gscData?.topPages || []) {
    if (p.key && /^https?:\/\//i.test(p.key)) candidates.add(p.key);
  }
  for (const p of owned) {
    if (p.url && /^https?:\/\//i.test(p.url)) candidates.add(p.url);
  }
  const targetUrls = [...candidates].slice(0, 3);
  if (!targetUrls.length) {
    return { id: 'crawl', name: '现网渲染巡检（Crawl4AI 优先）', status: 'unconfigured', summary: '尚未配置官网网址', data: null };
  }

  const checks = await Promise.all(
    targetUrls.map(async (url) => {
      const r = await crawlPageLocalFirst(url, 16000);
      const words = r.ok ? r.markdown.split(/\s+/).filter(Boolean).length : 0;
      return { url, ok: r.ok, engine: r.engine, words, error: r.error };
    })
  );
  const failed = checks.filter((c) => !c.ok || c.words < 40);
  const usedEngine = checks.find((c) => c.ok)?.engine || 'none';
  if (usedEngine === 'none') {
    return {
      id: 'crawl',
      name: '现网渲染巡检（Crawl4AI 优先）',
      status: 'unconfigured',
      summary: `本地 Crawl4AI 未启动且 Firecrawl 兜底不可用（${checks[0]?.error || '请先在工具箱启动 Crawl4AI'}）`,
      data: null,
    };
  }
  return {
    id: 'crawl',
    name: '现网渲染巡检（Crawl4AI 优先）',
    status: 'ok',
    summary: `抽检 ${checks.length} 个核心页（引擎：${usedEngine === 'crawl4ai' ? '本地 Crawl4AI' : 'Firecrawl 兜底'}），正常 ${checks.length - failed.length} 页`,
    data: { checks, failedCount: failed.length, engine: usedEngine },
  };
}

/**
 * 直读 CMS 实体质量（检查重复标题、Meta Description / short_answer BLUF 缺失率）
 */
export async function probeCmsQualityDaily(profile) {
  const siteKey = String(profile?.siteKey || '').trim();
  if (!siteKey) {
    return { id: 'cms', name: 'CMS 全量内容质量', status: 'unconfigured', summary: '未绑定磁帧鱼 CMS siteKey', data: null };
  }
  try {
    const allItems = [];
    for (const logical of ['product', 'article']) {
      try {
        const res = unwrapMcpResult(await callMcpTool('cmsmcp', 'cms_entities_list', { siteKey, logical, pageSize: 50 }, 10000));
        const items = Array.isArray(res?.items) ? res.items : Array.isArray(res?.docs) ? res.docs : Array.isArray(res) ? res : [];
        for (const it of items) allItems.push({ logical, ...it });
      } catch {
        // 单个集合不存在忽略
      }
    }
    if (!allItems.length) {
      return { id: 'cms', name: 'CMS 全量内容质量', status: 'unconfigured', summary: `CMS 站点 ${siteKey} 暂无产品/文章实体`, data: null };
    }
    const titleCounts = new Map();
    let missingDesc = 0;
    let missingShortAnswer = 0;
    for (const it of allItems) {
      const data = it.data || it;
      const title = String(data.title || data.seo_title || data.name || '').trim().toLowerCase();
      if (title) titleCounts.set(title, (titleCounts.get(title) || 0) + 1);
      if (!String(data.seo_description || data.summary || data.excerpt || '').trim()) missingDesc += 1;
      if (!String(data.short_answer || it._geo?.short_answer || '').trim()) missingShortAnswer += 1;
    }
    const duplicateTitles = [...titleCounts.values()].filter((c) => c > 1).length;
    return {
      id: 'cms',
      name: 'CMS 全量内容质量',
      status: 'ok',
      summary: `扫描 ${allItems.length} 篇实体 · 缺摘要 ${missingDesc} · 缺直答(short_answer) ${missingShortAnswer} · 重复标题 ${duplicateTitles}`,
      data: { total: allItems.length, missingDesc, missingShortAnswer, duplicateTitles },
    };
  } catch (err) {
    const c = classifyAuthError(err);
    return { id: 'cms', name: 'CMS 全量内容质量', status: c.status, summary: c.message, data: null };
  }
}
