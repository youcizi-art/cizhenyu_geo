/**
 * 业务数据持久化查询层（严格按 projectId 路由到项目独立 SQLite）
 */
import { createHash, randomUUID } from 'node:crypto';
import { getProjectDb, nowIso, parseJsonSafe } from './db.mjs';

export function normalizePromptHash(text, country = 'US') {
  const norm = String(text || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return createHash('sha256')
    .update(`${String(country || 'US').toUpperCase()}::${norm}`)
    .digest('hex')
    .slice(0, 24);
}

export function getProjectProfile(projectId) {
  const db = getProjectDb(projectId);
  const r = db.prepare('SELECT * FROM project_profile WHERE id = 1').get();
  if (!r) {
    return {
      projectId: String(projectId),
      projectName: '',
      brandName: '',
      brandAliases: [],
      brandExcludes: [],
      siteUrl: '',
      siteKey: '',
      crmSiteId: '',
      gscProperty: '',
      industry: '',
      targetCountries: ['US'],
      coreProducts: [],
      certifications: [],
      verifiedFacts: [],
      forbiddenPhrases: [],
      competitors: [],
      sameAs: [],
      scheduleHours: 0,
      lastScheduledAt: '',
      updatedAt: '',
    };
  }
  return {
    projectId: r.project_id,
    projectName: r.project_name,
    brandName: r.brand_name,
    brandAliases: parseJsonSafe(r.brand_aliases_json, []),
    brandExcludes: parseJsonSafe(r.brand_excludes_json, []),
    siteUrl: r.site_url,
    siteKey: r.site_key,
    crmSiteId: r.crm_site_id || '',
    gscProperty: r.gsc_property || '',
    industry: r.industry,
    targetCountries: parseJsonSafe(r.target_countries_json, ['US']),
    coreProducts: parseJsonSafe(r.core_products_json, []),
    certifications: parseJsonSafe(r.certifications_json, []),
    verifiedFacts: parseJsonSafe(r.verified_facts_json, []),
    forbiddenPhrases: parseJsonSafe(r.forbidden_phrases_json, []),
    competitors: parseJsonSafe(r.competitors_json, []),
    sameAs: parseJsonSafe(r.same_as_json, []),
    scheduleHours: Number(r.schedule_hours || 0),
    lastScheduledAt: r.last_scheduled_at || '',
    updatedAt: r.updated_at,
  };
}

export function saveProjectProfile(projectId, patch = {}) {
  const cur = getProjectProfile(projectId);
  const next = { ...cur, ...patch, projectId: String(projectId), updatedAt: nowIso() };
  const db = getProjectDb(projectId);
  db.prepare(`
    INSERT INTO project_profile (
      id, project_id, project_name, brand_name, brand_aliases_json, brand_excludes_json,
      site_url, site_key, crm_site_id, gsc_property, industry, target_countries_json,
      core_products_json, certifications_json, verified_facts_json, forbidden_phrases_json,
      competitors_json, same_as_json, schedule_hours, last_scheduled_at, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      project_id = excluded.project_id,
      project_name = excluded.project_name,
      brand_name = excluded.brand_name,
      brand_aliases_json = excluded.brand_aliases_json,
      brand_excludes_json = excluded.brand_excludes_json,
      site_url = excluded.site_url,
      site_key = excluded.site_key,
      crm_site_id = excluded.crm_site_id,
      gsc_property = excluded.gsc_property,
      industry = excluded.industry,
      target_countries_json = excluded.target_countries_json,
      core_products_json = excluded.core_products_json,
      certifications_json = excluded.certifications_json,
      verified_facts_json = excluded.verified_facts_json,
      forbidden_phrases_json = excluded.forbidden_phrases_json,
      competitors_json = excluded.competitors_json,
      same_as_json = excluded.same_as_json,
      schedule_hours = excluded.schedule_hours,
      last_scheduled_at = excluded.last_scheduled_at,
      updated_at = excluded.updated_at
  `).run(
    next.projectId,
    String(next.projectName || ''),
    String(next.brandName || ''),
    JSON.stringify(Array.isArray(next.brandAliases) ? next.brandAliases : []),
    JSON.stringify(Array.isArray(next.brandExcludes) ? next.brandExcludes : []),
    String(next.siteUrl || ''),
    String(next.siteKey || ''),
    String(next.crmSiteId || ''),
    String(next.gscProperty || ''),
    String(next.industry || ''),
    JSON.stringify(Array.isArray(next.targetCountries) && next.targetCountries.length ? next.targetCountries : ['US']),
    JSON.stringify(Array.isArray(next.coreProducts) ? next.coreProducts : []),
    JSON.stringify(Array.isArray(next.certifications) ? next.certifications : []),
    JSON.stringify(Array.isArray(next.verifiedFacts) ? next.verifiedFacts : []),
    JSON.stringify(Array.isArray(next.forbiddenPhrases) ? next.forbiddenPhrases : []),
    JSON.stringify(Array.isArray(next.competitors) ? next.competitors : []),
    JSON.stringify(Array.isArray(next.sameAs) ? next.sameAs : []),
    Number(next.scheduleHours || 0),
    String(next.lastScheduledAt || ''),
    next.updatedAt
  );
  return getProjectProfile(projectId);
}

/* ---------- 实体与原子事实 ---------- */

export function listBrandEntities(projectId) {
  const rows = getProjectDb(projectId).prepare('SELECT * FROM brand_entities ORDER BY updated_at DESC').all();
  return rows.map((r) => ({
    id: r.id,
    entityType: r.entity_type,
    name: r.name,
    aliases: parseJsonSafe(r.aliases_json, []),
    domain: r.domain,
    description: r.description,
    attributes: parseJsonSafe(r.attributes_json, {}),
    sameAs: parseJsonSafe(r.same_as_json, []),
    updatedAt: r.updated_at,
  }));
}

export function upsertBrandEntity(projectId, entity) {
  const id = String(entity.id || randomUUID());
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO brand_entities (id, entity_type, name, aliases_json, domain, description, attributes_json, same_as_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      entity_type = excluded.entity_type, name = excluded.name, aliases_json = excluded.aliases_json,
      domain = excluded.domain, description = excluded.description,
      attributes_json = excluded.attributes_json, same_as_json = excluded.same_as_json, updated_at = excluded.updated_at
  `).run(
    id,
    String(entity.entityType || 'Product'),
    String(entity.name || '').trim(),
    JSON.stringify(Array.isArray(entity.aliases) ? entity.aliases : []),
    String(entity.domain || ''),
    String(entity.description || ''),
    JSON.stringify(entity.attributes && typeof entity.attributes === 'object' ? entity.attributes : {}),
    JSON.stringify(Array.isArray(entity.sameAs) ? entity.sameAs : []),
    ts
  );
  return listBrandEntities(projectId);
}

export function deleteBrandEntity(projectId, id) {
  getProjectDb(projectId).prepare('DELETE FROM brand_entities WHERE id = ?').run(String(id));
}

export function listAtomicFacts(projectId) {
  const rows = getProjectDb(projectId).prepare('SELECT * FROM atomic_facts ORDER BY updated_at DESC').all();
  return rows.map((r) => ({
    id: r.id,
    entityId: r.entity_id,
    category: r.category,
    attribute: r.attribute,
    value: r.value,
    unit: r.unit,
    sourceType: r.source_type,
    sourceRef: r.source_ref,
    verifiedAt: r.verified_at,
    validUntil: r.valid_until,
    status: r.status,
    updatedAt: r.updated_at,
  }));
}

export function upsertAtomicFact(projectId, fact) {
  const id = String(fact.id || randomUUID());
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO atomic_facts (
      id, entity_id, category, attribute, value, unit, source_type, source_ref, verified_at, valid_until, status, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      entity_id = excluded.entity_id, category = excluded.category, attribute = excluded.attribute,
      value = excluded.value, unit = excluded.unit, source_type = excluded.source_type,
      source_ref = excluded.source_ref, verified_at = excluded.verified_at, valid_until = excluded.valid_until,
      status = excluded.status, updated_at = excluded.updated_at
  `).run(
    id,
    String(fact.entityId || ''),
    String(fact.category || 'general'),
    String(fact.attribute || '').trim(),
    String(fact.value || '').trim(),
    String(fact.unit || ''),
    String(fact.sourceType || 'manual'),
    String(fact.sourceRef || ''),
    String(fact.verifiedAt || ts),
    String(fact.validUntil || ''),
    String(fact.status || 'verified'),
    ts
  );
  return listAtomicFacts(projectId);
}

export function deleteAtomicFact(projectId, id) {
  getProjectDb(projectId).prepare('DELETE FROM atomic_facts WHERE id = ?').run(String(id));
}

/* ---------- 专题与 Prompt 题库（改词自动归档旧题，保护趋势口径） ---------- */

export function listPromptTopics(projectId) {
  return getProjectDb(projectId)
    .prepare('SELECT * FROM prompt_topics ORDER BY priority ASC, created_at ASC')
    .all()
    .map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      priority: Number(r.priority || 2),
      createdAt: r.created_at,
    }));
}

