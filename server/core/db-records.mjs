/**
 * 监测记录、官网页面资产、外部权威工单、内容草稿、技术审计与交付报告持久化
 */
import { randomUUID } from 'node:crypto';
import { existsSync, unlinkSync } from 'node:fs';
import { getProjectDb, nowIso, parseJsonSafe } from './db.mjs';

/* ---------- 官网现网页面资产（CMS + GSC 同步） ---------- */

export function listOwnedPages(projectId) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM owned_pages ORDER BY ai_cited_count DESC, gsc_impressions DESC')
    .all()
    .map((r) => ({
      url: r.url,
      slug: r.slug,
      title: r.title,
      collection: r.collection,
      cmsEntityId: r.cms_entity_id,
      shortAnswer: r.short_answer,
      gscClicks: Number(r.gsc_clicks || 0),
      gscImpressions: Number(r.gsc_impressions || 0),
      gscPosition: Number(r.gsc_position || 0),
      aiCitedCount: Number(r.ai_cited_count || 0),
      auditScore: r.audit_score == null ? null : Number(r.audit_score),
      syncedAt: r.synced_at,
    }));
}

export function upsertOwnedPages(projectId, pages) {
  const db = getProjectDb(projectId);
  const stmt = db.prepare(`
    INSERT INTO owned_pages (
      url, slug, title, collection, cms_entity_id, short_answer,
      gsc_clicks, gsc_impressions, gsc_position, ai_cited_count, audit_score, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET
      slug = CASE WHEN excluded.slug != '' THEN excluded.slug ELSE owned_pages.slug END,
      title = CASE WHEN excluded.title != '' THEN excluded.title ELSE owned_pages.title END,
      collection = CASE WHEN excluded.collection != '' THEN excluded.collection ELSE owned_pages.collection END,
      cms_entity_id = CASE WHEN excluded.cms_entity_id != '' THEN excluded.cms_entity_id ELSE owned_pages.cms_entity_id END,
      short_answer = CASE WHEN excluded.short_answer != '' THEN excluded.short_answer ELSE owned_pages.short_answer END,
      gsc_clicks = CASE WHEN excluded.gsc_clicks > 0 THEN excluded.gsc_clicks ELSE owned_pages.gsc_clicks END,
      gsc_impressions = CASE WHEN excluded.gsc_impressions > 0 THEN excluded.gsc_impressions ELSE owned_pages.gsc_impressions END,
      gsc_position = CASE WHEN excluded.gsc_position > 0 THEN excluded.gsc_position ELSE owned_pages.gsc_position END,
      ai_cited_count = CASE WHEN excluded.ai_cited_count > 0 THEN excluded.ai_cited_count ELSE owned_pages.ai_cited_count END,
      audit_score = COALESCE(excluded.audit_score, owned_pages.audit_score),
      synced_at = excluded.synced_at
  `);
  const ts = nowIso();
  for (const p of pages || []) {
    if (!p?.url) continue;
    stmt.run(
      String(p.url).trim(),
      String(p.slug || ''),
      String(p.title || ''),
      String(p.collection || ''),
      String(p.cmsEntityId || ''),
      String(p.shortAnswer || ''),
      Number(p.gscClicks || 0),
      Number(p.gscImpressions || 0),
      Number(p.gscPosition || 0),
      Number(p.aiCitedCount || 0),
      p.auditScore == null ? null : Number(p.auditScore),
      ts
    );
  }
  return listOwnedPages(projectId);
}

/* ---------- AI 监测批次与样本 ---------- */

export function createMonitorRun(projectId, { triggerType = 'manual', channels = [], promptCount = 0, estimatedCostUsd = 0 }) {
  const id = randomUUID();
  getProjectDb(projectId).prepare(`
    INSERT INTO monitor_runs (id, trigger_type, status, channels_json, prompt_count, estimated_cost_usd, created_at)
    VALUES (?, ?, 'running', ?, ?, ?, ?)
  `).run(id, triggerType, JSON.stringify(channels), Number(promptCount || 0), Number(estimatedCostUsd || 0), nowIso());
  return id;
}

