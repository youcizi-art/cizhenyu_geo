/**
 * 整站 URL 建图与混合模板识别引擎
 * 采用「规则优先 + 内嵌 Agent CLI（dsh -> opencode）按需兜底」双层架构：
 * 1. 结构清晰的站点（CMS 资产 / 标准路径 / 明确导航词）零延迟直接判定，不调用 Agent；
 * 2. 扁平路径、自定义路径或用户勾选「启用 Agent 复核」时，才唤醒 dsh/opencode 做语义归类；
 * 3. 若 Agent 不可用，优雅降级为纯规则识别并明示。
 */
import { classifySiteTemplatesWithAgentCli } from '../integrations/agent-cli.mjs';
import { decodeBasicEntities, stripHtml } from './diagnosis-html-parser.mjs';

export const TEMPLATE_META = {
  home: { label: '首页', weight: 22 },
  product: { label: '产品/服务页', weight: 22 },
  category: { label: '分类/方案列表页', weight: 12 },
  article: { label: '文章/指南详情页', weight: 18 },
  blog_index: { label: '博客/资讯列表页', weight: 8 },
  about: { label: '关于/资质页', weight: 10 },
  faq_contact: { label: 'FAQ/联系页', weight: 8 },
};

const SKIP_PATH_RE =
  /(?:\.(?:jpg|jpeg|png|gif|webp|svg|pdf|zip|xml|json|css|js|ico|woff2?|mp4)$|\/(?:wp-admin|wp-login|login|signin|signup|register|cart|checkout|account|privacy|terms|cookie|legal|tag\/|author\/|search|feed|404))/i;

const LANG_PREFIX_RE = /^\/([a-z]{2}(?:-[A-Za-z]{2})?)(?:\/|$)/;

function normalizeCandidateUrl(raw, baseUrl, baseHost) {
  try {
    const u = new URL(raw, baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.hostname.replace(/^www\./i, '').toLowerCase() !== baseHost) return '';
    if (u.search && /(?:page=|sort=|filter=|utm_|ref=)/i.test(u.search)) return '';
    u.hash = '';
    if (SKIP_PATH_RE.test(u.pathname)) return '';
    const cleaned = u.origin + (u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '/');
    return cleaned;
  } catch {
    return '';
  }
}

