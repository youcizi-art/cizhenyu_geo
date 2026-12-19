/**
 * 站点诊断 HTML/JSON-LD/链接/llms.txt 基础解析器（纯函数，无副作用）
 */

export function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function decodeBasicEntities(text) {
  return String(text || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

export function getMetaContent(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(`<meta[^>]+${attrName}=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attrName}=["']${escaped}["'][^>]*>`, 'i');
  const m = html.match(re1) || html.match(re2);
  return m ? decodeBasicEntities(m[1]) : '';
}

function normalizeUrlList(raw) {
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return arr
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u));
}

/**
 * 深度解析页面 JSON-LD 结构化数据，同时提取实体消歧关键属性完整性与 sameAs 外链
 */
export function extractJsonLd(html) {
  const matches = [...String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const types = new Set();
  const sameAsSet = new Set();
  let validCount = 0;
  let invalidCount = 0;
  let idCount = 0;
  let hasDateModified = false;
  let hasSearchAction = false;
  let hasPostalAddress = false;
  let faqItemCount = 0;
  const orgAudit = { found: false, name: false, url: false, logo: false, sameAs: false, contactOrAddress: false };
  const productAudit = { found: false, name: false, brand: false, offers: false, sku: false, description: false };

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node['@id']) idCount += 1;
    const rawTypes = node['@type'] ? (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).map(String) : [];
    for (const t of rawTypes) types.add(t);
    const lowerTypes = rawTypes.map((t) => t.toLowerCase());

    if (node.sameAs) {
      for (const u of normalizeUrlList(node.sameAs)) sameAsSet.add(u);
    }

    if (lowerTypes.some((t) => ['organization', 'corporation', 'localbusiness', 'manufacturer', 'store'].includes(t))) {
      orgAudit.found = true;
      if (node.name) orgAudit.name = true;
      if (node.url) orgAudit.url = true;
      if (node.logo) orgAudit.logo = true;
      if (normalizeUrlList(node.sameAs).length > 0) orgAudit.sameAs = true;
      if (node.address || node.contactPoint || node.telephone || node.email) orgAudit.contactOrAddress = true;
    }

    if (lowerTypes.some((t) => t === 'product')) {
      productAudit.found = true;
      if (node.name) productAudit.name = true;
      if (node.brand) productAudit.brand = true;
      if (node.offers) productAudit.offers = true;
      if (node.sku || node.mpn || node.gtin) productAudit.sku = true;
      if (node.description) productAudit.description = true;
    }

    if (lowerTypes.some((t) => t === 'faqpage') && Array.isArray(node.mainEntity)) {
      faqItemCount += node.mainEntity.filter((q) => q && (q.name || q.acceptedAnswer)).length;
    }

    if (node.dateModified || node.datePublished) hasDateModified = true;
    if (node.potentialAction) {
      const actions = Array.isArray(node.potentialAction) ? node.potentialAction : [node.potentialAction];
      if (actions.some((a) => String(a?.['@type'] || '').toLowerCase().includes('searchaction'))) hasSearchAction = true;
    }
    if (node.address || lowerTypes.includes('postaladdress')) hasPostalAddress = true;
    if (Array.isArray(node['@graph'])) visit(node['@graph']);
    for (const v of Object.values(node)) {
      if (v && typeof v === 'object') visit(v);
    }
  };

  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      validCount += 1;
      visit(parsed);
    } catch {
      invalidCount += 1;
    }
  }

  return {
    validCount,
    invalidCount,
    idCount,
    types: [...types],
    sameAs: [...sameAsSet].slice(0, 20),
    hasDateModified,
    hasSearchAction,
    hasPostalAddress,
    faqItemCount,
    orgAudit,
    productAudit,
  };
}

export function hasSchemaType(types, candidates) {
  const lower = types.map((t) => t.toLowerCase());
  return candidates.some((c) => lower.some((t) => t === c.toLowerCase() || t.includes(c.toLowerCase())));
}