export function finishMonitorRun(projectId, runId, patch) {
  getProjectDb(projectId).prepare(`
    UPDATE monitor_runs SET
      status = ?, valid_sample_count = ?, error_sample_count = ?,
      mention_rate = ?, recommended_rate = ?, citation_rate = ?,
      actual_cost_usd = ?, summary_json = ?, completed_at = ?
    WHERE id = ?
  `).run(
    String(patch.status || 'completed'),
    Number(patch.validSampleCount || 0),
    Number(patch.errorSampleCount || 0),
    patch.mentionRate == null ? null : Number(patch.mentionRate),
    patch.recommendedRate == null ? null : Number(patch.recommendedRate),
    patch.citationRate == null ? null : Number(patch.citationRate),
    Number(patch.actualCostUsd || 0),
    JSON.stringify(patch.summary || {}),
    nowIso(),
    String(runId)
  );
}

export function listMonitorRuns(projectId, limit = 20) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM monitor_runs ORDER BY created_at DESC LIMIT ?')
    .all(limit)
    .map((r) => ({
      id: r.id,
      projectId: String(projectId),
      triggerType: r.trigger_type,
      status: r.status,
      channels: parseJsonSafe(r.channels_json, []),
      promptCount: Number(r.prompt_count || 0),
      validSampleCount: Number(r.valid_sample_count || 0),
      errorSampleCount: Number(r.error_sample_count || 0),
      mentionRate: r.mention_rate == null ? null : Number(r.mention_rate),
      recommendedRate: r.recommended_rate == null ? null : Number(r.recommended_rate),
      citationRate: r.citation_rate == null ? null : Number(r.citation_rate),
      estimatedCostUsd: Number(r.estimated_cost_usd || 0),
      actualCostUsd: Number(r.actual_cost_usd || 0),
      summary: parseJsonSafe(r.summary_json, {}),
      createdAt: r.created_at,
      completedAt: r.completed_at || '',
    }));
}

