/**
 * 按项目独立隔离的 SQLite v2 连接池与版本化建表迁移
 * 每个项目独立落盘于 home/projects/{safeProjectId}/geo.sqlite，彻底杜绝跨项目混库。
 */
import { DatabaseSync } from 'node:sqlite';
import { projectDbPath, sanitizeProjectId } from './paths.mjs';

const dbPool = new Map();
const CURRENT_SCHEMA_VERSION = 3;

export function nowIso() {
  return new Date().toISOString();
}

export function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function initSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      project_id TEXT NOT NULL,
      project_name TEXT NOT NULL DEFAULT '',
      brand_name TEXT NOT NULL DEFAULT '',
      brand_aliases_json TEXT NOT NULL DEFAULT '[]',
      brand_excludes_json TEXT NOT NULL DEFAULT '[]',
      site_url TEXT NOT NULL DEFAULT '',
      site_key TEXT NOT NULL DEFAULT '',
      crm_site_id TEXT NOT NULL DEFAULT '',
      gsc_property TEXT NOT NULL DEFAULT '',
      industry TEXT NOT NULL DEFAULT '',
      target_countries_json TEXT NOT NULL DEFAULT '["US"]',
      core_products_json TEXT NOT NULL DEFAULT '[]',
      certifications_json TEXT NOT NULL DEFAULT '[]',
      verified_facts_json TEXT NOT NULL DEFAULT '[]',
      forbidden_phrases_json TEXT NOT NULL DEFAULT '[]',
      competitors_json TEXT NOT NULL DEFAULT '[]',
      same_as_json TEXT NOT NULL DEFAULT '[]',
      schedule_hours INTEGER NOT NULL DEFAULT 0,
      last_scheduled_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS brand_entities (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      name TEXT NOT NULL,
      aliases_json TEXT NOT NULL DEFAULT '[]',
      domain TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      attributes_json TEXT NOT NULL DEFAULT '{}',
      same_as_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS atomic_facts (
      id TEXT PRIMARY KEY,
      entity_id TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general',
      attribute TEXT NOT NULL,
      value TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'manual',
      source_ref TEXT NOT NULL DEFAULT '',
      verified_at TEXT NOT NULL DEFAULT '',
      valid_until TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'verified',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prompt_topics (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      priority INTEGER NOT NULL DEFAULT 2,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_prompts (
      id TEXT PRIMARY KEY,
      topic_id TEXT NOT NULL DEFAULT '',
      prompt_text TEXT NOT NULL,
      wording_hash TEXT NOT NULL,
      persona TEXT NOT NULL DEFAULT 'procurement',
      stage TEXT NOT NULL DEFAULT 'comparison',
      intent_type TEXT NOT NULL DEFAULT 'sourcing',
      country TEXT NOT NULL DEFAULT 'US',
      language TEXT NOT NULL DEFAULT 'en',
      is_branded INTEGER NOT NULL DEFAULT 0,
      ai_search_volume INTEGER NOT NULL DEFAULT 0,
      mapped_page_url TEXT NOT NULL DEFAULT '',
      mapped_cms_id TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      archived_at TEXT NOT NULL DEFAULT '',
      latest_mention_rate INTEGER,
      latest_cited INTEGER NOT NULL DEFAULT 0,
      last_checked_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_prompts_hash ON tracking_prompts(wording_hash);

    CREATE TABLE IF NOT EXISTS owned_pages (
      url TEXT PRIMARY KEY,
      slug TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      collection TEXT NOT NULL DEFAULT '',
      cms_entity_id TEXT NOT NULL DEFAULT '',
      short_answer TEXT NOT NULL DEFAULT '',
      gsc_clicks INTEGER NOT NULL DEFAULT 0,
      gsc_impressions INTEGER NOT NULL DEFAULT 0,
      gsc_position REAL NOT NULL DEFAULT 0,
      ai_cited_count INTEGER NOT NULL DEFAULT 0,
      audit_score INTEGER,
      synced_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monitor_runs (
      id TEXT PRIMARY KEY,
      trigger_type TEXT NOT NULL DEFAULT 'manual',
      status TEXT NOT NULL DEFAULT 'running',
      channels_json TEXT NOT NULL DEFAULT '[]',
      prompt_count INTEGER NOT NULL DEFAULT 0,
      valid_sample_count INTEGER NOT NULL DEFAULT 0,
      error_sample_count INTEGER NOT NULL DEFAULT 0,
      mention_rate INTEGER,
      recommended_rate INTEGER,
      citation_rate INTEGER,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      actual_cost_usd REAL NOT NULL DEFAULT 0,
      summary_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      completed_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_runs_created ON monitor_runs(created_at DESC);

    CREATE TABLE IF NOT EXISTS monitor_samples (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      prompt_id TEXT NOT NULL,
      prompt_text TEXT NOT NULL,
      topic_id TEXT NOT NULL DEFAULT '',
      channel_type TEXT NOT NULL,
      engine TEXT NOT NULL,
      model_name TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'US',
      language TEXT NOT NULL DEFAULT 'en',
      status TEXT NOT NULL DEFAULT 'ok',
      error_message TEXT NOT NULL DEFAULT '',
      mentioned INTEGER NOT NULL DEFAULT 0,
      recommended INTEGER NOT NULL DEFAULT 0,
      cited_own_site INTEGER NOT NULL DEFAULT 0,
      cited_own_urls_json TEXT NOT NULL DEFAULT '[]',
      rank_position INTEGER NOT NULL DEFAULT 0,
      mention_count INTEGER NOT NULL DEFAULT 0,
      accuracy_status TEXT NOT NULL DEFAULT 'unverified',
      accuracy_notes TEXT NOT NULL DEFAULT '',
      sentiment TEXT NOT NULL DEFAULT 'neutral',
      citations_json TEXT NOT NULL DEFAULT '[]',
      competitor_hits_json TEXT NOT NULL DEFAULT '[]',
      fan_out_queries_json TEXT NOT NULL DEFAULT '[]',
      answer_excerpt TEXT NOT NULL DEFAULT '',
      snapshot_path TEXT NOT NULL DEFAULT '',
      cost_usd REAL NOT NULL DEFAULT 0,
      manual_override_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_samples_run ON monitor_samples(run_id);
    CREATE INDEX IF NOT EXISTS idx_samples_prompt ON monitor_samples(prompt_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS citation_sources (
      domain TEXT PRIMARY KEY,
      source_type TEXT NOT NULL DEFAULT 'editorial_media',
      sample_urls_json TEXT NOT NULL DEFAULT '[]',
      citation_count INTEGER NOT NULL DEFAULT 0,
      lists_own INTEGER NOT NULL DEFAULT 0,
      competitors_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS authority_work_orders (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      target_domain TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      action_brief TEXT NOT NULL DEFAULT '',
      priority INTEGER NOT NULL DEFAULT 2,
      status TEXT NOT NULL DEFAULT 'pending',
      live_url TEXT NOT NULL DEFAULT '',
      evidence_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tech_audits (
      id TEXT PRIMARY KEY,
      site_url TEXT NOT NULL,
      total_score INTEGER NOT NULL DEFAULT 0,
      dimensions_json TEXT NOT NULL DEFAULT '[]',
      pages_json TEXT NOT NULL DEFAULT '[]',
      bot_matrix_json TEXT NOT NULL DEFAULT '[]',
      llms_txt TEXT NOT NULL DEFAULT '',
      json_ld TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content_drafts (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'create',
      prompt_id TEXT NOT NULL DEFAULT '',
      target_query TEXT NOT NULL DEFAULT '',
      content_type TEXT NOT NULL DEFAULT 'comparison_guide',
      title TEXT NOT NULL,
      slug TEXT NOT NULL,
      cms_collection TEXT NOT NULL DEFAULT 'article',
      target_cms_entity_id TEXT NOT NULL DEFAULT '',
      bluf_summary TEXT NOT NULL DEFAULT '',
      body_markdown TEXT NOT NULL DEFAULT '',
      faq_json TEXT NOT NULL DEFAULT '[]',
      json_ld TEXT NOT NULL DEFAULT '',
      fact_refs_json TEXT NOT NULL DEFAULT '[]',
      gate_score INTEGER NOT NULL DEFAULT 0,
      gate_report_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'draft',
      biz_run_id TEXT NOT NULL DEFAULT '',
      cms_entity_id TEXT NOT NULL DEFAULT '',
      baseline_mention_rate INTEGER,
      recheck_due_at TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seo_snapshot (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      gsc_property TEXT NOT NULL DEFAULT '',
      queries_json TEXT NOT NULL DEFAULT '[]',
      pages_json TEXT NOT NULL DEFAULT '[]',
      volumes_json TEXT NOT NULL DEFAULT '[]',
      ai_referrals_json TEXT NOT NULL DEFAULT '{}',
      errors_json TEXT NOT NULL DEFAULT '[]',
      fetched_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS model_jobs (
      id TEXT PRIMARY KEY,
      job_kind TEXT NOT NULL,
      model_id TEXT NOT NULL DEFAULT '',
      biz_run_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'running',
      message TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS deliverable_reports (
      id TEXT PRIMARY KEY,
      report_type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      html_path TEXT NOT NULL DEFAULT '',
      md_path TEXT NOT NULL DEFAULT '',
      artifact_mode TEXT NOT NULL DEFAULT 'local_only',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS aeo_tasks (
      id TEXT PRIMARY KEY,
      brand_name TEXT NOT NULL DEFAULT '',
      site_url TEXT NOT NULL DEFAULT '',
      competitors_json TEXT NOT NULL DEFAULT '[]',
      region TEXT NOT NULL DEFAULT 'domestic',
      models_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  db.prepare(
    `INSERT INTO schema_meta (key, value) VALUES ('version', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(CURRENT_SCHEMA_VERSION));
}

export function getProjectDb(projectId) {
  const key = sanitizeProjectId(projectId);
  if (dbPool.has(key)) return dbPool.get(key);
  const db = new DatabaseSync(projectDbPath(key));
  initSchema(db);
  dbPool.set(key, db);
  return db;
}

export function closeProjectDb(projectId) {
  const key = sanitizeProjectId(projectId);
  const db = dbPool.get(key);
  if (db) {
    db.close();
    dbPool.delete(key);
  }
}

export function closeAllDbsForTest() {
  for (const db of dbPool.values()) {
    try {
      db.close();
    } catch {
      // ignore close errors
    }
  }
  dbPool.clear();
}
