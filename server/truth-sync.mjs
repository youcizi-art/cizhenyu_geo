/**
 * 企业可信事实底座（Truth Base）同步与官网信息提取器
 * 支持从 Deploy 项目工件池一键导入上游调研产出，或从独立站官网提取基础事实，并支持回写工件池。
 */
import {
  listProjectArtifacts,
  readProjectArtifact,
  upsertProjectArtifact,
} from './bridge-client.mjs';
import { addTrackingPrompts, getProjectProfile, saveProjectProfile } from './db.mjs';

const CERT_PATTERNS = [
  'ISO 9001',
  'ISO 14001',
  'ISO 13485',
  'IATF 16949',
  'CE',
  'UL',
  'RoHS',
  'REACH',
  'FDA',
  'FCC',
  'SGS',
  'TUV',
  'ASTM',
];

function extractCertificationsFromText(text) {
  const found = new Set();
  const upper = String(text || '').toUpperCase();
  for (const cert of CERT_PATTERNS) {
    const escaped = cert.replace(/\s+/g, '\\s*');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(upper)) found.add(cert);
  }
  return [...found];
}

function extractDomainsFromText(text, ownSiteUrl = '') {
  const ownHost = safeHostname(ownSiteUrl);
  const matches = String(text || '').match(/\b(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/gi) || [];
  const domains = new Set();
  for (const raw of matches) {
    const cleaned = raw.replace(/^https?:\/\//i, '').toLowerCase().replace(/^www\./, '');
    if (
      cleaned.includes('.') &&
      !cleaned.endsWith('.png') &&
      !cleaned.endsWith('.jpg') &&
      !cleaned.endsWith('.json') &&
      !cleaned.endsWith('.md') &&
      cleaned !== 'schema.org' &&
      cleaned !== 'w3.org' &&
      cleaned !== ownHost
    ) {
      domains.add(cleaned);
    }
  }
  return [...domains].slice(0, 12);
}

export function safeHostname(urlStr) {
  if (!urlStr) return '';
  try {
    const normalized = /^https?:\/\//i.test(urlStr) ? urlStr : `https://${urlStr}`;
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function mergeUniqueStrings(base = [], incoming = [], maxLen = 25) {
  const map = new Map();
  for (const item of [...base, ...incoming]) {
    const s = String(item || '').trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (!map.has(key)) map.set(key, s);
  }
  return [...map.values()].slice(0, maxLen);
}

/**
 * 从 Deploy 项目工件池读取上游已确认工件（客户档案、产品报告、竞品名单、词池）并合并到当前项目事实档案
 */
export async function syncTruthFromProjectArtifacts(projectId) {
  const current = getProjectProfile(projectId);
  const artifacts = await listProjectArtifacts(projectId, { latestOnly: true });
  if (!artifacts.length) {
    return {
      syncedCount: 0,
      importedPrompts: 0,
      profile: current,
      message: '当前项目工件池暂无已确认归档的上游工件，可手动填写或输入官网 URL 提取。',
    };
  }

  let brandName = current.brandName;
  let siteUrl = current.siteUrl;
  let industry = current.industry;
  let coreProducts = [...current.coreProducts];
  let certifications = [...current.certifications];
  let verifiedFacts = [...current.verifiedFacts];
  let competitors = [...current.competitors];
  const promptCandidates = [];
  let syncedCount = 0;

  for (const meta of artifacts.slice(0, 12)) {
    const detail = await readProjectArtifact(projectId, meta.artifactId);
    const text = String(detail?.content || '');
    const json = detail?.parsedJson;
    if (!text && !json) continue;
    syncedCount += 1;

    const tags = Array.isArray(meta.tags) ? meta.tags.map((t) => String(t).toLowerCase()) : [];
    certifications = mergeUniqueStrings(certifications, extractCertificationsFromText(text));

    if (json && typeof json === 'object') {
      if (!brandName && typeof json.brandName === 'string') brandName = json.brandName;
      if (!siteUrl && typeof json.siteUrl === 'string') siteUrl = json.siteUrl;
      if (!industry && typeof json.industry === 'string') industry = json.industry;
      if (Array.isArray(json.coreProducts)) {
        coreProducts = mergeUniqueStrings(coreProducts, json.coreProducts);
      }
      if (Array.isArray(json.competitors)) {
        competitors = mergeUniqueStrings(competitors, json.competitors, 15);
      }
      if (Array.isArray(json.verifiedFacts)) {
        verifiedFacts = mergeUniqueStrings(verifiedFacts, json.verifiedFacts, 30);
      }
      if (Array.isArray(json.prompts)) {
        promptCandidates.push(...json.prompts);
      }
    }

    if (tags.includes('competitor-list') || meta.outputKey?.includes('competitor')) {
      competitors = mergeUniqueStrings(competitors, extractDomainsFromText(text, siteUrl), 15);
    }

    // 提取 Markdown 中的要点行作为候选事实补充
    if (tags.includes('client-profile') || tags.includes('product-report')) {
      const bulletLines = text
        .split(/\r?\n/)
        .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter((l) => l.length >= 16 && l.length <= 140 && /\d/.test(l))
        .slice(0, 8);
      verifiedFacts = mergeUniqueStrings(verifiedFacts, bulletLines, 30);
    }
  }

  const saved = saveProjectProfile(projectId, {
    brandName,
    siteUrl,
    industry,
    coreProducts,
    certifications,
    verifiedFacts,
    competitors,
  });

  let importedPrompts = 0;
  if (promptCandidates.length > 0) {
    const res = addTrackingPrompts(projectId, promptCandidates);
    importedPrompts = res.added;
  }

  return {
    syncedCount,
    importedPrompts,
    profile: saved,
    message: `已从 ${syncedCount} 份项目工件中同步企业事实${importedPrompts ? `，并导入 ${importedPrompts} 条追踪提问` : ''}。`,
  };
}

/**
 * 直接抓取企业独立站首页提取基础标题、简介、认证词与结构化产品线索
 */
export async function extractTruthFromWebsite(projectId, rawUrl) {
  const normalizedUrl = /^https?:\/\//i.test(String(rawUrl).trim())
    ? String(rawUrl).trim()
    : `https://${String(rawUrl).trim()}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let html = '';
  try {
    const res = await fetch(normalizedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CizhenyuGEOBot/1.0)' },
      signal: controller.signal,
    });
    html = await res.text();
  } finally {
    clearTimeout(timer);
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  const h2Matches = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 4 && s.length <= 60)
    .slice(0, 8);

  const plainText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

  const current = getProjectProfile(projectId);
  const rawTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const guessedBrand = rawTitle.split(/[|\-–—]/)[0]?.trim() || safeHostname(normalizedUrl);
  const desc = descMatch ? descMatch[1].trim() : '';

  const saved = saveProjectProfile(projectId, {
    siteUrl: normalizedUrl,
    brandName: current.brandName || guessedBrand,
    coreProducts: mergeUniqueStrings(current.coreProducts, h2Matches, 15),
    certifications: mergeUniqueStrings(current.certifications, extractCertificationsFromText(plainText)),
    verifiedFacts: mergeUniqueStrings(current.verifiedFacts, desc ? [desc] : [], 30),
  });

  return {
    profile: saved,
    extractedTitle: rawTitle,
    extractedDescription: desc,
  };
}

/**
 * 将校准后的企业可信事实底座回写至 Deploy 项目工件池，供其他业务模型直接引用
 */
export async function publishTruthToArtifactPool(projectId) {
  const profile = getProjectProfile(projectId);
  return upsertProjectArtifact({
    projectId,
    sourceId: 'geo',
    sourceName: 'GEO 自动优化平台',
    outputKey: 'geo_truth_base',
    label: `${profile.brandName || '企业'} GEO 可信事实档案`,
    fileName: 'geo_truth_base.json',
    format: 'json',
    tags: ['geo-truth-base', 'client-profile'],
    content: profile,
  });
}