export function upsertPromptTopic(projectId, topic) {
  const id = String(topic.id || randomUUID());
  const ts = nowIso();
  getProjectDb(projectId).prepare(`
    INSERT INTO prompt_topics (id, name, description, priority, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name, description = excluded.description, priority = excluded.priority
  `).run(id, String(topic.name || '').trim(), String(topic.description || ''), Number(topic.priority || 2), ts);
  return { id, topics: listPromptTopics(projectId) };
}

export function listTrackingPrompts(projectId, includeArchived = false) {
  const sql = includeArchived
    ? 'SELECT * FROM tracking_prompts ORDER BY created_at DESC'
    : "SELECT * FROM tracking_prompts WHERE archived_at = '' ORDER BY created_at DESC";
  return getProjectDb(projectId)
    .prepare(sql)
    .all()
    .map((r) => ({
      id: r.id,
      projectId: String(projectId),
      topicId: r.topic_id || '',
      promptText: r.prompt_text,
      wordingHash: r.wording_hash,
      persona: r.persona,
      stage: r.stage,
      intentType: r.intent_type || 'sourcing',
      country: r.country,
      language: r.language || 'en',
      isBranded: Boolean(r.is_branded),
      aiSearchVolume: Number(r.ai_search_volume || 0),
      mappedPageUrl: r.mapped_page_url || '',
      mappedCmsId: r.mapped_cms_id || '',
      tags: parseJsonSafe(r.tags_json, []),
      enabled: Boolean(r.enabled),
      archivedAt: r.archived_at || '',
      latestMentionRate: r.latest_mention_rate == null ? null : Number(r.latest_mention_rate),
      latestCited: Boolean(r.latest_cited),
      lastCheckedAt: r.last_checked_at || '',
      createdAt: r.created_at,
    }));
}

