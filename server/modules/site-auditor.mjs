/**
 * 模块 04：网站技术与多页 AI 可读性审计引擎
 * 核心升级：
 * 1. 严格区分「检索/引用爬虫」（拦截直接影响 AI 答案引用）与「训练控制爬虫」（仅影响模型训练）；
 * 2. 扫描首页 + 已同步的核心 CMS 页面（产品页/文章页/About），而非只看首页；
 * 3. 支持检测客户端 JS 渲染依赖（对比原始 HTML 与 Firecrawl 渲染正文词数）及 WAF 拦截状态。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import { getProjectProfile } from '../core/db-queries.mjs';
import { listOwnedPages, saveTechAudit, upsertOwnedPages } from '../core/db-records.mjs';
import { resolveSitesRoot } from '../core/paths.mjs';
import { crawlPageLocalFirst } from '../integrations/search-crawl.mjs';

export const RETRIEVAL_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Claude-SearchBot', 'Googlebot', 'Bingbot'];
export const TRAINING_BOTS = ['GPTBot', 'Google-Extended', 'ClaudeBot'];

async function fetchTextQuiet(url, ua = 'Mozilla/5.0 (compatible; CizhenyuGEOAuditor/2.0)', timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': ua }, signal: controller.signal });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (err) {
    return { ok: false, status: 0, text: '', error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeOrigin(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('请先填写企业独立站 URL');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withProto);
  return { origin: u.origin, homepage: u.href };
}

/**
 * 精准解析 robots.txt：分开输出检索爬虫矩阵与训练爬虫矩阵
 */
export function evaluateRobotsMatrix(robotsText) {
  const allBots = [...RETRIEVAL_BOTS, ...TRAINING_BOTS];
  const blocked = new Set();

  if (robotsText && robotsText.trim()) {
    const lines = robotsText.split(/\r?\n/).map((l) => l.split('#')[0].trim());
    let currentAgents = [];
    for (const line of lines) {
      if (!line) {
        currentAgents = [];
        continue;
      }
      const [rawKey, ...rest] = line.split(':');
      const key = rawKey.trim().toLowerCase();
      const val = rest.join(':').trim();
      if (key === 'user-agent') {
        currentAgents.push(val);
      } else if (key === 'disallow' && val === '/') {
        for (const ua of currentAgents) {
          if (ua === '*') allBots.forEach((b) => blocked.add(b));
          else allBots.forEach((b) => { if (ua.toLowerCase() === b.toLowerCase()) blocked.add(b); });
        }
      } else if (key === 'allow' && val === '/') {
        for (const ua of currentAgents) {
          allBots.forEach((b) => { if (ua.toLowerCase() === b.toLowerCase()) blocked.delete(b); });
        }
      }
    }
  }

  const botMatrix = [
    ...RETRIEVAL_BOTS.map((bot) => ({
      bot,
      role: 'retrieval',
      allowed: !blocked.has(bot),
      impact: '控制实时搜索与 AI 答案引用抓取（拦截将直接导致无引用）',
    })),
    ...TRAINING_BOTS.map((bot) => ({
      bot,
      role: 'training',
      allowed: !blocked.has(bot),
      impact: '控制模型训练语料授权，不直接决定实时搜索引用',
    })),
  ];

  const blockedRetrieval = botMatrix.filter((b) => b.role === 'retrieval' && !b.allowed).map((b) => b.bot);
  const blockedTraining = botMatrix.filter((b) => b.role === 'training' && !b.allowed).map((b) => b.bot);

  const score = blockedRetrieval.length === 0 ? 25 : Math.max(0, 25 - blockedRetrieval.length * 6);
  const status = blockedRetrieval.length === 0 ? 'pass' : 'fail';
  const finding =
    blockedRetrieval.length === 0
      ? `全部 ${RETRIEVAL_BOTS.length} 类 AI/搜索检索爬虫均放行。${blockedTraining.length ? `（提示：训练爬虫 ${blockedTraining.join(', ')} 已禁止，仅影响模型训练，不影响实时检索引用。）` : ''}`
      : `P0 阻断：robots.txt 拦截了检索爬虫 ${blockedRetrieval.join(', ')}，会直接阻碍对应 AI 平台读取与引用官网！`;

  return { score, maxScore: 25, status, blockedRetrieval, blockedTraining, botMatrix, finding };
}

