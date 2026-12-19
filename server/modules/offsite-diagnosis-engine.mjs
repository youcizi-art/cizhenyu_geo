/**
 * 方向 2（SEO 站外权威与外链诊断）+ 方向 3 站外部分（GEO 站外技术就绪诊断）
 * 严格遵循 FACT / DERIVED / UNKNOWN 分层原则：
 * - 未授权的工具或未开启的付费项诚实标记 status='unknown'，绝不编造虚假数据或拉低总分。
 */
import { callMcpTool } from '../core/bridge-client.mjs';
import { upsertAuthorityWorkOrder } from '../core/db-records.mjs';
import {
  dfsAccountStatus,
  dfsBacklinksSummary,
  dfsDomainRankOverview,
  dfsLlmMentionsTopDomains,
  unwrapMcpResult,
} from '../integrations/dfs-client.mjs';
import { crawlPageLocalFirst, firecrawlSearchQuiet, registrableDomain } from '../integrations/search-crawl.mjs';

function pct(num, den) {
  if (!den) return 0;
  return Math.round((num / den) * 100);
}

/**
 * 使用免费 Crawl4AI search_web（Bing/DDG）检索公开网页；不可用时降级 Firecrawl search
 */
async function searchWebFreeFirst(query, limit = 8) {
  try {
    const raw = unwrapMcpResult(await callMcpTool('crawl4ai', 'search_web', { query, engine: 'bing', limit }, 18000));
    const items = Array.isArray(raw?.results) ? raw.results : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.items) ? raw.items : [];
    if (items.length > 0 || raw?.ok !== false) {
      return { ok: true, engine: 'crawl4ai', items: items.map((x) => ({ url: String(x?.url || ''), title: String(x?.title || ''), snippet: String(x?.snippet || x?.description || '').slice(0, 200) })).filter((x) => x.url) };
    }
  } catch {
    // 降级尝试 Firecrawl
  }
  const fc = await firecrawlSearchQuiet(query, limit);
  if (fc.ok) {
    return {
      ok: true,
      engine: 'firecrawl',
      items: fc.items.map((x) => ({ url: String(x?.url || ''), title: String(x?.title || ''), snippet: String(x?.description || x?.markdown || '').slice(0, 200) })).filter((x) => x.url),
    };
  }
  return { ok: false, engine: 'none', items: [], error: fc.error || 'Crawl4AI 与 Firecrawl 搜索均不可用' };
}

/**
 * 方向 2：SEO 站外诊断（DataForSEO 外链/自然词/竞品对标 + 免费外部提及基线）
 */
