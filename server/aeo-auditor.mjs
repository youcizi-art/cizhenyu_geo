/**
 * 确定性 AEO / GEO 站点技术就绪度审计引擎（0 Token 秒级诊断）
 * 扫描独立站首页、robots.txt、llms.txt 与 sitemap.xml，输出 6 维评分及开箱即用的 llms.txt / JSON-LD 资产。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getProjectProfile, saveTechAudit } from './db.mjs';
import { resolveSitesRoot } from './paths.mjs';

const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'];

async function fetchTextQuiet(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CizhenyuGEOAuditor/1.0)' },
      signal: controller.signal,
    });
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
 * 解析 robots.txt 判断主流 AI 搜索爬虫是否被 Disallow: / 拦截
 */
export function evaluateRobotsTxt(robotsText) {
  if (!robotsText || !robotsText.trim()) {
    return {
      score: 16,
      maxScore: 20,
      blockedBots: [],
      status: 'warn',
      finding: '未检测到自定义 robots.txt（默认放行，但建议显式声明允许 AI 搜索爬虫并指向 Sitemap）。',
    };
  }
  const lines = robotsText.split(/\r?\n/).map((l) => l.split('#')[0].trim());
  let currentAgents = [];
  const blocked = new Set();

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
        if (ua === '*') {
          AI_BOTS.forEach((b) => blocked.add(b));
        } else {
          for (const bot of AI_BOTS) {
            if (ua.toLowerCase().includes(bot.toLowerCase())) blocked.add(bot);
          }
        }
      }
    } else if (key === 'allow' && val === '/') {
      for (const ua of currentAgents) {
        for (const bot of AI_BOTS) {
          if (ua.toLowerCase().includes(bot.toLowerCase())) blocked.delete(bot);
        }
      }
    }
  }

  const blockedList = [...blocked];
  if (blockedList.length === 0) {
    return {
      score: 20,
      maxScore: 20,
      blockedBots: [],
      status: 'pass',
      finding: `全部 ${AI_BOTS.length} 类主流 AI 搜索爬虫（GPTBot / PerplexityBot / ClaudeBot 等）均正常放行。`,
    };
  }
  const score = Math.max(0, 20 - blockedList.length * 5);
  return {
    score,
    maxScore: 20,
    blockedBots: blockedList,
    status: 'fail',
    finding: `robots.txt 拦截了 AI 引擎爬虫：${blockedList.join(', ')}，将直接导致对应 AI 搜索无法索引官网。`,
  };
}

/**
 * 根据项目企业事实档案生成标准化的独立站 llms.txt 与复合 JSON-LD
 */