export function insertMonitorSample(projectId, item) {
  const id = String(item.id || randomUUID());
  getProjectDb(projectId).prepare(`
    INSERT INTO monitor_samples (
      id, run_id, prompt_id, prompt_text, topic_id, channel_type, engine, model_name,
      country, language, status, error_message, mentioned, recommended, cited_own_site,
      cited_own_urls_json, rank_position, mention_count, accuracy_status, accuracy_notes,
      sentiment, citations_json, competitor_hits_json, fan_out_queries_json,
      answer_excerpt, snapshot_path, cost_usd, manual_override_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(item.runId),
    String(item.promptId || ''),
    String(item.promptText || ''),
    String(item.topicId || ''),
    String(item.channelType || 'grounded_api'),
    String(item.engine || ''),
    String(item.modelName || ''),
    String(item.country || 'US'),
    String(item.language || 'en'),
    String(item.status || 'ok'),
    String(item.errorMessage || ''),
    item.mentioned ? 1 : 0,
    item.recommended ? 1 : 0,
    item.citedOwnSite ? 1 : 0,
    JSON.stringify(item.citedOwnUrls || []),
    Number(item.rankPosition || 0),
    Number(item.mentionCount || 0),
    String(item.accuracyStatus || 'unverified'),
    String(item.accuracyNotes || ''),
    String(item.sentiment || 'neutral'),
    JSON.stringify(item.citations || []),
    JSON.stringify(item.competitorHits || []),
    JSON.stringify(item.fanOutQueries || []),
    String(item.answerExcerpt || ''),
    String(item.snapshotPath || ''),
    Number(item.costUsd || 0),
    JSON.stringify(item.manualOverride || {}),
    nowIso()
  );
  return id;
}

function hydrateSample(r, projectId) {
  const override = parseJsonSafe(r.manual_override_json, {});
  return {
    id: r.id,
    runId: r.run_id,
    projectId: String(projectId),
    promptId: r.prompt_id,
    promptText: r.prompt_text,
    topicId: r.topic_id || '',
    channelType: r.channel_type,
    engine: r.engine,
    modelName: r.model_name,
    country: r.country,
    language: r.language,
    status: r.status,
    errorMessage: r.error_message || '',
    mentioned: override.mentioned !== undefined ? Boolean(override.mentioned) : Boolean(r.mentioned),
    recommended: override.recommended !== undefined ? Boolean(override.recommended) : Boolean(r.recommended),
    citedOwnSite: Boolean(r.cited_own_site),
    citedOwnUrls: parseJsonSafe(r.cited_own_urls_json, []),
    rankPosition: override.rankPosition !== undefined ? Number(override.rankPosition) : Number(r.rank_position || 0),
    mentionCount: Number(r.mention_count || 0),
    accuracyStatus: override.accuracyStatus || r.accuracy_status || 'unverified',
    accuracyNotes: override.accuracyNotes ?? r.accuracy_notes ?? '',
    sentiment: r.sentiment || 'neutral',
    citations: parseJsonSafe(r.citations_json, []),
    competitorHits: parseJsonSafe(r.competitor_hits_json, []),
    fanOutQueries: parseJsonSafe(r.fan_out_queries_json, []),
    answerExcerpt: r.answer_excerpt,
    snapshotPath: r.snapshot_path,
    costUsd: Number(r.cost_usd || 0),
    manualOverride: override,
    createdAt: r.created_at,
  };
}

export function listMonitorSamples(projectId, runId = '', limit = 300) {
  const db = getProjectDb(projectId);
  const rows = runId
    ? db.prepare('SELECT * FROM monitor_samples WHERE run_id = ? ORDER BY created_at DESC LIMIT ?').all(String(runId), limit)
    : db.prepare('SELECT * FROM monitor_samples ORDER BY created_at DESC LIMIT ?').all(limit);
  return rows.map((r) => hydrateSample(r, projectId));
}

export function overrideMonitorSample(projectId, sampleId, overridePatch) {
  const db = getProjectDb(projectId);
  const row = db.prepare('SELECT * FROM monitor_samples WHERE id = ?').get(String(sampleId));
  if (!row) throw new Error(`未找到监测样本：${sampleId}`);
  const merged = { ...parseJsonSafe(row.manual_override_json, {}), ...overridePatch, overriddenAt: nowIso() };
  db.prepare('UPDATE monitor_samples SET manual_override_json = ? WHERE id = ?').run(JSON.stringify(merged), String(sampleId));
  return hydrateSample(db.prepare('SELECT * FROM monitor_samples WHERE id = ?').get(String(sampleId)), projectId);
}

/* ---------- 外部引用信源与人工曝光工单 ---------- */

export function listCitationSources(projectId) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM citation_sources ORDER BY citation_count DESC LIMIT 100')
    .all()
    .map((r) => ({
      domain: r.domain,
      sourceType: r.source_type,
      sampleUrls: parseJsonSafe(r.sample_urls_json, []),
      citationCount: Number(r.citation_count || 0),
      listsOwn: Boolean(r.lists_own),
      competitors: parseJsonSafe(r.competitors_json, []),
      notes: r.notes || '',
      updatedAt: r.updated_at,
    }));
}

export function replaceCitationSources(projectId, sources) {
  const db = getProjectDb(projectId);
  const ts = nowIso();
  const stmt = db.prepare(`
    INSERT INTO citation_sources (domain, source_type, sample_urls_json, citation_count, lists_own, competitors_json, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(domain) DO UPDATE SET
      source_type = excluded.source_type,
      sample_urls_json = excluded.sample_urls_json,
      citation_count = excluded.citation_count,
      lists_own = excluded.lists_own,
      competitors_json = excluded.competitors_json,
      notes = CASE WHEN excluded.notes != '' THEN excluded.notes ELSE citation_sources.notes END,
      updated_at = excluded.updated_at
  `);
  for (const s of sources || []) {
    if (!s?.domain) continue;
    stmt.run(
      String(s.domain).toLowerCase(),
      String(s.sourceType || 'editorial_media'),
      JSON.stringify((s.sampleUrls || []).slice(0, 8)),
      Number(s.citationCount || 0),
      s.listsOwn ? 1 : 0,
      JSON.stringify((s.competitors || []).slice(0, 10)),
      String(s.notes || ''),
      ts
    );
  }
  return listCitationSources(projectId);
}

export function listAuthorityWorkOrders(projectId) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM authority_work_orders ORDER BY priority ASC, updated_at DESC')
    .all()
    .map((r) => ({
      id: r.id,
      channel: r.channel,
      targetDomain: r.target_domain,
      targetUrl: r.target_url,
      title: r.title,
      actionBrief: r.action_brief,
      priority: Number(r.priority || 2),
      status: r.status,
      liveUrl: r.live_url || '',
      evidenceNote: r.evidence_note || '',
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
}

export function upsertAuthorityWorkOrder(projectId, order) {
  const id = String(order.id || randomUUID());
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO authority_work_orders (
      id, channel, target_domain, target_url, title, action_brief, priority, status, live_url, evidence_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      channel = excluded.channel, target_domain = excluded.target_domain, target_url = excluded.target_url,
      title = excluded.title, action_brief = excluded.action_brief, priority = excluded.priority,
      status = excluded.status, live_url = excluded.live_url, evidence_note = excluded.evidence_note,
      updated_at = excluded.updated_at
  `).run(
    id,
    String(order.channel || 'list_review'),
    String(order.targetDomain || ''),
    String(order.targetUrl || ''),
    String(order.title || '').trim(),
    String(order.actionBrief || ''),
    Number(order.priority || 2),
    String(order.status || 'pending'),
    String(order.liveUrl || ''),
    String(order.evidenceNote || ''),
    String(order.createdAt || ts),
    ts
  );
  return listAuthorityWorkOrders(projectId);
}

export function deleteAuthorityWorkOrder(projectId, id) {
  getProjectDb(projectId).prepare('DELETE FROM authority_work_orders WHERE id = ?').run(String(id));
}

/* ---------- 技术审计、内容草稿、SEO 快照、任务与交付报告 ---------- */

export function saveTechAudit(projectId, audit) {
  const id = randomUUID();
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO tech_audits (id, site_url, total_score, dimensions_json, pages_json, bot_matrix_json, llms_txt, json_ld, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(audit.siteUrl || ''),
    Number(audit.totalScore || 0),
    JSON.stringify(audit.dimensions || []),
    JSON.stringify(audit.pages || []),
    JSON.stringify(audit.botMatrix || []),
    String(audit.llmsTxt || ''),
    String(audit.jsonLd || ''),
    ts
  );
  return getLatestTechAudit(projectId);
}

export function getLatestTechAudit(projectId) {
  const r = getProjectDb(projectId).prepare('SELECT * FROM tech_audits ORDER BY created_at DESC LIMIT 1').get();
  if (!r) return null;
  return {
    id: r.id,
    projectId: String(projectId),
    siteUrl: r.site_url,
    totalScore: Number(r.total_score || 0),
    dimensions: parseJsonSafe(r.dimensions_json, []),
    pages: parseJsonSafe(r.pages_json, []),
    botMatrix: parseJsonSafe(r.bot_matrix_json, []),
    llmsTxt: r.llms_txt,
    jsonLd: r.json_ld,
    createdAt: r.created_at,
  };
}

export function listContentDrafts(projectId) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM content_drafts ORDER BY updated_at DESC')
    .all()
    .map((r) => ({
      id: r.id,
      projectId: String(projectId),
      mode: r.mode || 'create',
      promptId: r.prompt_id || '',
      targetQuery: r.target_query || '',
      contentType: r.content_type || 'comparison_guide',
      title: r.title,
      slug: r.slug,
      cmsCollection: r.cms_collection || 'article',
      targetCmsEntityId: r.target_cms_entity_id || '',
      blufSummary: r.bluf_summary || '',
      bodyMarkdown: r.body_markdown || '',
      faq: parseJsonSafe(r.faq_json, []),
      jsonLd: r.json_ld || '',
      factRefs: parseJsonSafe(r.fact_refs_json, []),
      gateScore: Number(r.gate_score || 0),
      gateReport: parseJsonSafe(r.gate_report_json, {}),
      status: r.status || 'draft',
      bizRunId: r.biz_run_id || '',
      cmsEntityId: r.cms_entity_id || '',
      baselineMentionRate: r.baseline_mention_rate == null ? null : Number(r.baseline_mention_rate),
      recheckDueAt: r.recheck_due_at || '',
      publishedAt: r.published_at || '',
      updatedAt: r.updated_at,
      createdAt: r.created_at,
    }));
}

