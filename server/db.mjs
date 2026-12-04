/**
 * 基于 Node 22+ 原生 node:sqlite 的本地数据持久化层（home/geo.sqlite）
 * 统一管理企业可信事实档案、买家角色提问矩阵、可见性探测批次、技术审计记录、夺位内容草稿与后台任务状态。
 */
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { dbPath } from './paths.mjs';

let sharedDb = null;

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function nowIso() {
  return new Date().toISOString();
}

export function getDb() {
  if (sharedDb) return sharedDb;
  const db = new DatabaseSync(dbPath());
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS project_profiles (
      project_id TEXT PRIMARY KEY,
      project_name TEXT NOT NULL DEFAULT '',
      brand_name TEXT NOT NULL DEFAULT '',
      brand_aliases_json TEXT NOT NULL DEFAULT '[]',
      site_url TEXT NOT NULL DEFAULT '',
      site_key TEXT NOT NULL DEFAULT '',
      industry TEXT NOT NULL DEFAULT '',
      target_countries_json TEXT NOT NULL DEFAULT '["US"]',
      core_products_json TEXT NOT NULL DEFAULT '[]',
      certifications_json TEXT NOT NULL DEFAULT '[]',
      verified_facts_json TEXT NOT NULL DEFAULT '[]',
      competitors_json TEXT NOT NULL DEFAULT '[]',
      schedule_hours INTEGER NOT NULL DEFAULT 0,
      last_scheduled_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_prompts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      prompt_text TEXT NOT NULL,
      persona TEXT NOT NULL DEFAULT 'procurement',
      stage TEXT NOT NULL DEFAULT 'comparison',
      country TEXT NOT NULL DEFAULT 'US',
      tags_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      latest_score INTEGER NOT NULL DEFAULT 0,
      latest_mentioned INTEGER NOT NULL DEFAULT 0,
      last_checked_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_prompts_project ON tracking_prompts(project_id);

    CREATE TABLE IF NOT EXISTS visibility_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      trigger_type TEXT NOT NULL DEFAULT 'manual',
      status TEXT NOT NULL DEFAULT 'running',
      avg_score INTEGER NOT NULL DEFAULT 0,
      mention_rate INTEGER NOT NULL DEFAULT 0,
      engines_json TEXT NOT NULL DEFAULT '[]',
      summary_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      completed_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_vis_runs_project ON visibility_runs(project_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS visibility_results (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      prompt_id TEXT NOT NULL,
      prompt_text TEXT NOT NULL,
      engine TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT 'US',
      mentioned INTEGER NOT NULL DEFAULT 0,
      rank_position INTEGER NOT NULL DEFAULT 0,
      mention_count INTEGER NOT NULL DEFAULT 0,
      sentiment TEXT NOT NULL DEFAULT 'neutral',
      score INTEGER NOT NULL DEFAULT 0,
      citations_json TEXT NOT NULL DEFAULT '[]',
      competitor_hits_json TEXT NOT NULL DEFAULT '[]',
      answer_excerpt TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vis_res_run ON visibility_results(run_id);
    CREATE INDEX IF NOT EXISTS idx_vis_res_project ON visibility_results(project_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS tech_audits (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      site_url TEXT NOT NULL,
      total_score INTEGER NOT NULL DEFAULT 0,
      dimensions_json TEXT NOT NULL DEFAULT '[]',
      llms_txt TEXT NOT NULL DEFAULT '',
      json_ld TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audits_project ON tech_audits(project_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS content_drafts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      prompt_id TEXT NOT NULL DEFAULT '',
      target_query TEXT NOT NULL DEFAULT '',
      content_type TEXT NOT NULL DEFAULT 'comparison_guide',
      title TEXT NOT NULL,
      slug TEXT NOT NULL,
      cms_collection TEXT NOT NULL DEFAULT 'posts',
      bluf_summary TEXT NOT NULL DEFAULT '',
      body_markdown TEXT NOT NULL DEFAULT '',
      faq_json TEXT NOT NULL DEFAULT '[]',
      json_ld TEXT NOT NULL DEFAULT '',
      gate_score INTEGER NOT NULL DEFAULT 0,
      gate_report_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'draft',
      biz_run_id TEXT NOT NULL DEFAULT '',
      cms_entity_id TEXT NOT NULL DEFAULT '',
      recheck_due_at TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_drafts_project ON content_drafts(project_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS model_jobs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      job_kind TEXT NOT NULL,
      biz_run_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'running',
      message TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_project ON model_jobs(project_id, created_at DESC);
  `);
  try {
    db.exec(`ALTER TABLE project_profiles ADD COLUMN crm_site_id TEXT NOT NULL DEFAULT ''`);
  } catch {
    // column already exists
  }
  try {
    db.exec(`ALTER TABLE project_profiles ADD COLUMN gsc_property TEXT NOT NULL DEFAULT ''`);
  } catch {
    // column already exists
  }
  // GEO 监测样本扩展：完整回答、推荐、准确性、快照路径
  for (const sql of [
    `ALTER TABLE visibility_results ADD COLUMN recommended INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE visibility_results ADD COLUMN answer_full TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE visibility_results ADD COLUMN accuracy_note TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE visibility_results ADD COLUMN snapshot_path TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE visibility_results ADD COLUMN locale TEXT NOT NULL DEFAULT ''`,
  ]) {
    try {
      db.exec(sql);
    } catch {
      // column already exists
    }
  }
  sharedDb = db;
  return db;
}

export function closeDbForTest() {
  if (sharedDb) {
    sharedDb.close();
    sharedDb = null;
  }
}

function hydrateProfile(row, projectId) {
  if (!row) {
    return {
      projectId,
      projectName: '',
      brandName: '',
      brandAliases: [],
      siteUrl: '',
      siteKey: '',
      crmSiteId: '',
      gscProperty: '',
      industry: '',
      targetCountries: ['US'],
      coreProducts: [],
      certifications: [],
      verifiedFacts: [],
      competitors: [],
      scheduleHours: 0,
      lastScheduledAt: '',
      updatedAt: '',
    };
  }
  return {
    projectId: row.project_id,
    projectName: row.project_name,
    brandName: row.brand_name,
    brandAliases: parseJsonSafe(row.brand_aliases_json, []),
    siteUrl: row.site_url,
    siteKey: row.site_key,
    crmSiteId: row.crm_site_id || '',
    gscProperty: row.gsc_property || '',
    industry: row.industry,
    targetCountries: parseJsonSafe(row.target_countries_json, ['US']),
    coreProducts: parseJsonSafe(row.core_products_json, []),
    certifications: parseJsonSafe(row.certifications_json, []),
    verifiedFacts: parseJsonSafe(row.verified_facts_json, []),
    competitors: parseJsonSafe(row.competitors_json, []),
    scheduleHours: Number(row.schedule_hours || 0),
    lastScheduledAt: row.last_scheduled_at || '',
    updatedAt: row.updated_at,
  };
}

export function getProjectProfile(projectId) {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM project_profiles WHERE project_id = ?')
    .get(String(projectId));
  return hydrateProfile(row, String(projectId));
}

export function listScheduledProfiles() {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM project_profiles WHERE schedule_hours > 0')
    .all();
  return rows.map((r) => hydrateProfile(r, r.project_id));
}

export function saveProjectProfile(projectId, patch) {
  const current = getProjectProfile(projectId);
  const next = {
    ...current,
    ...patch,
    projectId: String(projectId),
    updatedAt: nowIso(),
  };
  const db = getDb();
  db.prepare(`
    INSERT INTO project_profiles (
      project_id, project_name, brand_name, brand_aliases_json, site_url, site_key, crm_site_id, gsc_property,
      industry, target_countries_json, core_products_json, certifications_json,
      verified_facts_json, competitors_json, schedule_hours, last_scheduled_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET
      project_name = excluded.project_name,
      brand_name = excluded.brand_name,
      brand_aliases_json = excluded.brand_aliases_json,
      site_url = excluded.site_url,
      site_key = excluded.site_key,
      crm_site_id = excluded.crm_site_id,
      gsc_property = excluded.gsc_property,
      industry = excluded.industry,
      target_countries_json = excluded.target_countries_json,
      core_products_json = excluded.core_products_json,
      certifications_json = excluded.certifications_json,
      verified_facts_json = excluded.verified_facts_json,
      competitors_json = excluded.competitors_json,
      schedule_hours = excluded.schedule_hours,
      last_scheduled_at = excluded.last_scheduled_at,
      updated_at = excluded.updated_at
  `).run(
    next.projectId,
    String(next.projectName || ''),
    String(next.brandName || ''),
    JSON.stringify(Array.isArray(next.brandAliases) ? next.brandAliases : []),
    String(next.siteUrl || ''),
    String(next.siteKey || ''),
    String(next.crmSiteId || ''),
    String(next.gscProperty || ''),
    String(next.industry || ''),
    JSON.stringify(Array.isArray(next.targetCountries) && next.targetCountries.length ? next.targetCountries : ['US']),
    JSON.stringify(Array.isArray(next.coreProducts) ? next.coreProducts : []),
    JSON.stringify(Array.isArray(next.certifications) ? next.certifications : []),
    JSON.stringify(Array.isArray(next.verifiedFacts) ? next.verifiedFacts : []),
    JSON.stringify(Array.isArray(next.competitors) ? next.competitors : []),
    Number(next.scheduleHours || 0),
    String(next.lastScheduledAt || ''),
    next.updatedAt
  );
  return getProjectProfile(projectId);
}

export function listTrackingPrompts(projectId) {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM tracking_prompts WHERE project_id = ? ORDER BY created_at DESC')
    .all(String(projectId));
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    promptText: r.prompt_text,
    persona: r.persona,
    stage: r.stage,
    country: r.country,
    tags: parseJsonSafe(r.tags_json, []),
    enabled: Boolean(r.enabled),
    latestScore: Number(r.latest_score || 0),
    latestMentioned: Boolean(r.latest_mentioned),
    lastCheckedAt: r.last_checked_at || '',
    createdAt: r.created_at,
  }));
}

export function addTrackingPrompts(projectId, items) {
  const db = getDb();
  const existing = new Set(
    listTrackingPrompts(projectId).map((p) => `${p.country}::${p.promptText.trim().toLowerCase()}`)
  );
  const insert = db.prepare(`
    INSERT INTO tracking_prompts (
      id, project_id, prompt_text, persona, stage, country, tags_json, enabled, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  let added = 0;
  for (const item of items) {
    const text = String(item?.promptText || item?.prompt || '').trim();
    if (!text) continue;
    const country = String(item?.country || 'US').trim().toUpperCase();
    const dedupKey = `${country}::${text.toLowerCase()}`;
    if (existing.has(dedupKey)) continue;
    existing.add(dedupKey);
    insert.run(
      randomUUID(),
      String(projectId),
      text,
      String(item?.persona || 'procurement'),
      String(item?.stage || 'comparison'),
      country,
      JSON.stringify(Array.isArray(item?.tags) ? item.tags : []),
      nowIso()
    );
    added += 1;
  }
  return { added, prompts: listTrackingPrompts(projectId) };
}

export function updateTrackingPrompt(id, patch) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM tracking_prompts WHERE id = ?').get(String(id));
  if (!row) return null;
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : row.enabled;
  const promptText = patch.promptText !== undefined ? String(patch.promptText).trim() : row.prompt_text;
  const persona = patch.persona !== undefined ? String(patch.persona) : row.persona;
  const stage = patch.stage !== undefined ? String(patch.stage) : row.stage;
  const country = patch.country !== undefined ? String(patch.country).toUpperCase() : row.country;
  db.prepare(`
    UPDATE tracking_prompts
    SET prompt_text = ?, persona = ?, stage = ?, country = ?, enabled = ?
    WHERE id = ?
  `).run(promptText, persona, stage, country, enabled, String(id));
  return listTrackingPrompts(row.project_id);
}

export function deleteTrackingPrompt(id) {
  const db = getDb();
  db.prepare('DELETE FROM tracking_prompts WHERE id = ?').run(String(id));
}

export function recordPromptCheckStats(promptId, score, mentioned) {
  const db = getDb();
  db.prepare(`
    UPDATE tracking_prompts
    SET latest_score = ?, latest_mentioned = ?, last_checked_at = ?
    WHERE id = ?
  `).run(Number(score || 0), mentioned ? 1 : 0, nowIso(), String(promptId));
}

export * from './db-records.mjs';