export function addTrackingPrompts(projectId, items) {
  const db = getProjectDb(projectId);
  const existing = new Set(listTrackingPrompts(projectId).map((p) => p.wordingHash));
  const insert = db.prepare(`
    INSERT INTO tracking_prompts (
      id, topic_id, prompt_text, wording_hash, persona, stage, intent_type, country,
      language, is_branded, ai_search_volume, mapped_page_url, mapped_cms_id, tags_json, enabled, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  let added = 0;
  for (const item of items || []) {
    const text = String(item?.promptText || item?.prompt || '').trim();
    if (!text) continue;
    const country = String(item?.country || 'US').trim().toUpperCase();
    const hash = normalizePromptHash(text, country);
    if (existing.has(hash)) continue;
    existing.add(hash);
    insert.run(
      randomUUID(),
      String(item?.topicId || ''),
      text,
      hash,
      String(item?.persona || 'procurement'),
      String(item?.stage || 'comparison'),
      String(item?.intentType || 'sourcing'),
      country,
      String(item?.language || 'en'),
      item?.isBranded ? 1 : 0,
      Number(item?.aiSearchVolume || 0),
      String(item?.mappedPageUrl || ''),
      String(item?.mappedCmsId || ''),
      JSON.stringify(Array.isArray(item?.tags) ? item.tags : []),
      nowIso()
    );
    added += 1;
  }
  return { added, prompts: listTrackingPrompts(projectId) };
}

/**
 * 更新 Prompt：若修改了 promptText 措辞，则归档旧题并新建一条记录，避免污染历史趋势对比。
 */
export function updateTrackingPrompt(projectId, id, patch = {}) {
  const db = getProjectDb(projectId);
  const row = db.prepare('SELECT * FROM tracking_prompts WHERE id = ?').get(String(id));
  if (!row) return null;
  const nextText = patch.promptText !== undefined ? String(patch.promptText).trim() : row.prompt_text;
  const nextCountry = patch.country !== undefined ? String(patch.country).toUpperCase() : row.country;
  const wordingChanged = nextText !== row.prompt_text || nextCountry !== row.country;

  if (wordingChanged && row.last_checked_at) {
    db.prepare('UPDATE tracking_prompts SET enabled = 0, archived_at = ? WHERE id = ?').run(nowIso(), String(id));
    addTrackingPrompts(projectId, [{
      topicId: patch.topicId ?? row.topic_id,
      promptText: nextText,
      persona: patch.persona ?? row.persona,
      stage: patch.stage ?? row.stage,
      intentType: patch.intentType ?? row.intent_type,
      country: nextCountry,
      language: patch.language ?? row.language,
      isBranded: patch.isBranded ?? Boolean(row.is_branded),
      mappedPageUrl: patch.mappedPageUrl ?? row.mapped_page_url,
      mappedCmsId: patch.mappedCmsId ?? row.mapped_cms_id,
      tags: patch.tags ?? parseJsonSafe(row.tags_json, []),
    }]);
    return listTrackingPrompts(projectId);
  }

  db.prepare(`
    UPDATE tracking_prompts SET
      topic_id = ?, prompt_text = ?, wording_hash = ?, persona = ?, stage = ?, intent_type = ?,
      country = ?, language = ?, is_branded = ?, ai_search_volume = ?,
      mapped_page_url = ?, mapped_cms_id = ?, enabled = ?
    WHERE id = ?
  `).run(
    patch.topicId !== undefined ? String(patch.topicId) : row.topic_id,
    nextText,
    normalizePromptHash(nextText, nextCountry),
    patch.persona !== undefined ? String(patch.persona) : row.persona,
    patch.stage !== undefined ? String(patch.stage) : row.stage,
    patch.intentType !== undefined ? String(patch.intentType) : row.intent_type,
    nextCountry,
    patch.language !== undefined ? String(patch.language) : row.language,
    patch.isBranded !== undefined ? (patch.isBranded ? 1 : 0) : row.is_branded,
    patch.aiSearchVolume !== undefined ? Number(patch.aiSearchVolume || 0) : row.ai_search_volume,
    patch.mappedPageUrl !== undefined ? String(patch.mappedPageUrl) : row.mapped_page_url,
    patch.mappedCmsId !== undefined ? String(patch.mappedCmsId) : row.mapped_cms_id,
    patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : row.enabled,
    String(id)
  );
  return listTrackingPrompts(projectId);
}

export function deleteTrackingPrompt(projectId, id) {
  getProjectDb(projectId).prepare('DELETE FROM tracking_prompts WHERE id = ?').run(String(id));
}

export function recordPromptCheckStats(projectId, promptId, mentionRate, cited) {
  getProjectDb(projectId).prepare(`
    UPDATE tracking_prompts SET latest_mention_rate = ?, latest_cited = ?, last_checked_at = ? WHERE id = ?
  `).run(mentionRate == null ? null : Number(mentionRate), cited ? 1 : 0, nowIso(), String(promptId));
}