function stripHtmlText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 评估单个页面的 AI 可抽取性（Schema / BLUF 摘要 / 量化参数 / JS 遮蔽信号）
 */
export function evaluateSinglePageHtml(url, html, statusCode = 200, renderedWordCount = null) {
  const safeHtml = String(html || '');
  const plainWords = stripHtmlText(safeHtml).split(/\s+/).filter(Boolean).length;
  const h1Count = (safeHtml.match(/<h1\b/gi) || []).length;
  const h2Count = (safeHtml.match(/<h2\b/gi) || []).length;
  const tableCount = (safeHtml.match(/<table\b/gi) || []).length;
  const numericFacts = (stripHtmlText(safeHtml).match(/\b\d+(?:\.\d+)?\s*(?:%|mm|kg|kw|pcs|days|hours|years|ISO|CE|UL|MOQ)\b/gi) || []).length;

  const ldMatches = [...safeHtml.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const schemaTypes = new Set();
  let validSchemas = 0;
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      validSchemas += 1;
      const collect = (node) => {
        if (!node || typeof node !== 'object') return;
        if (node['@type']) (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).forEach((x) => schemaTypes.add(String(x)));
        if (Array.isArray(node['@graph'])) node['@graph'].forEach(collect);
      };
      collect(parsed);
    } catch {
      // invalid JSON-LD
    }
  }

  const hasCanonical = /<link[^>]+rel=["']canonical["']/i.test(safeHtml);
  const hasNoindex = /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(safeHtml);
  const jsDependent =
    (renderedWordCount != null && renderedWordCount > 200 && plainWords < renderedWordCount * 0.35) ||
    (statusCode === 200 && plainWords < 60 && /id=["'](?:root|app|__next)["']/i.test(safeHtml));

  let score = 0;
  if (statusCode >= 200 && statusCode < 300 && !hasNoindex) score += 25;
  if (!jsDependent && plainWords >= 150) score += 20;
  if (validSchemas > 0) score += 20;
  if (h1Count === 1 && h2Count >= 2) score += 15;
  if (tableCount > 0 || numericFacts >= 3) score += 10;
  if (hasCanonical) score += 10;

  return {
    url,
    statusCode,
    plainWords,
    renderedWordCount,
    jsDependent,
    hasNoindex,
    hasCanonical,
    h1Count,
    h2Count,
    tableCount,
    numericFacts,
    schemaTypes: [...schemaTypes],
    score: Math.min(100, score),
  };
}

export function buildRecommendedSiteAssets(profile, originUrl) {
  const brand = profile.brandName || 'Our Company';
  const site = (originUrl || profile.siteUrl || 'https://example.com').replace(/\/$/, '');
  const products = profile.coreProducts?.length ? profile.coreProducts : [];
  const certs = profile.certifications?.length ? profile.certifications : [];
  const countries = profile.targetCountries?.length ? profile.targetCountries : ['US'];
  const facts = profile.verifiedFacts?.length ? profile.verifiedFacts : [];

  const llmsTxt = [
    `# ${brand}`,
    '',
    `> ${brand} (${site})${profile.industry ? ` — ${profile.industry}` : ''}, serving buyers in ${countries.join(', ')}.`,
    '',
    ...(products.length ? ['## Core Products', ...products.map((p) => `- ${p}`), ''] : []),
    ...(certs.length ? ['## Verified Certifications', ...certs.map((c) => `- ${c}`), ''] : []),
    ...(facts.length ? ['## Verified Company Facts', ...facts.map((f) => `- ${f}`), ''] : []),
    '## Key Pages',
    `- Homepage: ${site}/`,
    `- XML Sitemap: ${site}/sitemap.xml`,
    '',
  ].join('\n');

  const jsonLdObj = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${site}/#organization`,
        name: brand,
        alternateName: profile.brandAliases || [],
        url: site,
        ...(profile.sameAs?.length ? { sameAs: profile.sameAs } : {}),
        areaServed: countries,
        ...(products.length ? { knowsAbout: products } : {}),
      },
      {
        '@type': 'WebSite',
        '@id': `${site}/#website`,
        url: site,
        name: brand,
        publisher: { '@id': `${site}/#organization` },
      },
    ],
  };

  return { llmsTxt, jsonLd: JSON.stringify(jsonLdObj, null, 2) };
}