export function getContentDraft(projectId, id) {
  return listContentDrafts(projectId).find((d) => d.id === String(id)) || null;
}

export function upsertContentDraft(projectId, draft) {
  const id = String(draft.id || randomUUID());
  const cur = getContentDraft(projectId, id);
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO content_drafts (
      id, mode, prompt_id, target_query, content_type, title, slug, cms_collection, target_cms_entity_id,
      bluf_summary, body_markdown, faq_json, json_ld, fact_refs_json, gate_score, gate_report_json,
      status, biz_run_id, cms_entity_id, baseline_mention_rate, recheck_due_at, published_at, updated_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      mode = excluded.mode, prompt_id = excluded.prompt_id, target_query = excluded.target_query,
      content_type = excluded.content_type, title = excluded.title, slug = excluded.slug,
      cms_collection = excluded.cms_collection, target_cms_entity_id = excluded.target_cms_entity_id,
      bluf_summary = excluded.bluf_summary, body_markdown = excluded.body_markdown, faq_json = excluded.faq_json,
      json_ld = excluded.json_ld, fact_refs_json = excluded.fact_refs_json, gate_score = excluded.gate_score,
      gate_report_json = excluded.gate_report_json, status = excluded.status, biz_run_id = excluded.biz_run_id,
      cms_entity_id = excluded.cms_entity_id, baseline_mention_rate = excluded.baseline_mention_rate,
      recheck_due_at = excluded.recheck_due_at, published_at = excluded.published_at, updated_at = excluded.updated_at
  `).run(
    id,
    String(draft.mode ?? cur?.mode ?? 'create'),
    String(draft.promptId ?? cur?.promptId ?? ''),
    String(draft.targetQuery ?? cur?.targetQuery ?? ''),
    String(draft.contentType ?? cur?.contentType ?? 'comparison_guide'),
    String(draft.title ?? cur?.title ?? 'Untitled Draft'),
    String(draft.slug ?? cur?.slug ?? `geo-${Date.now()}`),
    String(draft.cmsCollection ?? cur?.cmsCollection ?? 'article'),
    String(draft.targetCmsEntityId ?? cur?.targetCmsEntityId ?? ''),
    String(draft.blufSummary ?? cur?.blufSummary ?? ''),
    String(draft.bodyMarkdown ?? cur?.bodyMarkdown ?? ''),
    JSON.stringify(draft.faq ?? cur?.faq ?? []),
    String(draft.jsonLd ?? cur?.jsonLd ?? ''),
    JSON.stringify(draft.factRefs ?? cur?.factRefs ?? []),
    Number(draft.gateScore ?? cur?.gateScore ?? 0),
    JSON.stringify(draft.gateReport ?? cur?.gateReport ?? {}),
    String(draft.status ?? cur?.status ?? 'draft'),
    String(draft.bizRunId ?? cur?.bizRunId ?? ''),
    String(draft.cmsEntityId ?? cur?.cmsEntityId ?? ''),
    draft.baselineMentionRate ?? cur?.baselineMentionRate ?? null,
    String(draft.recheckDueAt ?? cur?.recheckDueAt ?? ''),
    String(draft.publishedAt ?? cur?.publishedAt ?? ''),
    ts,
    cur?.createdAt || ts
  );
  return getContentDraft(projectId, id);
}

export function deleteContentDraft(projectId, id) {
  getProjectDb(projectId).prepare('DELETE FROM content_drafts WHERE id = ?').run(String(id));
}

export function listDueRecheckDrafts(projectId, cutoffIso = nowIso()) {
  return listContentDrafts(projectId).filter(
    (d) => d.status === 'published' && d.recheckDueAt && d.recheckDueAt <= cutoffIso
  );
}

export function getSeoSnapshot(projectId) {
  const r = getProjectDb(projectId).prepare('SELECT * FROM seo_snapshot WHERE id = 1').get();
  if (!r) {
    return { projectId: String(projectId), gscProperty: '', queries: [], pages: [], volumes: [], aiReferrals: {}, errors: [], fetchedAt: '' };
  }
  return {
    projectId: String(projectId),
    gscProperty: r.gsc_property || '',
    queries: parseJsonSafe(r.queries_json, []),
    pages: parseJsonSafe(r.pages_json, []),
    volumes: parseJsonSafe(r.volumes_json, []),
    aiReferrals: parseJsonSafe(r.ai_referrals_json, {}),
    errors: parseJsonSafe(r.errors_json, []),
    fetchedAt: r.fetched_at || '',
  };
}

export function saveSeoSnapshot(projectId, snap) {
  getProjectDb(projectId).prepare(`
    INSERT INTO seo_snapshot (id, gsc_property, queries_json, pages_json, volumes_json, ai_referrals_json, errors_json, fetched_at)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      gsc_property = excluded.gsc_property, queries_json = excluded.queries_json, pages_json = excluded.pages_json,
      volumes_json = excluded.volumes_json, ai_referrals_json = excluded.ai_referrals_json,
      errors_json = excluded.errors_json, fetched_at = excluded.fetched_at
  `).run(
    String(snap.gscProperty || ''),
    JSON.stringify(snap.queries || []),
    JSON.stringify(snap.pages || []),
    JSON.stringify(snap.volumes || []),
    JSON.stringify(snap.aiReferrals || {}),
    JSON.stringify(snap.errors || []),
    String(snap.fetchedAt || nowIso())
  );
  return getSeoSnapshot(projectId);
}

export function createModelJob(projectId, jobKind, modelId, bizRunId, message, payload = {}) {
  const id = randomUUID();
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO model_jobs (id, job_kind, model_id, biz_run_id, status, message, payload_json, result_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'running', ?, ?, '{}', ?, ?)
  `).run(id, String(jobKind), String(modelId || ''), String(bizRunId || ''), String(message || ''), JSON.stringify(payload), ts, ts);
  return listModelJobs(projectId, 1)[0];
}

