/**
 * 本地持久化层扩展：可见性探测记录、技术审计快照、夺位内容草稿与后台业务模型任务表操作
 */
import { randomUUID } from 'node:crypto';
import { getDb } from './db.mjs';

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

export function createVisibilityRun(projectId, triggerType = 'manual', engines = []) {
  const db = getDb();
  const id = randomUUID();
  const createdAt = nowIso();
  db.prepare(`
    INSERT INTO visibility_runs (id, project_id, trigger_type, status, engines_json, created_at)
    VALUES (?, ?, ?, 'running', ?, ?)
  `).run(id, String(projectId), String(triggerType), JSON.stringify(engines), createdAt);
  return id;
}

export function insertVisibilityResult(item) {
  const db = getDb();
  const id = randomUUID();
  const fullAnswer = String(item.answerFull || item.answerExcerpt || '');
  db.prepare(`
    INSERT INTO visibility_results (
      id, run_id, project_id, prompt_id, prompt_text, engine, country,
      mentioned, rank_position, mention_count, sentiment, score,
      citations_json, competitor_hits_json, answer_excerpt, created_at,
      recommended, answer_full, accuracy_note, snapshot_path, locale
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(item.runId),
    String(item.projectId),
    String(item.promptId),
    String(item.promptText),
    String(item.engine),
    String(item.country || 'US'),
    item.mentioned ? 1 : 0,
    Number(item.rankPosition || 0),
    Number(item.mentionCount || 0),
    String(item.sentiment || 'neutral'),
    Number(item.score || 0),
    JSON.stringify(Array.isArray(item.citations) ? item.citations : []),
    JSON.stringify(Array.isArray(item.competitorHits) ? item.competitorHits : []),
    String(item.answerExcerpt || fullAnswer.slice(0, 900)),
    nowIso(),
    item.recommended ? 1 : 0,
    fullAnswer,
    String(item.accuracyNote || ''),
    String(item.snapshotPath || ''),
    String(item.locale || ''),
  );
  return id;
}

export function finishVisibilityRun(runId, status, avgScore, mentionRate, summary = {}) {
  const db = getDb();
  db.prepare(`
    UPDATE visibility_runs
    SET status = ?, avg_score = ?, mention_rate = ?, summary_json = ?, completed_at = ?
    WHERE id = ?
  `).run(
    String(status),
    Number(avgScore || 0),
    Number(mentionRate || 0),
    JSON.stringify(summary || {}),
    nowIso(),
    String(runId)
  );
}

export function listVisibilityRuns(projectId, limit = 15) {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM visibility_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(String(projectId), Number(limit));
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    triggerType: r.trigger_type,
    status: r.status,
    avgScore: Number(r.avg_score || 0),
    mentionRate: Number(r.mention_rate || 0),
    engines: parseJsonSafe(r.engines_json, []),
    summary: parseJsonSafe(r.summary_json, {}),
    createdAt: r.created_at,
    completedAt: r.completed_at,
  }));
}

export function listVisibilityResults(projectId, runId = '') {
  const db = getDb();
  const targetRunId =
    runId ||
    db
      .prepare('SELECT id FROM visibility_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(String(projectId))?.id ||
    '';
  if (!targetRunId) return [];
  const rows = db
    .prepare('SELECT * FROM visibility_results WHERE run_id = ? ORDER BY score ASC, created_at DESC')
    .all(String(targetRunId));
  return rows.map((r) => ({
    id: r.id,
    runId: r.run_id,
    projectId: r.project_id,
    promptId: r.prompt_id,
    promptText: r.prompt_text,
    engine: r.engine,
    country: r.country,
    mentioned: Boolean(r.mentioned),
    recommended: Boolean(r.recommended),
    rankPosition: Number(r.rank_position || 0),
    mentionCount: Number(r.mention_count || 0),
    sentiment: r.sentiment,
    score: Number(r.score || 0),
    citations: parseJsonSafe(r.citations_json, []),
    competitorHits: parseJsonSafe(r.competitor_hits_json, []),
    answerExcerpt: r.answer_excerpt,
    answerFull: r.answer_full || r.answer_excerpt || '',
    accuracyNote: r.accuracy_note || '',
    snapshotPath: r.snapshot_path || '',
    locale: r.locale || '',
    createdAt: r.created_at,
  }));
}

export function saveTechAudit(projectId, audit) {
  const db = getDb();
  const id = randomUUID();
  const createdAt = nowIso();
  db.prepare(`
    INSERT INTO tech_audits (id, project_id, site_url, total_score, dimensions_json, llms_txt, json_ld, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(projectId),
    String(audit.siteUrl || ''),
    Number(audit.totalScore || 0),
    JSON.stringify(Array.isArray(audit.dimensions) ? audit.dimensions : []),
    String(audit.llmsTxt || ''),
    String(audit.jsonLd || ''),
    createdAt
  );
  return getLatestTechAudit(projectId);
}

export function getLatestTechAudit(projectId) {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM tech_audits WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(String(projectId));
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id,
    siteUrl: row.site_url,
    totalScore: Number(row.total_score || 0),
    dimensions: parseJsonSafe(row.dimensions_json, []),
    llmsTxt: row.llms_txt,
    jsonLd: row.json_ld,
    createdAt: row.created_at,
  };
}