async function runSeoOffsiteDiagnosis({ domain, profile, includePaidDfs }) {
  const brand = String(profile?.brandName || '').trim();
  const country = profile?.targetCountries?.[0] || 'US';
  const result = {
    status: 'unknown',
    score: null,
    summary: '尚未接入站外反链数据',
    backlinks: null,
    rankOverview: null,
    competitorBench: [],
    webMentions: null,
    issues: [],
    errors: [],
  };

  // 1) 免费外部网页提及扫描（"domain" -site:domain）
  if (domain) {
    const q = brand ? `"${brand}" -site:${domain}` : `"${domain}" -site:${domain}`;
    const sr = await searchWebFreeFirst(q, 8);
    if (sr.ok) {
      const uniqueDomains = [...new Set(sr.items.map((it) => registrableDomain(it.url)).filter((d) => d && d !== domain))];
      result.webMentions = {
        engine: sr.engine,
        query: q,
        hitCount: sr.items.length,
        uniqueDomainsCount: uniqueDomains.length,
        domains: uniqueDomains.slice(0, 10),
        samples: sr.items.slice(0, 5),
      };
    } else {
      result.errors.push(`免费提及检索：${sr.error}`);
    }
  }

  // 2) 付费增强：DataForSEO 外链摘要 + 自然词盘面 + Top 2 竞品差距对标
  if (includePaidDfs && domain) {
    try {
      await dfsAccountStatus();
      const [bl, ro] = await Promise.all([
        dfsBacklinksSummary(domain).catch((e) => { result.errors.push(`DFS 外链摘要：${e.message}`); return null; }),
        dfsDomainRankOverview(domain, country).catch((e) => { result.errors.push(`DFS 域名排名：${e.message}`); return null; }),
      ]);

      if (bl) {
        const refMain = Number(bl.referring_main_domains || bl.referring_domains || 0);
        const totalBl = Number(bl.backlinks || 0);
        const brokenBl = Number(bl.broken_backlinks || 0);
        const attrs = bl.referring_links_attributes || {};
        const nofollowCount = Number(attrs.nofollow || 0);
        const dofollowRatio = totalBl > 0 ? Math.max(0, 100 - pct(nofollowCount, totalBl)) : null;
        const blPerDomain = refMain > 0 ? Number((totalBl / refMain).toFixed(1)) : 0;
        result.backlinks = {
          rank: Number(bl.rank || 0),
          backlinks: totalBl,
          referringDomains: Number(bl.referring_domains || 0),
          referringMainDomains: refMain,
          brokenBacklinks: brokenBl,
          brokenPages: Number(bl.broken_pages || 0),
          dofollowRatio,
          blPerDomain,
        };
        if (refMain < 15) result.issues.push({ level: 'warn', title: `引用主域偏少（${refMain} 个）`, action: '站外权重薄弱，建议优先拓展行业目录、协会页与高相关媒体外链。' });
        if (brokenBl > 0) result.issues.push({ level: 'fail', title: `存在 ${brokenBl} 条死链反链（broken_backlinks）`, action: '外部网站指向了我方已 404 的旧地址，配置 301 重定向即可直接回收流失权重。' });
        if (blPerDomain > 50) result.issues.push({ level: 'warn', title: `单域平均反链偏高（${blPerDomain} 条/域）`, action: '疑似存在页脚/侧边栏群发链接特征，建议排查并控制外链多样性。' });
      }

      if (ro && Array.isArray(ro.rows) && ro.rows[0]) {
        const org = ro.rows[0].organic || {};
        result.rankOverview = {
          organicCount: Number(org.count || 0),
          etv: Math.round(Number(org.etv || 0)),
          top10: Number(org.pos_1 || 0) + Number(org.pos_2_3 || 0) + Number(org.pos_4_10 || 0),
          isNew: Number(org.is_new || 0),
          isLost: Number(org.is_lost || 0),
        };
        if (result.rankOverview.isLost > result.rankOverview.isNew && result.rankOverview.isLost >= 10) {
          result.issues.push({ level: 'warn', title: `自然词净流失（丢 ${result.rankOverview.isLost} / 新 ${result.rankOverview.isNew}）`, action: '近期排名流失大于新增，建议结合日常 GSC 诊断排查下跌核心页。' });
        }
      }

      const compDomains = (profile?.competitors || []).map((c) => registrableDomain(c)).filter((d) => d && d !== domain).slice(0, 2);
      if (compDomains.length) {
        const benches = await Promise.all(compDomains.map(async (cd) => {
          try {
            const cbl = await dfsBacklinksSummary(cd);
            return { domain: cd, rank: Number(cbl?.rank || 0), referringMainDomains: Number(cbl?.referring_main_domains || cbl?.referring_domains || 0), backlinks: Number(cbl?.backlinks || 0) };
          } catch {
            return null;
          }
        }));
        result.competitorBench = benches.filter(Boolean);
      }
    } catch (err) {
      result.errors.push(`DataForSEO 站外诊断未生效：${String(err?.message || err)}`);
    }
  }

  // 诚实评分：仅基于已获取的真实 FACT 数据打分
  if (result.backlinks) {
    const refMain = result.backlinks.referringMainDomains;
    let s = 30;
    s += refMain >= 100 ? 40 : refMain >= 40 ? 30 : refMain >= 15 ? 20 : refMain > 0 ? 10 : 0;
    if (result.backlinks.brokenBacklinks === 0) s += 15;
    if (result.backlinks.blPerDomain <= 30) s += 15;
    result.score = Math.min(100, s);
    result.status = 'ok';
    result.summary = `引用主域 ${refMain} · 反链 ${result.backlinks.backlinks} · 死链反链 ${result.backlinks.brokenBacklinks}`;
  } else if (result.webMentions) {
    const uCount = result.webMentions.uniqueDomainsCount;
    result.score = Math.min(85, 25 + uCount * 10);
    result.status = 'partial';
    result.summary = `免费档外部提及 ${result.webMentions.hitCount} 条（跨 ${uCount} 个域名，未含反链数）`;
  } else {
    result.status = 'unknown';
    result.summary = includePaidDfs ? '未能获取到 DataForSEO 或免费搜索数据' : '免费档未调用 DataForSEO 外链接口（可勾选开启）';
  }

  return result;
}

/**
 * 方向 3（站外技术部分）：Bing 索引核验 + sameAs 实体双向闭环 + 第三方载体足迹 + 可选共引域缺口
 */