export function updateModelJob(projectId, id, patch) {
  const db = getProjectDb(projectId);
  const r = db.prepare('SELECT * FROM model_jobs WHERE id = ?').get(String(id));
  if (!r) return null;
  db.prepare('UPDATE model_jobs SET status = ?, message = ?, result_json = ?, updated_at = ? WHERE id = ?').run(
    String(patch.status ?? r.status),
    String(patch.message ?? r.message),
    JSON.stringify(patch.result ?? parseJsonSafe(r.result_json, {})),
    nowIso(),
    String(id)
  );
  return db.prepare('SELECT * FROM model_jobs WHERE id = ?').get(String(id));
}

export function listModelJobs(projectId, limit = 12) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM model_jobs ORDER BY created_at DESC LIMIT ?')
    .all(limit)
    .map((r) => ({
      id: r.id,
      projectId: String(projectId),
      jobKind: r.job_kind,
      modelId: r.model_id || '',
      bizRunId: r.biz_run_id || '',
      status: r.status,
      message: r.message,
      payload: parseJsonSafe(r.payload_json, {}),
      result: parseJsonSafe(r.result_json, {}),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
}

export function saveDeliverableReport(projectId, report) {
  const id = String(report.id || randomUUID());
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO deliverable_reports (id, report_type, title, summary, payload_json, html_path, md_path, artifact_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(report.reportType || 'diagnosis'),
    String(report.title || ''),
    String(report.summary || ''),
    JSON.stringify(report.payload || {}),
    String(report.htmlPath || ''),
    String(report.mdPath || ''),
    String(report.artifactMode || 'local_only'),
    ts
  );
  return listDeliverableReports(projectId, 1)[0];
}

export function listDeliverableReports(projectId, limit = 20) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM deliverable_reports ORDER BY created_at DESC LIMIT ?')
    .all(limit)
    .map((r) => ({
      id: r.id,
      reportType: r.report_type,
      title: r.title,
      summary: r.summary,
      payload: parseJsonSafe(r.payload_json, {}),
      htmlPath: r.html_path || '',
      mdPath: r.md_path || '',
      artifactMode: r.artifact_mode || 'local_only',
      createdAt: r.created_at,
    }));
}

/**
 * 删除指定交付/诊断报告记录，并同步清理落盘的 HTML/MD 文件
 */
export function deleteDeliverableReport(projectId, id) {
  const db = getProjectDb(projectId);
  const row = db.prepare('SELECT html_path, md_path FROM deliverable_reports WHERE id = ?').get(String(id));
  if (!row) return { deleted: false };
  for (const filePath of [row.html_path, row.md_path]) {
    if (filePath && existsSync(filePath)) {
      try {
        unlinkSync(filePath);
      } catch {
        // 文件被占用或已移除时忽略
      }
    }
  }
  db.prepare('DELETE FROM deliverable_reports WHERE id = ?').run(String(id));
  return { deleted: true };
}

/* ---------- AEO 评测任务 ---------- */

function hydrateAeoTask(r) {
  return {
    id: r.id,
    brandName: r.brand_name || '',
    siteUrl: r.site_url || '',
    competitors: parseJsonSafe(r.competitors_json, []),
    region: r.region === 'international' ? 'international' : 'domestic',
    models: parseJsonSafe(r.models_json, []),
    status: r.status || 'draft',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listAeoTasks(projectId, limit = 100) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM aeo_tasks ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Number(limit) || 100))
    .map(hydrateAeoTask);
}

