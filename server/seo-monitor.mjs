/**
 * SEO 监测：经 Deploy bridge 拉取 GSC 表现 + DataForSEO 词量，与 AI 可见性同台对照。
 */
import { callMcpTool } from './bridge-client.mjs';
import {
  addTrackingPrompts,
  getDb,
  getProjectProfile,
  listTrackingPrompts,
  saveProjectProfile,
} from './db.mjs';

function nowIso() {
  return new Date().toISOString();
}

function unwrapBridge(res) {
  let raw = res?.result ?? res;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { raw };
    }
  }
  if (raw && typeof raw === 'object' && Array.isArray(raw.content)) {
    const text = raw.content.find((c) => c?.type === 'text')?.text;
    if (typeof text === 'string') {
      try {
        return JSON.parse(text);
      } catch {
        return { raw: text };
      }
    }
  }
  return raw;
}

function ensureSeoTable() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS seo_snapshots (
      project_id TEXT PRIMARY KEY,
      gsc_property TEXT NOT NULL DEFAULT '',
      queries_json TEXT NOT NULL DEFAULT '[]',
      pages_json TEXT NOT NULL DEFAULT '[]',
      volumes_json TEXT NOT NULL DEFAULT '[]',
      errors_json TEXT NOT NULL DEFAULT '[]',
      fetched_at TEXT NOT NULL DEFAULT ''
    );
  `);
}

export function resolveGscProperty(profile = {}) {
  const explicit = String(profile.gscProperty || '').trim();
  if (explicit) return explicit;
  const url = String(profile.siteUrl || '').trim();
  if (!url) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return `sc-domain:${u.hostname.replace(/^www\./i, '')}`;
  } catch {
    return '';
  }
}

export function getSeoSnapshot(projectId) {
  ensureSeoTable();
  const row = getDb()
    .prepare('SELECT * FROM seo_snapshots WHERE project_id = ?')
    .get(String(projectId));
  if (!row) {
    return {
      projectId: String(projectId),
      gscProperty: '',
      queries: [],
      pages: [],
      volumes: [],
      errors: [],
      fetchedAt: '',
    };
  }
  const parse = (raw, fb) => {
    try {
      return JSON.parse(raw || '') ?? fb;
    } catch {
      return fb;
    }
  };
  return {
    projectId: row.project_id,
    gscProperty: row.gsc_property || '',
    queries: parse(row.queries_json, []),
    pages: parse(row.pages_json, []),
    volumes: parse(row.volumes_json, []),
    errors: parse(row.errors_json, []),
    fetchedAt: row.fetched_at || '',
  };
}

function saveSeoSnapshot(projectId, snap) {
  ensureSeoTable();
  getDb()
    .prepare(
      `INSERT INTO seo_snapshots (
        project_id, gsc_property, queries_json, pages_json, volumes_json, errors_json, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET
        gsc_property = excluded.gsc_property,
        queries_json = excluded.queries_json,
        pages_json = excluded.pages_json,
        volumes_json = excluded.volumes_json,
        errors_json = excluded.errors_json,
        fetched_at = excluded.fetched_at`
    )
    .run(
      String(projectId),
      String(snap.gscProperty || ''),
      JSON.stringify(snap.queries || []),
      JSON.stringify(snap.pages || []),
      JSON.stringify(snap.volumes || []),
      JSON.stringify(snap.errors || []),
      String(snap.fetchedAt || nowIso())
    );
  return getSeoSnapshot(projectId);
}

function normalizeGscRows(payload) {
  const data = payload?.rows || payload?.data?.rows || payload?.result?.rows || payload;
  if (!Array.isArray(data)) return [];
  return data.slice(0, 30).map((r) => ({
    keys: r.keys || r.query || r.page || [],
    query: Array.isArray(r.keys) ? r.keys[0] : r.query || r.keys || '',
    page: Array.isArray(r.keys) ? r.keys[0] : r.page || '',
    clicks: Number(r.clicks || 0),
    impressions: Number(r.impressions || 0),
    ctr: Number(r.ctr || 0),
    position: Number(r.position || 0),
  }));
}

function normalizeVolumes(payload, keywords) {
  const rows =
    payload?.items ||
    payload?.tasks?.[0]?.result?.[0]?.items ||
    payload?.result ||
    payload?.data ||
    [];
  if (Array.isArray(rows) && rows.length) {
    return rows.slice(0, 40).map((r) => ({
      keyword: r.keyword || r.search_keyword || r.key || '',
      searchVolume: Number(r.search_volume ?? r.searchVolume ?? r.volume ?? 0),
      competition: r.competition ?? r.competition_level ?? null,
    }));
  }
  // 无结构化时按关键词占位
  return (keywords || []).slice(0, 20).map((k) => ({
    keyword: k,
    searchVolume: 0,
    competition: null,
  }));
}

/**
 * 刷新 SEO 监测快照：GSC top queries/pages + 对监测提问做 DFS 词量
 */
export async function refreshSeoSnapshot(projectId, options = {}) {
  const profile = getProjectProfile(projectId);
  const gscProperty = String(options.gscProperty || resolveGscProperty(profile) || '').trim();
  const errors = [];
  let queries = [];
  let pages = [];
  let volumes = [];

  if (gscProperty && profile.gscProperty !== gscProperty) {
    saveProjectProfile(projectId, { gscProperty });
  }

  if (gscProperty) {
    try {
      const qRes = await callMcpTool(
        'gsc',
        'gsc_top_queries',
        { site_url: gscProperty, days: Number(options.days || 28), row_limit: 25 },
        45000
      );
      queries = normalizeGscRows(unwrapBridge(qRes));
    } catch (err) {
      errors.push(`GSC 查询词：${String(err?.message || err)}`);
    }
    try {
      const pRes = await callMcpTool(
        'gsc',
        'gsc_top_pages',
        { site_url: gscProperty, days: Number(options.days || 28), row_limit: 15 },
        45000
      );
      pages = normalizeGscRows(unwrapBridge(pRes)).map((r) => ({
        ...r,
        page: r.page || r.query,
        query: undefined,
      }));
    } catch (err) {
      errors.push(`GSC 页面：${String(err?.message || err)}`);
    }
  } else {
    errors.push('未配置 GSC 属性（gscProperty / 可解析的官网域名）');
  }

  const prompts = listTrackingPrompts(projectId)
    .filter((p) => p.enabled)
    .slice(0, 15)
    .map((p) => p.promptText);
  const gscQueries = queries.map((q) => q.query).filter(Boolean).slice(0, 15);
  const keywords = [...new Set([...prompts, ...gscQueries])].slice(0, 20);

  if (keywords.length) {
    try {
      const country = (profile.targetCountries && profile.targetCountries[0]) || 'US';
      const location =
        country === 'US'
          ? 'United States'
          : country === 'GB'
            ? 'United Kingdom'
            : country === 'DE'
              ? 'Germany'
              : country === 'JP'
                ? 'Japan'
                : 'United States';
      const vRes = await callMcpTool(
        'dataforseo',
        'dfs_bulk_search_volume',
        { keywords, location, language: 'en' },
        60000
      );
      volumes = normalizeVolumes(unwrapBridge(vRes), keywords).filter((v) => v.keyword);
    } catch (err) {
      errors.push(`DataForSEO 词量：${String(err?.message || err)}`);
      volumes = keywords.map((k) => ({ keyword: k, searchVolume: 0, competition: null }));
    }
  }

  return saveSeoSnapshot(projectId, {
    gscProperty,
    queries,
    pages,
    volumes,
    errors,
    fetchedAt: nowIso(),
  });
}

/**
 * 将 GSC 高展现查询导入为监测提问（去重）
 */
export async function importGscQueriesAsPrompts(projectId, options = {}) {
  let snap = getSeoSnapshot(projectId);
  if (!snap.queries.length || options.refresh) {
    snap = await refreshSeoSnapshot(projectId, options);
  }
  const items = (snap.queries || [])
    .filter((q) => q.query && Number(q.impressions || 0) >= Number(options.minImpressions || 1))
    .slice(0, Number(options.limit || 20))
    .map((q) => ({
      promptText: String(q.query).trim(),
      persona: 'search',
      stage: 'discovery',
      country: (getProjectProfile(projectId).targetCountries || ['US'])[0] || 'US',
      tags: ['gsc-import'],
    }));
  if (!items.length) {
    return { added: 0, prompts: [], message: '没有可导入的 GSC 查询词，请先刷新 SEO 监测。' };
  }
  const res = addTrackingPrompts(projectId, items);
  return {
    added: res.added,
    prompts: res.prompts,
    message: `已从 GSC 导入 ${res.added} 条查询词到客户问题库`,
  };
}