async function runGeoOffsiteTechDiagnosis({ domain, profile, pageUrls, sameAsLinks, includePaidDfs }) {
  const brand = String(profile?.brandName || '').trim();
  const country = profile?.targetCountries?.[0] || 'US';
  const result = {
    status: 'unknown',
    score: null,
    summary: '待探测站外 GEO 技术信号',
    bingIndex: null,
    sameAsAudit: [],
    thirdPartyCarriers: [],
    citationGap: null,
    issues: [],
    errors: [],
  };

  // 1) Bing 索引池核验（ChatGPT Search / Copilot 核心底座）
  if (domain) {
    try {
      const sitesRaw = unwrapMcpResult(await callMcpTool('bing-webmaster', 'bing_sites', {}, 15000));
      const list = Array.isArray(sitesRaw?.d || sitesRaw?.sites || sitesRaw) ? (sitesRaw.d || sitesRaw.sites || sitesRaw) : [];
      const matched = list.find((s) => registrableDomain(s?.Url || s?.url || s) === domain);
      const siteUrl = String(matched?.Url || matched?.url || (typeof matched === 'string' ? matched : '') || '');
      if (siteUrl) {
        const [crawlRaw, sitemapsRaw] = await Promise.all([
          callMcpTool('bing-webmaster', 'bing_crawl_stats', { site_url: siteUrl }, 15000).then(unwrapMcpResult).catch(() => null),
          callMcpTool('bing-webmaster', 'bing_sitemaps', { site_url: siteUrl }, 15000).then(unwrapMcpResult).catch(() => null),
        ]);
        const crawlArr = Array.isArray(crawlRaw?.d || crawlRaw) ? (crawlRaw.d || crawlRaw) : [];
        const latestCrawl = crawlArr[crawlArr.length - 1] || {};
        const feeds = Array.isArray(sitemapsRaw?.d || sitemapsRaw) ? (sitemapsRaw.d || sitemapsRaw) : [];

        // 对核心代表页逐一调 bing_url_info 核验收录状态（最多 6 页）
        const targets = [...new Set(pageUrls || [])].slice(0, 6);
        const urlChecks = await Promise.all(targets.map(async (u) => {
          try {
            const info = unwrapMcpResult(await callMcpTool('bing-webmaster', 'bing_url_info', { site_url: siteUrl, url: u }, 12000));
            const d = info?.d || info || {};
            const httpCode = Number(d.HttpStatus || d.httpStatus || 0);
            const indexed = Boolean(d.LastCrawledDate || d.lastCrawledDate || (httpCode >= 200 && httpCode < 300));
            return { url: u, indexed, httpStatus: httpCode, lastCrawled: String(d.LastCrawledDate || d.lastCrawledDate || '') };
          } catch {
            return { url: u, indexed: false, httpStatus: 0, lastCrawled: '' };
          }
        }));
        const unindexedUrls = urlChecks.filter((c) => !c.indexed).map((c) => c.url);
        result.bingIndex = {
          siteUrl,
          indexedPages: Number(latestCrawl?.InIndex || latestCrawl?.inIndex || 0),
          crawlErrors: Number(latestCrawl?.CrawlErrors || latestCrawl?.crawlErrors || 0) + Number(latestCrawl?.Code5xx || 0),
          sitemapCount: feeds.length,
          checkedUrls: urlChecks,
          unindexedUrls,
        };
        if (unindexedUrls.length > 0) {
          result.issues.push({ level: 'warn', title: `${unindexedUrls.length}/${urlChecks.length} 个核心页尚未在 Bing 收录`, action: 'ChatGPT Search 与 Copilot 依赖 Bing 索引，可点击下方按钮一键通过 IndexNow 推送。' });
        }
        if (feeds.length === 0) {
          result.issues.push({ level: 'warn', title: 'Bing Webmaster 尚未提交 Sitemap', action: '请在 Bing Webmaster 提交 sitemap.xml 加速核心页面发现。' });
        }
      }
    } catch (err) {
      result.errors.push(`Bing 索引核验未连接：${String(err?.message || err)}`);
    }
  }

  // 2) sameAs 品牌实体双向闭环核验
  const mergedSameAs = [...new Set([...(sameAsLinks || []), ...(profile?.sameAs || [])])].filter((u) => /^https?:\/\//i.test(u)).slice(0, 5);
  if (mergedSameAs.length > 0) {
    result.sameAsAudit = await Promise.all(mergedSameAs.map(async (url) => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 7000);
        const res = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CizhenyuGEOAudit/2.0)' }, signal: ctrl.signal }).finally(() => clearTimeout(t));
        const body = res.ok ? (await res.text()).slice(0, 30000) : '';
        let reciprocal = domain ? body.toLowerCase().includes(domain) : false;
        // 遇防爬/JS 页时仅用轻量 Crawl4AI 做一次补充确认
        if (!reciprocal && res.status === 200 && body.length < 3000) {
          const fc = await crawlPageLocalFirst(url, 8000);
          if (fc.ok && domain && fc.markdown.toLowerCase().includes(domain)) reciprocal = true;
        }
        return { url, domain: registrableDomain(url), status: res.status, reachable: res.ok, reciprocal };
      } catch {
        return { url, domain: registrableDomain(url), status: 0, reachable: false, reciprocal: false };
      }
    }));
    const deadSameAs = result.sameAsAudit.filter((x) => !x.reachable && x.status !== 999 && x.status !== 403);
    if (deadSameAs.length) {
      result.issues.push({ level: 'fail', title: `${deadSameAs.length} 个 sameAs 外部官方链接失效`, action: `请修复或替换无法访问的官方阵地链接：${deadSameAs.map((x) => x.domain).join('、')}` });
    }
  } else {
    result.issues.push({ level: 'warn', title: '尚未配置 Organization.sameAs 外部实体链接', action: '在官网 Schema 与项目档案中补齐 LinkedIn、YouTube、行业目录页，帮助 AI 做实体消歧。' });
  }

  // 3) 第三方 4 类结构化载体可检索足迹（免费 Crawl4AI search_web）
  if (brand) {
    const carriers = [
      { key: 'review', label: '评测/目录站 (G2/Trustpilot/Crunchbase)', q: `"${brand}" (site:g2.com OR site:trustpilot.com OR site:crunchbase.com OR site:thomasnet.com)` },
      { key: 'forum', label: '问答社区 (Reddit/Quora/知乎)', q: `"${brand}" (site:reddit.com OR site:quora.com OR site:zhihu.com)` },
      { key: 'video', label: '视频平台 (YouTube/Bilibili)', q: `"${brand}" (site:youtube.com OR site:bilibili.com)` },
      { key: 'media', label: '第三方评测/媒体提及', q: `"${brand}" (review OR comparison OR alternative OR 评测) ${domain ? `-site:${domain}` : ''}` },
    ];
    result.thirdPartyCarriers = await Promise.all(carriers.map(async (c) => {
      const sr = await searchWebFreeFirst(c.q, 4);
      return { key: c.key, label: c.label, ok: sr.ok, count: sr.items.length, topUrl: sr.items[0]?.url || '', engine: sr.engine };
    }));
    const zeroCarriers = result.thirdPartyCarriers.filter((c) => c.ok && c.count === 0);
    if (zeroCarriers.length >= 2) {
      result.issues.push({ level: 'warn', title: `站外 ${zeroCarriers.length}/4 类 AI 偏爱信源足迹为空`, action: `建议优先补齐：${zeroCarriers.map((c) => c.label.split(' ')[0]).join('、')}。` });
    }
  }

  // 4) 可选付费：DataForSEO 行业 AI 高频引用域共引覆盖率
  if (includePaidDfs && (profile?.coreProducts?.[0] || brand)) {
    try {
      const kw = profile?.coreProducts?.[0] || profile?.industry || brand;
      const topRes = await dfsLlmMentionsTopDomains({ keyword: kw, platform: 'google', mode: 'domains', country, limit: 15 });
      const rows = Array.isArray(topRes?.rows) ? topRes.rows : [];
      const topDomains = rows.map((r) => ({ domain: registrableDomain(r.key), mentions: Number(r.mentions || 0) })).filter((x) => x.domain && x.domain !== domain);
      const knownSet = new Set((result.sameAsAudit || []).map((s) => s.domain));
      const covered = topDomains.filter((d) => knownSet.has(d.domain));
      const missing = topDomains.filter((d) => !knownSet.has(d.domain));
      result.citationGap = { keyword: kw, totalTopDomains: topDomains.length, coveredCount: covered.length, coveragePct: pct(covered.length, topDomains.length), missingDomains: missing.slice(0, 12) };
      if (missing.length > 0) {
        result.issues.push({ level: 'warn', title: `AI 高频引用域缺口（已覆盖 ${covered.length}/${topDomains.length}）`, action: '可一键将缺失的高权威共引域名导入「06 · 外部权威」拓展工单。' });
      }
    } catch (err) {
      result.errors.push(`DFS 高频引用域未生效（需升级 v1.2.0 工具副本）：${String(err?.message || err)}`);
    }
  }

  // 综合站外 GEO 技术就绪分（仅对已探测到的子维度加权）
  const parts = [];
  if (result.bingIndex) {
    const totalChecked = Math.max(1, result.bingIndex.checkedUrls.length);
    const idxScore = Math.round(((totalChecked - result.bingIndex.unindexedUrls.length) / totalChecked) * 100);
    parts.push({ w: 40, v: idxScore });
  }
  if (mergedSameAs.length > 0 && result.sameAsAudit.length > 0) {
    const reach = result.sameAsAudit.filter((x) => x.reachable).length;
    const recip = result.sameAsAudit.filter((x) => x.reciprocal).length;
    parts.push({ w: 30, v: Math.min(100, Math.round((reach / mergedSameAs.length) * 60 + (recip / mergedSameAs.length) * 40)) });
  } else {
    parts.push({ w: 20, v: 20 });
  }
  const okCarriers = result.thirdPartyCarriers.filter((c) => c.ok);
  if (okCarriers.length > 0) {
    const hitCarriers = okCarriers.filter((c) => c.count > 0).length;
    parts.push({ w: 30, v: Math.round((hitCarriers / okCarriers.length) * 100) });
  }

  if (parts.length > 0) {
    const wSum = parts.reduce((s, p) => s + p.w, 0);
    result.score = Math.round(parts.reduce((s, p) => s + p.v * p.w, 0) / Math.max(1, wSum));
    result.status = result.bingIndex || okCarriers.length >= 2 ? 'ok' : 'partial';
    result.summary = [
      result.bingIndex ? `Bing 核心页已收录 ${result.bingIndex.checkedUrls.length - result.bingIndex.unindexedUrls.length}/${result.bingIndex.checkedUrls.length}` : 'Bing 未授权',
      `sameAs ${mergedSameAs.length} 个`,
      okCarriers.length ? `载体覆盖 ${okCarriers.filter((c) => c.count > 0).length}/${okCarriers.length}` : '载体未测',
    ].join(' · ');
  }

  return result;
}