function extractSitemapLocs(xmlText) {
  const locs = [];
  for (const m of String(xmlText || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    locs.push(decodeBasicEntities(m[1].trim()));
  }
  return locs;
}

function extractNavAndLinks(html, baseUrl, baseHost) {
  const map = new Map();
  for (const m of String(html || '').matchAll(/<a\b[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const norm = normalizeCandidateUrl(m[1].trim(), baseUrl, baseHost);
    if (!norm) continue;
    const anchor = decodeBasicEntities(stripHtml(m[2])).slice(0, 60);
    if (!map.has(norm) || (!map.get(norm).anchor && anchor)) {
      map.set(norm, { url: norm, anchor });
    }
  }
  return [...map.values()];
}

function stripLangPrefix(pathname) {
  return pathname.replace(LANG_PREFIX_RE, '/') || '/';
}

/**
 * 第一层：高置信度确定性规则分类（CMS 集合 > 强路径特征 + 导航词）
 */
export function classifyUrlByRule(url, anchor = '', cmsCollection = '', homePathname = '/') {
  let pathname = '/';
  try {
    pathname = new URL(url).pathname || '/';
  } catch {
    pathname = '/';
  }
  const cleanHome = homePathname.length > 1 ? homePathname.replace(/\/+$/, '') : '/';
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : '/';
  if (cleanPath === cleanHome || cleanPath === '/') {
    return { templateType: 'home', confidence: 'high', source: 'rule', reason: '站点首页入口' };
  }

  const col = String(cmsCollection || '').toLowerCase();
  if (col) {
    if (col.includes('product')) return { templateType: 'product', confidence: 'high', source: 'cms', reason: `CMS 集合 (${col})` };
    if (col.includes('article') || col.includes('blog') || col.includes('post') || col.includes('guide')) {
      return { templateType: 'article', confidence: 'high', source: 'cms', reason: `CMS 集合 (${col})` };
    }
    if (col.includes('faq')) return { templateType: 'faq_contact', confidence: 'high', source: 'cms', reason: `CMS 集合 (${col})` };
  }

  const p = stripLangPrefix(cleanPath).toLowerCase();
  const segments = p.split('/').filter(Boolean);
  const text = `${p} ${String(anchor || '').toLowerCase()}`;

  // 关于 / 联系 / FAQ
  if (/^\/(?:about|company|who-we-are|factory|team|our-story)(?:\/|$)/i.test(p) || /^(?:关于我们|公司简介|关于|about us|company)$/i.test(anchor.trim())) {
    return { templateType: 'about', confidence: 'high', source: 'rule', reason: '路径/导航明确指向企业关于页' };
  }
  if (/^\/(?:faq|faqs|contact|support|help-center)(?:\/|$)/i.test(p) || /^(?:常见问题|联系我们|faq|contact|contact us)$/i.test(anchor.trim())) {
    return { templateType: 'faq_contact', confidence: 'high', source: 'rule', reason: '路径/导航明确指向问答或联系页' };
  }

  // 产品/服务：区分列表页与详情页
  if (/^\/(?:products?|services?|solutions?|machines?|equipment|pricing)(?:\/|$)/i.test(p)) {
    if (segments.length >= 2) {
      return { templateType: 'product', confidence: 'high', source: 'rule', reason: '标准产品/服务详情路径' };
    }
    return { templateType: 'category', confidence: 'high', source: 'rule', reason: '标准产品/服务列表路径' };
  }
  if (/^\/(?:categor(?:y|ies)|collections?|catalog)(?:\/|$)/i.test(p)) {
    return { templateType: 'category', confidence: 'high', source: 'rule', reason: '标准分类目录路径' };
  }

  // 博客/文章/资讯/文档：区分列表页与详情页
  if (/^\/(?:blog|news|articles?|insights?|guides?|resources?|docs?|knowledge|cases?|case-stud(?:y|ies))(?:\/|$)/i.test(p)) {
    if (segments.length >= 2) {
      return { templateType: 'article', confidence: 'high', source: 'rule', reason: '标准文章/指南详情路径' };
    }
    return { templateType: 'blog_index', confidence: 'high', source: 'rule', reason: '标准博客/资讯列表路径' };
  }

  // 仅靠导航文案弱命中（低置信度）
  if (/(?:产品|方案|服务|product|solution|pricing)/i.test(text)) {
    return { templateType: 'product', confidence: 'low', source: 'rule', reason: '导航文案弱匹配产品/方案' };
  }
  if (/(?:博客|文章|资讯|指南|案例|blog|guide|case)/i.test(text)) {
    return { templateType: 'article', confidence: 'low', source: 'rule', reason: '导航文案弱匹配文章/案例' };
  }

  return { templateType: 'unknown', confidence: 'low', source: 'rule', reason: '扁平或自定义路径，规则无法确定模板' };
}

/**
 * 发现全站候选 URL，并按「规则优先 + 内嵌 Agent CLI 按需兜底」选出代表性模板页
 */
export async function discoverSiteTemplates({
  homepage,
  finalUrl,
  homeHtml,
  sitemapText = '',
  cmsPages = [],
  fetchQuiet,
  maxPages = 8,
  forceAgent = false,
  onProgress = () => {},
}) {
  const baseUrl = finalUrl || homepage;
  const parsedBase = new URL(baseUrl);
  const baseHost = parsedBase.hostname.replace(/^www\./i, '').toLowerCase();
  const homeLangMatch = parsedBase.pathname.match(LANG_PREFIX_RE);
  const homeLang = homeLangMatch ? homeLangMatch[1].toLowerCase() : '';

  const candidateMap = new Map();
  const addCandidate = (rawUrl, meta = {}) => {
    const norm = normalizeCandidateUrl(rawUrl, baseUrl, baseHost);
    if (!norm) return;
    // 若首页本身带有语种前缀（如 /zh-CN），过滤掉其他语种路径，避免跨语种混测
    if (homeLang) {
      const m = new URL(norm).pathname.match(LANG_PREFIX_RE);
      if (m && m[1].toLowerCase() !== homeLang) return;
    }
    const prev = candidateMap.get(norm);
    candidateMap.set(norm, {
      url: norm,
      anchor: prev?.anchor || meta.anchor || '',
      cmsCollection: prev?.cmsCollection || meta.cmsCollection || '',
      fromSitemap: Boolean(prev?.fromSitemap || meta.fromSitemap),
    });
  };

  addCandidate(baseUrl, { anchor: '首页' });

  // 1. 首页导航与站内链接
  for (const link of extractNavAndLinks(homeHtml, baseUrl, baseHost)) {
    addCandidate(link.url, { anchor: link.anchor });
  }

  // 2. Sitemap URL（支持 sitemapindex 递归展开最多 2 个子 sitemap）
  if (sitemapText) {
    const locs = extractSitemapLocs(sitemapText);
    const isIndex = /<sitemapindex\b/i.test(sitemapText);
    if (isIndex && fetchQuiet) {
      const subMaps = locs.filter((u) => /\.xml/i.test(u)).slice(0, 2);
      const subResults = await Promise.all(subMaps.map((u) => fetchQuiet(u, undefined, 7000)));
      for (const r of subResults) {
        if (r?.ok) {
          for (const subLoc of extractSitemapLocs(r.text).slice(0, 120)) {
            addCandidate(subLoc, { fromSitemap: true });
          }
        }
      }
    } else {
      for (const loc of locs.slice(0, 180)) {
        addCandidate(loc, { fromSitemap: true });
      }
    }
  }

  // 3. 合并已同步的 CMS 现网页面
  for (const p of cmsPages || []) {
    if (p?.url) addCandidate(p.url, { anchor: p.title || '', cmsCollection: p.collection || '' });
  }

  const allCandidates = [...candidateMap.values()];
  onProgress('discover', 36, `已发现 ${allCandidates.length} 个站内有效页面，正在按模板归类…`, `来源：首页导航 + Sitemap${cmsPages.length ? ' + CMS 资产' : ''}`, 'running');

  // 4. 第一层：规则引擎预分类
  const classified = allCandidates.map((c) => ({
    ...c,
    ...classifyUrlByRule(c.url, c.anchor, c.cmsCollection, parsedBase.pathname),
  }));

  const nonHome = classified.filter((c) => c.templateType !== 'home');
  const highConfTypes = new Set(nonHome.filter((c) => c.confidence === 'high').map((c) => c.templateType));
  const unknownCount = nonHome.filter((c) => c.templateType === 'unknown' || c.confidence === 'low').length;
  const unknownRatio = nonHome.length ? unknownCount / nonHome.length : 0;

  // 决定是否唤醒内嵌 Agent CLI
  const needAgent =
    nonHome.length > 0 && (forceAgent || highConfTypes.size < 2 || unknownRatio >= 0.4);

  let agentUsed = false;
  let agentEngine = 'none';
  let agentNote = '站点路径结构清晰，规则引擎已高置信度完成模板识别（无需调用 Agent）';
  let siteType = '';

  if (needAgent) {
    onProgress(
      'discover',
      42,
      forceAgent ? '已按高级选项启动内嵌 Agent 复核页面模板…' : `检测到 ${Math.round(unknownRatio * 100)}% 非标准/扁平路径，正在调用内嵌 Agent 精准识别…`,
      '优先 dsh，次选 opencode',
      'running'
    );

    const validUrlSet = new Set(allCandidates.map((c) => c.url));
    const samplePayload = {
      homepage: baseUrl,
      totalUrls: allCandidates.length,
      candidateUrls: classified.slice(0, 40).map((c) => ({
        url: c.url,
        anchor: c.anchor || '',
        ruleGuess: c.templateType,
      })),
    };

    const agentRes = await classifySiteTemplatesWithAgentCli(samplePayload, validUrlSet);
    agentEngine = agentRes.engine;
    agentNote = agentRes.reason;
    if (agentRes.ok) {
      agentUsed = true;
      siteType = agentRes.siteType || '';
      const overrideMap = new Map(agentRes.templates.map((t) => [t.url, t]));
      for (const item of classified) {
        const hit = overrideMap.get(item.url);
        if (hit && item.templateType !== 'home') {
          item.templateType = hit.templateType;
          item.confidence = 'high';
          item.source = agentRes.engine;
          item.reason = hit.reason;
        }
      }
      onProgress('discover', 48, `内嵌 ${agentRes.engine} Agent 模板识别完成`, agentRes.reason, 'done');
    } else {
      onProgress('discover', 48, '已自动降级为规则引擎识别模板', agentRes.reason, 'warn');
    }
  } else {
    onProgress('discover', 48, `规则引擎已识别 ${highConfTypes.size + 1} 类模板（免调用 Agent）`, agentNote, 'done');
  }

  // 5. 按模板优先级选取代表页（每类最多 1–2 页，总计不超过 maxPages）
  const quotas = [
    { type: 'home', limit: 1 },
    { type: 'product', limit: 2 },
    { type: 'article', limit: 2 },
    { type: 'category', limit: 1 },
    { type: 'about', limit: 1 },
    { type: 'faq_contact', limit: 1 },
    { type: 'blog_index', limit: 1 },
  ];

  const selected = [];
  const usedUrls = new Set();

  for (const q of quotas) {
    if (selected.length >= maxPages) break;
    const pool = classified
      .filter((c) => c.templateType === q.type && !usedUrls.has(c.url))
      .sort((a, b) => (a.confidence === 'high' ? 0 : 1) - (b.confidence === 'high' ? 0 : 1) || a.url.length - b.url.length);
    for (const pick of pool.slice(0, q.limit)) {
      if (selected.length >= maxPages) break;
      usedUrls.add(pick.url);
      selected.push({
        url: pick.url,
        templateType: pick.templateType,
        templateLabel: TEMPLATE_META[pick.templateType]?.label || '其他页面',
        source: pick.source,
        confidence: pick.confidence,
        reason: pick.reason,
      });
    }
  }

  // 若代表页仍不足 3 页且有未选候选页，补充最多 2 个核心页面避免漏检
  if (selected.length < Math.min(3, maxPages)) {
    for (const extra of classified) {
      if (selected.length >= Math.min(4, maxPages)) break;
      if (usedUrls.has(extra.url)) continue;
      usedUrls.add(extra.url);
      selected.push({
        url: extra.url,
        templateType: extra.templateType === 'unknown' ? 'category' : extra.templateType,
        templateLabel: extra.anchor ? `核心页 (${extra.anchor.slice(0, 12)})` : '站内核心页',
        source: extra.source,
        confidence: extra.confidence,
        reason: extra.reason,
      });
    }
  }

  return {
    totalDiscovered: allCandidates.length,
    selectedPages: selected,
    siteType: siteType || (selected.some((p) => p.templateType === 'product') ? '产品/服务型官网' : '品牌/内容型官网'),
    agentUsed,
    agentEngine,
    agentNote,
  };
}