export function getAeoTask(projectId, id) {
  const row = getProjectDb(projectId).prepare('SELECT * FROM aeo_tasks WHERE id = ?').get(String(id));
  return row ? hydrateAeoTask(row) : null;
}

export function upsertAeoTask(projectId, task = {}) {
  const db = getProjectDb(projectId);
  const id = String(task.id || randomUUID());
  const existing = db.prepare('SELECT * FROM aeo_tasks WHERE id = ?').get(id);
  const ts = nowIso();
  const brandName = String(task.brandName || existing?.brand_name || '').trim();
  const siteUrl = String(task.siteUrl || existing?.site_url || '').trim();
  const competitors = Array.isArray(task.competitors)
    ? task.competitors
        .map((c) => ({
          name: String(c?.name || '').trim(),
          url: String(c?.url || '').trim(),
        }))
        .filter((c) => c.name || c.url)
        .slice(0, 30)
    : parseJsonSafe(existing?.competitors_json, []);
  const region = task.region === 'international' || task.region === 'domestic'
    ? task.region
    : existing?.region === 'international'
      ? 'international'
      : 'domestic';
  const models = Array.isArray(task.models)
    ? task.models.map((m) => String(m || '').trim()).filter(Boolean).slice(0, 20)
    : parseJsonSafe(existing?.models_json, []);
  const status = String(task.status || existing?.status || 'draft').trim() || 'draft';
  const createdAt = existing?.created_at || ts;

  db.prepare(`
    INSERT INTO aeo_tasks (
      id, brand_name, site_url, competitors_json, region, models_json, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      brand_name = excluded.brand_name,
      site_url = excluded.site_url,
      competitors_json = excluded.competitors_json,
      region = excluded.region,
      models_json = excluded.models_json,
      status = excluded.status,
      updated_at = excluded.updated_at
  `).run(
    id,
    brandName,
    siteUrl,
    JSON.stringify(competitors),
    region,
    JSON.stringify(models),
    status,
    createdAt,
    ts
  );

  return getAeoTask(projectId, id);
}

export function deleteAeoTask(projectId, id) {
  getProjectDb(projectId).prepare('DELETE FROM aeo_tasks WHERE id = ?').run(String(id));
  return { deleted: true };
}