function hydrateDraft(r) {
  if (!r) return null;
  return {
    id: r.id,
    projectId: r.project_id,
    promptId: r.prompt_id,
    targetQuery: r.target_query,
    contentType: r.content_type,
    title: r.title,
    slug: r.slug,
    cmsCollection: r.cms_collection,
    blufSummary: r.bluf_summary,
    bodyMarkdown: r.body_markdown,
    faq: parseJsonSafe(r.faq_json, []),
    jsonLd: r.json_ld,
    gateScore: Number(r.gate_score || 0),
    gateReport: parseJsonSafe(r.gate_report_json, {}),
    status: r.status,
    bizRunId: r.biz_run_id,
    cmsEntityId: r.cms_entity_id,
    recheckDueAt: r.recheck_due_at,
    publishedAt: r.published_at,
    updatedAt: r.updated_at,
    createdAt: r.created_at,
  };
}

export function listContentDrafts(projectId) {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM content_drafts WHERE project_id = ? ORDER BY updated_at DESC')
    .all(String(projectId));
  return rows.map(hydrateDraft);
}

export function getContentDraft(id) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM content_drafts WHERE id = ?').get(String(id));
  return hydrateDraft(row);
}

export function upsertContentDraft(draft) {
  const db = getDb();
  const existing = draft.id ? getContentDraft(draft.id) : null;
  const id = existing ? existing.id : randomUUID();
  const now = nowIso();
  const merged = {
    projectId: String(draft.projectId || existing?.projectId || ''),
    promptId: String(draft.promptId ?? existing?.promptId ?? ''),
    targetQuery: String(draft.targetQuery ?? existing?.targetQuery ?? ''),
    contentType: String(draft.contentType ?? existing?.contentType ?? 'comparison_guide'),
    title: String(draft.title ?? existing?.title ?? 'Untitled GEO Article'),
    slug: String(draft.slug ?? existing?.slug ?? `geo-guide-${Date.now()}`),
    cmsCollection: String(draft.cmsCollection ?? existing?.cmsCollection ?? 'posts'),
    blufSummary: String(draft.blufSummary ?? existing?.blufSummary ?? ''),
    bodyMarkdown: String(draft.bodyMarkdown ?? existing?.bodyMarkdown ?? ''),
    faq: Array.isArray(draft.faq) ? draft.faq : existing?.faq || [],
    jsonLd: String(draft.jsonLd ?? existing?.jsonLd ?? ''),
    gateScore: Number(draft.gateScore ?? existing?.gateScore ?? 0),
    gateReport: draft.gateReport ?? existing?.gateReport ?? {},
    status: String(draft.status ?? existing?.status ?? 'draft'),
    bizRunId: String(draft.bizRunId ?? existing?.bizRunId ?? ''),
    cmsEntityId: String(draft.cmsEntityId ?? existing?.cmsEntityId ?? ''),
    recheckDueAt: String(draft.recheckDueAt ?? existing?.recheckDueAt ?? ''),
    publishedAt: String(draft.publishedAt ?? existing?.publishedAt ?? ''),
  };

  db.prepare(`
    INSERT INTO content_drafts (
      id, project_id, prompt_id, target_query, content_type, title, slug, cms_collection,
      bluf_summary, body_markdown, faq_json, json_ld, gate_score, gate_report_json,
      status, biz_run_id, cms_entity_id, recheck_due_at, published_at, updated_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      prompt_id = excluded.prompt_id,
      target_query = excluded.target_query,
      content_type = excluded.content_type,
      title = excluded.title,
      slug = excluded.slug,
      cms_collection = excluded.cms_collection,
      bluf_summary = excluded.bluf_summary,
      body_markdown = excluded.body_markdown,
      faq_json = excluded.faq_json,
      json_ld = excluded.json_ld,
      gate_score = excluded.gate_score,
      gate_report_json = excluded.gate_report_json,
      status = excluded.status,
      biz_run_id = excluded.biz_run_id,
      cms_entity_id = excluded.cms_entity_id,
      recheck_due_at = excluded.recheck_due_at,
      published_at = excluded.published_at,
      updated_at = excluded.updated_at
  `).run(
    id,
    merged.projectId,
    merged.promptId,
    merged.targetQuery,
    merged.contentType,
    merged.title,
    merged.slug,
    merged.cmsCollection,
    merged.blufSummary,
    merged.bodyMarkdown,
    JSON.stringify(merged.faq),
    merged.jsonLd,
    merged.gateScore,
    JSON.stringify(merged.gateReport),
    merged.status,
    merged.bizRunId,
    merged.cmsEntityId,
    merged.recheckDueAt,
    merged.publishedAt,
    now,
    existing ? existing.createdAt : now
  );
  return getContentDraft(id);
}

