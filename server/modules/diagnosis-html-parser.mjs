/**
 * 站点诊断 HTML/JSON-LD/链接基础解析器（纯函数，无副作用）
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

export function extractJsonLd(html) {
  const matches = [...String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const types = new Set();
  let validCount = 0;
  let hasDateModified = false;
  let hasSearchAction = false;
  let hasPostalAddress = false;

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node['@type']) {
      (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).forEach((t) => types.add(String(t)));
    }
    if (node.dateModified || node.datePublished) hasDateModified = true;
    if (node.potentialAction) {
      const actions = Array.isArray(node.potentialAction) ? node.potentialAction : [node.potentialAction];
      if (actions.some((a) => String(a?.['@type'] || '').toLowerCase().includes('searchaction'))) hasSearchAction = true;
    }
    if (node.address || String(node['@type'] || '').toLowerCase() === 'postaladdress') hasPostalAddress = true;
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
      // 忽略语法损坏的 JSON-LD 块
    }
  }
  return { validCount, types: [...types], hasDateModified, hasSearchAction, hasPostalAddress };
}

export function hasSchemaType(types, candidates) {
  const lower = types.map((t) => t.toLowerCase());
  return candidates.some((c) => lower.some((t) => t === c.toLowerCase() || t.includes(c.toLowerCase())));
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