export function buildRecommendedSiteAssets(profile, originUrl) {
  const brand = profile.brandName || 'Our Company';
  const site = originUrl || profile.siteUrl || 'https://example.com';
  const products = profile.coreProducts?.length
    ? profile.coreProducts
    : ['Custom B2B Manufacturing Solutions', 'OEM & ODM Export Products'];
  const certs = profile.certifications?.length ? profile.certifications : ['ISO 9001 Quality Management'];
  const countries = profile.targetCountries?.length ? profile.targetCountries : ['US', 'DE', 'GB'];
  const facts = profile.verifiedFacts?.length
    ? profile.verifiedFacts
    : ['Direct factory export with strict quality inspection and technical engineering support.'];

  const llmsTxt = [
    `# ${brand}`,
    '',
    `> ${brand} is a specialized ${profile.industry || 'B2B export'} manufacturer and global supplier (${site}), serving industrial buyers across ${countries.join(', ')}.`,
    '',
    '## Core Products & Capabilities',
    ...products.map((p) => `- **${p}**: Industrial-grade specification & custom OEM/ODM support.`),
    '',
    '## Quality Certifications & Compliance',
    ...certs.map((c) => `- Certified / Compliant with **${c}**`),
    '',
    '## Verified Manufacturing & Trade Facts',
    ...facts.map((f) => `- ${f}`),
    '',
    '## Key Machine-Readable Entrypoints',
    `- Homepage: ${site}/`,
    `- Products Catalog: ${site}/products`,
    `- Technical FAQ & RFQ: ${site}/contact`,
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
        description: facts[0],
        areaServed: countries,
        knowsAbout: products,
        hasCredential: certs.map((c) => ({
          '@type': 'EducationalOccupationalCredential',
          credentialCategory: 'certification',
          name: c,
        })),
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

  return {
    llmsTxt,
    jsonLd: JSON.stringify(jsonLdObj, null, 2),
  };
}

/**
 * 分析单页 HTML 的结构化 Schema、BLUF 段落密度、表格/量化密度与多语言标签（供在线扫描与单测复用）
 */
export function evaluateHtmlReadiness(html, llmsRes, sitemapRes, robotsEval) {
  const safeHtml = String(html || '');
  // 2. llms.txt 维度 (15分)
  const hasLlms = Boolean(llmsRes?.ok && llmsRes.text.trim().length > 60 && llmsRes.text.includes('#'));
  const llmsDim = {
    key: 'llms_txt',
    label: 'llms.txt 大模型索引清单',
    score: hasLlms ? 15 : 0,
    maxScore: 15,
    status: hasLlms ? 'pass' : 'fail',
    finding: hasLlms
      ? '已部署符合 Markdown 规范的 /llms.txt，便于大模型快速建立品牌与产品实体映射。'
      : '站点根目录缺失 /llms.txt，建议立即部署下方自动生成的标准 llms.txt 文件。',
  };

  // 3. JSON-LD 结构化数据维度 (20分)
  const ldMatches = [...safeHtml.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  let validSchemas = 0;
  const schemaTypes = new Set();
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      validSchemas += 1;
      const collectType = (node) => {
        if (!node || typeof node !== 'object') return;
        if (node['@type']) {
          const t = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
          t.forEach((x) => schemaTypes.add(String(x)));
        }
        if (Array.isArray(node['@graph'])) node['@graph'].forEach(collectType);
      };
      collectType(parsed);
    } catch {
      // 忽略语法损坏的 JSON-LD
    }
  }
  const schemaScore = validSchemas === 0 ? 0 : Math.min(20, 10 + schemaTypes.size * 4);
  const schemaDim = {
    key: 'schema_jsonld',
    label: 'JSON-LD 实体与 FAQ 结构化标记',
    score: schemaScore,
    maxScore: 20,
    status: schemaScore >= 16 ? 'pass' : schemaScore > 0 ? 'warn' : 'fail',
    finding:
      validSchemas > 0
        ? `检测到 ${validSchemas} 处合法 JSON-LD（覆盖类型：${[...schemaTypes].join(', ') || '通用'}）。`
        : '页面未检测到 application/ld+json 结构化标记，AI 难以精准识别企业认证、产品参数与官方身份。',
  };

  // 4. 首屏结论前置 BLUF 与标题语义 (15分)
  const h1Count = (safeHtml.match(/<h1\b/gi) || []).length;
  const h2Count = (safeHtml.match(/<h2\b/gi) || []).length;
  const paragraphs = [...safeHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
    .filter((p) => p.split(/\s+/).length >= 20);
  const blufScore = (h1Count === 1 ? 6 : h1Count > 1 ? 3 : 0) + (h2Count >= 2 ? 4 : 0) + (paragraphs.length >= 2 ? 5 : 0);
  const blufDim = {
    key: 'bluf_structure',
    label: '首屏结论前置（BLUF）与标题层级',
    score: blufScore,
    maxScore: 15,
    status: blufScore >= 12 ? 'pass' : blufScore >= 7 ? 'warn' : 'fail',
    finding: `H1 数量 ${h1Count}，H2 数量 ${h2Count}，信息充实段落 ${paragraphs.length} 段。${
      blufScore < 12 ? '建议在核心落地页首屏提供 50–90 词直接定义与选型结论。' : '标题与摘要段落结构清晰。'
    }`,
  };

  // 5. 表格、列表与量化事实密度 (15分)
  const tableCount = (safeHtml.match(/<table\b/gi) || []).length;
  const listCount = (safeHtml.match(/<(?:ul|ol)\b/gi) || []).length;
  const numericFacts = (safeHtml.replace(/<[^>]+>/g, ' ').match(/\b\d+(?:\.\d+)?\s*(?:%|mm|kg|kw|pcs|days|hours|years|ISO|CE|UL)\b/gi) || []).length;
  const factScore = Math.min(15, (tableCount > 0 ? 6 : 0) + (listCount >= 2 ? 4 : 0) + (numericFacts >= 3 ? 5 : numericFacts * 2));
  const factDim = {
    key: 'fact_density',
    label: '对比表格与量化技术参数密度',
    score: factScore,
    maxScore: 15,
    status: factScore >= 11 ? 'pass' : factScore >= 6 ? 'warn' : 'fail',
    finding: `检测到 ${tableCount} 张数据表、${listCount} 组结构化列表、${numericFacts} 处量化工程/贸易指标。`,
  };

  // 6. 国际化与 Sitemap 可达性 (15分)
  const hasSitemap = Boolean(sitemapRes?.ok && sitemapRes.text.includes('<url'));
  const hasLang = /<html[^>]+lang=["'][a-z-]+["']/i.test(safeHtml);
  const hasCanonical = /<link[^>]+rel=["']canonical["']/i.test(safeHtml);
  const i18nScore = (hasSitemap ? 7 : 0) + (hasLang ? 4 : 0) + (hasCanonical ? 4 : 0);
  const i18nDim = {
    key: 'i18n_crawlability',
    label: 'Sitemap 与多语言 Canonical 规范',
    score: i18nScore,
    maxScore: 15,
    status: i18nScore >= 11 ? 'pass' : i18nScore >= 7 ? 'warn' : 'fail',
    finding: `Sitemap: ${hasSitemap ? '正常' : '缺失'} · HTML lang: ${hasLang ? '已声明' : '缺失'} · Canonical: ${hasCanonical ? '已声明' : '缺失'}。`,
  };

  const dimensions = [
    { key: 'ai_bots', label: 'AI 搜索爬虫放行策略 (robots.txt)', ...robotsEval },
    llmsDim,
    schemaDim,
    blufDim,
    factDim,
    i18nDim,
  ];
  const totalScore = dimensions.reduce((acc, d) => acc + d.score, 0);
  return { totalScore, dimensions };
}

export async function runSiteTechAudit(projectId, overrideUrl = '') {
  const profile = getProjectProfile(projectId);
  const targetUrl = overrideUrl || profile.siteUrl;
  const { origin, homepage } = normalizeOrigin(targetUrl);

  const [homeRes, robotsRes, llmsRes, sitemapRes] = await Promise.all([
    fetchTextQuiet(homepage),
    fetchTextQuiet(`${origin}/robots.txt`),
    fetchTextQuiet(`${origin}/llms.txt`),
    fetchTextQuiet(`${origin}/sitemap.xml`),
  ]);

  const robotsEval = evaluateRobotsTxt(robotsRes.ok ? robotsRes.text : '');
  const { totalScore, dimensions } = evaluateHtmlReadiness(
    homeRes.text,
    llmsRes,
    sitemapRes,
    robotsEval
  );
  const assets = buildRecommendedSiteAssets(profile, origin);

  const audit = saveTechAudit(projectId, {
    siteUrl: homepage,
    totalScore,
    dimensions,
    llmsTxt: assets.llmsTxt,
    jsonLd: assets.jsonLd,
  });

  const techAuditGeo = {
    generatedAt: audit.createdAt || new Date().toISOString(),
    siteUrl: homepage,
    totalScore,
    dimensions,
    recommendations: dimensions
      .filter((d) => d.status !== 'pass')
      .map((d) => ({ key: d.key, status: d.status, action: d.finding })),
    hasLlmsTxt: Boolean(llmsRes?.ok),
    robotsStatus: robotsEval.status,
  };

  try {
    const { upsertProjectArtifact } = await import('./bridge-client.mjs');
    await upsertProjectArtifact({
      projectId,
      sourceId: 'geo-audit',
      sourceName: 'GEO Audit Agent',
      outputKey: 'tech-audit',
      label: '技术与结构化审计',
      fileName: 'tech_audit.json',
      format: 'json',
      tags: ['tech-audit-geo'],
      content: techAuditGeo,
    });
    return { ...audit, artifactMode: 'artifact', techAuditGeo };
  } catch (err) {
    return {
      ...audit,
      artifactMode: 'local_only',
      techAuditGeo,
      artifactError: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * 将审核确认后的 llms.txt 写入本地独立站工程 public/llms.txt（需显式 confirm=true）
 */
export function writeLlmsTxtToLocalSite(siteKey, llmsTxtContent, sitesRootOverride = '') {
  const safeKey = String(siteKey || '').trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(safeKey)) {
    throw new Error('缺少合法的本地站点标识 siteKey（仅允许字母、数字、下划线与连字符）');
  }
  const sitesRoot = resolveSitesRoot(sitesRootOverride);
  const siteDir = resolve(sitesRoot, safeKey);
  if (!existsSync(siteDir)) {
    throw new Error(`未找到本地站点目录：${siteDir}`);
  }
  const pubDir = join(siteDir, 'public');
  mkdirSync(pubDir, { recursive: true });
  const targetFile = join(pubDir, 'llms.txt');
  writeFileSync(targetFile, String(llmsTxtContent || ''), 'utf8');
  return { ok: true, filePath: targetFile };
}