/**
 * 统一执行方向 2（SEO 站外诊断）与方向 3 站外部分（GEO 站外技术诊断）
 */
export async function runOffsiteDiagnosis({ homepage, profile = {}, pageUrls = [], sameAsLinks = [], includePaidDfs = false }) {
  const domain = registrableDomain(homepage || profile.siteUrl);
  const [seoOffsite, geoOffsiteTech] = await Promise.all([
    runSeoOffsiteDiagnosis({ domain, profile, includePaidDfs }),
    runGeoOffsiteTechDiagnosis({ domain, profile, pageUrls, sameAsLinks, includePaidDfs }),
  ]);
  return { domain, checkedAt: new Date().toISOString(), includePaidDfs, seoOffsite, geoOffsiteTech };
}

/**
 * 通过 Bing Webmaster IndexNow 批量推送未收录核心页（强制人工确认 confirm=true）
 */
export async function submitBingIndexNowBatch({ siteUrl, urls, confirm }) {
  if (confirm !== true) throw new Error('推送 Bing IndexNow 必须经过人工确认（confirm: true）');
  const cleanSite = String(siteUrl || '').trim();
  const cleanUrls = Array.isArray(urls)
    ? urls.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u)).slice(0, 100)
    : [];
  if (!cleanSite || !cleanUrls.length) throw new Error('缺少 siteUrl 或待推送 URL 列表');
  const res = await callMcpTool('bing-webmaster', 'bing_submit_url_batch', { site_url: cleanSite, urls: cleanUrls }, 25000);
  return { submittedCount: cleanUrls.length, result: res };
}

/**
 * 将诊断发现的缺失 AI 高频引用域一键导入「外部权威」工单
 */
export function importMissingCitationDomains(projectId, domains = []) {
  const list = (Array.isArray(domains) ? domains : []).slice(0, 12).filter((d) => String(d?.domain || d || '').trim());
  for (const d of list) {
    const domain = String(d?.domain || d).trim();
    upsertAuthorityWorkOrder(projectId, {
      domain,
      title: `拓展 AI 高频引用信源：${domain}`,
      sourceType: 'editorial_media',
      status: 'todo',
      notes: `来自诊断共引缺口（频次 ${d?.mentions || 1}）`,
    });
  }
  return { added: list.length };
}