export async function runSiteTechAudit(projectId, overrideUrl = '') {
  const profile = getProjectProfile(projectId);
  const { origin, homepage } = normalizeOrigin(overrideUrl || profile.siteUrl);

  const [homeRes, robotsRes, llmsRes, sitemapRes, searchBotProbe] = await Promise.all([
    fetchTextQuiet(homepage),
    fetchTextQuiet(`${origin}/robots.txt`),
    fetchTextQuiet(`${origin}/llms.txt`),
    fetchTextQuiet(`${origin}/sitemap.xml`),
    fetchTextQuiet(homepage, 'OAI-SearchBot/1.0 (+https://openai.com/searchbot)', 8000),
  ]);

  // 可选：优先用本地免费 Crawl4AI 对比渲染正文词数检测 JS 遮蔽（仅失败时 Firecrawl 兜底）
  let renderedWords = null;
  const fc = await crawlPageLocalFirst(homepage, 14000);
  if (fc.ok) renderedWords = fc.markdown.split(/\s+/).filter(Boolean).length;

  const robotsEval = evaluateRobotsMatrix(robotsRes.ok ? robotsRes.text : '');
  const homePageEval = evaluateSinglePageHtml(homepage, homeRes.text, homeRes.status, renderedWords);

  // 抽检已同步的 CMS 关键页面（最多 4 页）
  const extraUrls = listOwnedPages(projectId)
    .map((p) => p.url)
    .filter((u) => /^https?:\/\//i.test(u) && u !== homepage)
    .slice(0, 4);
  const extraPages = await Promise.all(
    extraUrls.map(async (u) => {
      const r = await fetchTextQuiet(u, undefined, 8000);
      return evaluateSinglePageHtml(u, r.text, r.status, null);
    })
  );
  const pages = [homePageEval, ...extraPages];
  upsertOwnedPages(
    projectId,
    pages.map((p) => ({ url: p.url, auditScore: p.score }))
  );

  const wafBlocked = searchBotProbe.status === 403 || /cf-challenge|turnstile|attention required/i.test(searchBotProbe.text);
  const wafDim = {
    key: 'waf_access',
    label: 'CDN / WAF 对 AI 检索爬虫放行检测',
    score: wafBlocked ? 0 : 15,
    maxScore: 15,
    status: wafBlocked ? 'fail' : 'pass',
    finding: wafBlocked
      ? `模拟 OAI-SearchBot 访问返回 HTTP ${searchBotProbe.status} 或触发挑战页，请检查 Cloudflare WAF 规则。`
      : `模拟 OAI-SearchBot 访问正常（HTTP ${searchBotProbe.status || 200}），未触发 WAF 拦截。`,
  };

  const jsPages = pages.filter((p) => p.jsDependent);
  const jsDim = {
    key: 'js_readability',
    label: '原始 HTML 可读性（防客户端 JS 遮蔽）',
    score: jsPages.length === 0 ? 20 : 5,
    maxScore: 20,
    status: jsPages.length === 0 ? 'pass' : 'fail',
    finding:
      jsPages.length === 0
        ? `抽检 ${pages.length} 页均在原始 HTML 中直出正文（首页 ${homePageEval.plainWords} 词），不依赖复杂前端 JS。`
        : `${jsPages.length} 个页面核心内容依赖客户端 JS 渲染，建议改用 SSR/SSG 直出。`,
  };

  const schemaCount = pages.filter((p) => p.schemaTypes.length > 0).length;
  const schemaDim = {
    key: 'schema_jsonld',
    label: '多页 JSON-LD 结构化数据覆盖',
    score: Math.round((schemaCount / Math.max(1, pages.length)) * 20),
    maxScore: 20,
    status: schemaCount === pages.length ? 'pass' : schemaCount > 0 ? 'warn' : 'fail',
    finding: `抽检 ${pages.length} 页中有 ${schemaCount} 页含合法 JSON-LD（首页类型：${homePageEval.schemaTypes.join(', ') || '无'}）。`,
  };

  const hasSitemap = Boolean(sitemapRes.ok && sitemapRes.text.includes('<url'));
  const hasLlms = Boolean(llmsRes.ok && llmsRes.text.trim().length > 40);
  const crawlDim = {
    key: 'sitemap_llms',
    label: 'XML Sitemap 与可选 llms.txt 发现文件',
    score: (hasSitemap ? 15 : 0) + (hasLlms ? 5 : 0),
    maxScore: 20,
    status: hasSitemap ? 'pass' : 'fail',
    finding: `XML Sitemap：${hasSitemap ? '正常' : '缺失'}；llms.txt：${hasLlms ? '已配置' : '未配置（按需可选，非收录硬前提）'}。`,
  };

  const dimensions = [
    { key: 'ai_bots', label: 'AI 检索爬虫放行策略 (robots.txt)', score: robotsEval.score, maxScore: robotsEval.maxScore, status: robotsEval.status, finding: robotsEval.finding },
    wafDim,
    jsDim,
    schemaDim,
    crawlDim,
  ];
  const totalScore = dimensions.reduce((s, d) => s + d.score, 0);
  const assets = buildRecommendedSiteAssets(profile, origin);

  const saved = saveTechAudit(projectId, {
    siteUrl: homepage,
    totalScore,
    dimensions,
    pages,
    botMatrix: robotsEval.botMatrix,
    llmsTxt: assets.llmsTxt,
    jsonLd: assets.jsonLd,
  });

  try {
    await upsertProjectArtifact({
      projectId,
      sourceId: 'geo-audit',
      sourceName: 'GEO Audit',
      outputKey: 'tech-audit',
      label: '多页 AI 可读性与技术审计',
      fileName: 'tech_audit_plan.json',
      format: 'json',
      tags: ['tech-audit-geo'],
      content: { generatedAt: saved.createdAt, siteUrl: homepage, totalScore, dimensions, pages, botMatrix: robotsEval.botMatrix },
    });
    return { ...saved, artifactMode: 'artifact' };
  } catch (err) {
    return { ...saved, artifactMode: 'local_only', artifactError: String(err?.message || err) };
  }
}

export function writeLlmsTxtToLocalSite(siteKey, llmsTxtContent, sitesRootOverride = '') {
  const safeKey = String(siteKey || '').trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(safeKey)) throw new Error('siteKey 非法，仅允许字母、数字、下划线与连字符');
  const siteDir = resolve(resolveSitesRoot(sitesRootOverride), safeKey);
  if (!existsSync(siteDir)) throw new Error(`未找到本地站点目录：${siteDir}`);
  const pubDir = join(siteDir, 'public');
  mkdirSync(pubDir, { recursive: true });
  const targetFile = join(pubDir, 'llms.txt');
  writeFileSync(targetFile, String(llmsTxtContent || ''), 'utf8');
  return { ok: true, filePath: targetFile };
}