/**
 * 解析 HTTP 头与 Meta 中的 AI 摘要/抓取禁令（nosnippet / max-snippet:0 / noai / noimageai）
 */
export function extractAiDirectives(metaRobots = '', xRobotsTag = '', html = '') {
  const googlebotMeta = getMetaContent(html, 'name', 'googlebot');
  const combined = `${metaRobots} ${xRobotsTag} ${googlebotMeta}`.toLowerCase();
  const blocked = [];
  if (/\bnosnippet\b/.test(combined)) blocked.push('nosnippet');
  if (/\bmax-snippet\s*:\s*0\b/.test(combined)) blocked.push('max-snippet:0');
  if (/\bnoai\b/.test(combined)) blocked.push('noai');
  if (/\bnoimageai\b/.test(combined)) blocked.push('noimageai');
  if (/\bnoindex\b/.test(combined)) blocked.push('noindex');
  return {
    blocked,
    blocksSnippet: blocked.some((x) => ['nosnippet', 'max-snippet:0', 'noai'].includes(x)),
    blocksIndex: blocked.includes('noindex'),
  };
}

/**
 * 从 llms.txt 文本中提取有效的站内/绝对链接用于存活抽检
 */
export function extractLlmsLinks(llmsText, baseOrigin = '') {
  const text = String(llmsText || '');
  const urls = new Set();
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const raw = m[1].trim();
    if (!raw || raw.startsWith('#')) continue;
    try {
      const u = new URL(raw, baseOrigin || undefined);
      if (u.protocol === 'http:' || u.protocol === 'https:') urls.add(u.href);
    } catch {
      // 忽略无效 URL
    }
  }
  for (const m of text.matchAll(/https?:\/\/[^\s)>"']+/gi)) {
    try {
      urls.add(new URL(m[0].replace(/[.,;]+$/, '')).href);
    } catch {
      // 忽略
    }
  }
  return [...urls].slice(0, 12);
}

const AUTHORITY_HOST_RE =
  /(?:\.gov(?:\.[a-z]{2})?$|\.edu(?:\.[a-z]{2})?$|wikipedia\.org$|iso\.org$|w3\.org$|schema\.org$|ietf\.org$|ieee\.org$|nature\.com$|sciencedirect\.com$|reuters\.com$|forbes\.com$|gartner\.com$|cloudflare\.com$|developers\.google\.com$|openai\.com$|anthropic\.com$|github\.com$)/i;
const SOCIAL_HOST_RE =
  /(?:linkedin\.com$|x\.com$|twitter\.com$|youtube\.com$|youtu\.be$|facebook\.com$|instagram\.com$|tiktok\.com$|github\.com$|zhihu\.com$|weibo\.com$|bilibili\.com$)/i;

export function analyzePageLinks(html, baseUrl) {
  let baseHost = '';
  try {
    baseHost = new URL(baseUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    baseHost = '';
  }
  const internalSet = new Set();
  const externalSet = new Set();
  const authoritySet = new Set();
  const socialSet = new Set();

  for (const m of String(html || '').matchAll(/<a\b[^>]+href=["']([^"'#]+)["']/gi)) {
    const raw = m[1].trim();
    if (!raw || /^(?:mailto:|tel:|javascript:)/i.test(raw)) continue;
    try {
      const u = new URL(raw, baseUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      const host = u.hostname.replace(/^www\./i, '').toLowerCase();
      if (baseHost && (host === baseHost || host.endsWith(`.${baseHost}`))) {
        internalSet.add(u.pathname || '/');
      } else {
        externalSet.add(u.href);
        if (AUTHORITY_HOST_RE.test(host)) authoritySet.add(host);
        if (SOCIAL_HOST_RE.test(host)) socialSet.add(host);
      }
    } catch {
      // 忽略无效链接
    }
  }
  return {
    internalLinks: internalSet.size,
    externalLinks: externalSet.size,
    authorityLinks: authoritySet.size,
    socialLinks: socialSet.size,
  };
}