export function deleteContentDraft(id) {
  const db = getDb();
  db.prepare('DELETE FROM content_drafts WHERE id = ?').run(String(id));
}

export function listDueRecheckDrafts(nowIsoStr = nowIso()) {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM content_drafts WHERE status = 'published' AND recheck_due_at != '' AND recheck_due_at <= ?"
    )
    .all(String(nowIsoStr));
  return rows.map(hydrateDraft);
}

export function createModelJob(projectId, jobKind, bizRunId, message, payload = {}) {
  const db = getDb();
  const id = randomUUID();
  const now = nowIso();
  db.prepare(`
    INSERT INTO model_jobs (id, project_id, job_kind, biz_run_id, status, message, payload_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?)
  `).run(id, String(projectId), String(jobKind), String(bizRunId || ''), String(message || ''), JSON.stringify(payload), now, now);
  return getModelJob(id);
}

export function updateModelJob(id, patch) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM model_jobs WHERE id = ?').get(String(id));
  if (!row) return null;
  const status = patch.status ?? row.status;
  const message = patch.message ?? row.message;
  const bizRunId = patch.bizRunId ?? row.biz_run_id;
  const resultJson = patch.result !== undefined ? JSON.stringify(patch.result) : row.result_json;
  db.prepare(`
    UPDATE model_jobs SET status = ?, message = ?, biz_run_id = ?, result_json = ?, updated_at = ?
    WHERE id = ?
  `).run(String(status), String(message), String(bizRunId), resultJson, nowIso(), String(id));
  return getModelJob(id);
}

export function getModelJob(id) {
  const db = getDb();
  const r = db.prepare('SELECT * FROM model_jobs WHERE id = ?').get(String(id));
  if (!r) return null;
  return {
    id: r.id,
    projectId: r.project_id,
    jobKind: r.job_kind,
    bizRunId: r.biz_run_id,
    status: r.status,
    message: r.message,
    payload: parseJsonSafe(r.payload_json, {}),
    result: parseJsonSafe(r.result_json, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listModelJobs(projectId, limit = 12) {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM model_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(String(projectId), Number(limit));
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    jobKind: r.job_kind,
    bizRunId: r.biz_run_id,
    status: r.status,
    message: r.message,
    payload: parseJsonSafe(r.payload_json, {}),
    result: parseJsonSafe(r.result_json, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}
