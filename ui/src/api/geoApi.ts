/**
 * GEO 工作台前端 API 请求层（纯数据通信，不含 UI 状态）
 */
import type {
  BootstrapResponse,
  ContentDraft,
  ProjectProfile,
  TechAuditRecord,
  TrackingPrompt,
  WorkspaceSnapshot,
} from '../types/geo';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    ...options,
  });
  const data = await res.json();
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

/**
 * 拉取工作台全量初始化上下文与指定项目快照
 */
export function fetchBootstrap(projectId?: string): Promise<BootstrapResponse> {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return requestJson<BootstrapResponse>(`/api/bootstrap${query}`);
}

/**
 * 调用后端在系统默认浏览器安全打开外部参考链接
 */
export function openExternalUrl(url: string): Promise<{ ok: boolean }> {
  return requestJson('/api/open-url', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export function saveProfileApi(
  projectId: string,
  profile: Partial<ProjectProfile>
): Promise<{ ok: boolean; profile: ProjectProfile }> {
  return requestJson('/api/profile/save', {
    method: 'POST',
    body: JSON.stringify({ projectId, profile }),
  });
}

export function syncProfileFromArtifactsApi(
  projectId: string
): Promise<{ ok: boolean; syncedCount: number; importedPrompts: number; profile: ProjectProfile; message: string }> {
  return requestJson('/api/profile/sync-artifacts', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function extractProfileFromSiteApi(
  projectId: string,
  siteUrl: string
): Promise<{ ok: boolean; profile: ProjectProfile }> {
  return requestJson('/api/profile/extract-site', {
    method: 'POST',
    body: JSON.stringify({ projectId, siteUrl }),
  });
}

export function publishTruthArtifactApi(projectId: string): Promise<{ ok: boolean }> {
  return requestJson('/api/profile/publish-artifact', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function addPromptsApi(
  projectId: string,
  items: Array<Partial<TrackingPrompt>>
): Promise<{ ok: boolean; added: number; prompts: TrackingPrompt[] }> {
  return requestJson('/api/prompts/add', {
    method: 'POST',
    body: JSON.stringify({ projectId, items }),
  });
}

export function updatePromptApi(
  id: string,
  patch: Partial<TrackingPrompt>
): Promise<{ ok: boolean; prompts: TrackingPrompt[] }> {
  return requestJson('/api/prompts/update', {
    method: 'POST',
    body: JSON.stringify({ id, patch }),
  });
}

export function deletePromptApi(id: string): Promise<{ ok: boolean }> {
  return requestJson('/api/prompts/delete', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

export function fanoutPromptsApi(
  projectId: string,
  countries: string[],
  preferBizModel: boolean
): Promise<{ ok: boolean; mode: string; added?: number }> {
  return requestJson('/api/prompts/fanout', {
    method: 'POST',
    body: JSON.stringify({ projectId, countries, preferBizModel }),
  });
}

export function runVisibilityCheckApi(
  projectId: string,
  promptIds?: string[]
): Promise<{ ok: boolean; workspace: WorkspaceSnapshot }> {
  return requestJson('/api/visibility/run', {
    method: 'POST',
    body: JSON.stringify({ projectId, promptIds }),
  });
}

export function runTechAuditApi(
  projectId: string,
  siteUrl?: string
): Promise<{ ok: boolean; audit: TechAuditRecord & { artifactMode?: string } }> {
  return requestJson('/api/audit/run', {
    method: 'POST',
    body: JSON.stringify({ projectId, siteUrl }),
  });
}

export function writeLocalLlmsTxtApi(
  siteKey: string,
  llmsTxt: string
): Promise<{ ok: boolean; filePath: string }> {
  return requestJson('/api/audit/write-llms', {
    method: 'POST',
    body: JSON.stringify({ siteKey, llmsTxt, confirm: true }),
  });
}

export function generateDraftApi(params: {
  projectId: string;
  promptId?: string;
  targetQuery: string;
  contentType: string;
  cmsCollection: string;
  preferBizModel: boolean;
}): Promise<{ ok: boolean; mode: string; draft?: ContentDraft; kbHitCount?: number }> {
  return requestJson('/api/drafts/generate', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function saveDraftApi(
  draft: Partial<ContentDraft>
): Promise<{ ok: boolean; draft: ContentDraft }> {
  return requestJson('/api/drafts/save', {
    method: 'POST',
    body: JSON.stringify({ draft }),
  });
}

export function deleteDraftApi(id: string): Promise<{ ok: boolean }> {
  return requestJson('/api/drafts/delete', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

export function publishDraftToCmsApi(params: {
  draftId: string;
  siteKey: string;
  collection: string;
  mode: 'draft' | 'publish';
  syncKb?: boolean;
}): Promise<{ ok: boolean; draft: ContentDraft }> {
  return requestJson('/api/drafts/publish-cms', {
    method: 'POST',
    body: JSON.stringify({ ...params, confirm: true }),
  });
}

export function cancelJobApi(jobId: string, bizRunId: string): Promise<{ ok: boolean }> {
  return requestJson('/api/jobs/cancel', {
    method: 'POST',
    body: JSON.stringify({ jobId, bizRunId }),
  });
}

export function kbSearchApi(
  projectId: string,
  query: string,
  siteId?: string
): Promise<{ ok: boolean; hits?: unknown[]; count?: number; error?: string }> {
  return requestJson('/api/kb/search', {
    method: 'POST',
    body: JSON.stringify({ projectId, query, siteId }),
  });
}

export function kbDocumentsListApi(
  projectId: string,
  siteId?: string,
  search?: string
): Promise<{ ok: boolean; documents?: unknown[]; count?: number }> {
  return requestJson('/api/kb/documents/list', {
    method: 'POST',
    body: JSON.stringify({ projectId, siteId, search }),
  });
}

export function kbDocumentsSaveApi(
  projectId: string,
  document: { id?: string; title: string; content: string; domain?: string; lang?: string },
  siteId?: string
): Promise<{ ok: boolean }> {
  return requestJson('/api/kb/documents/save', {
    method: 'POST',
    body: JSON.stringify({ projectId, siteId, document, confirm: true }),
  });
}

export function kbSyncFromCmsApi(projectId: string, siteId?: string): Promise<{ ok: boolean }> {
  return requestJson('/api/kb/sync-from-cms', {
    method: 'POST',
    body: JSON.stringify({ projectId, siteId, confirm: true }),
  });
}

export function seoRefreshApi(
  projectId: string,
  gscProperty?: string
): Promise<{ ok: boolean; seo: import('../types/geo').SeoSnapshot }> {
  return requestJson('/api/seo/refresh', {
    method: 'POST',
    body: JSON.stringify({ projectId, gscProperty }),
  });
}

export function seoImportGscPromptsApi(
  projectId: string
): Promise<{ ok: boolean; added: number; message: string }> {
  return requestJson('/api/seo/import-gsc-prompts', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function gapPlanApi(
  projectId: string,
  preferBizModel = false
): Promise<{ ok: boolean; mode: string; plan?: import('../types/geo').GapPlan; opportunityCount?: number }> {
  return requestJson('/api/gap/plan', {
    method: 'POST',
    body: JSON.stringify({ projectId, preferBizModel }),
  });
}

export function diagnosisPackApi(projectId: string): Promise<{ ok: boolean; mode: string; diagnosis?: unknown }> {
  return requestJson('/api/diagnosis/pack', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function researchSeedApi(projectId: string): Promise<{ ok: boolean; mode: string }> {
  return requestJson('/api/research/seed', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function authorityScoutApi(projectId: string): Promise<{
  ok: boolean;
  mode: string;
  authorityPlan?: import('../types/geo').AuthorityPlan;
  mentions?: import('../types/geo').AuthorityMentions;
}> {
  return requestJson('/api/authority/scout', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function knowledgeEntityPackApi(projectId: string): Promise<{
  ok: boolean;
  mode: string;
  brandEntity?: Record<string, unknown>;
  brandKg?: Record<string, unknown>;
  schemaPlan?: Record<string, unknown>;
  factCheck?: {
    score?: number;
    issues?: Array<{ severity?: string; issue?: string }>;
    kbDocCount?: number;
    kbTitles?: string[];
  };
}> {
  return requestJson('/api/knowledge/entity-pack', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function monitorTrendApi(
  projectId: string
): Promise<{ ok: boolean; trend: import('../types/geo').MonitorTrend }> {
  return requestJson('/api/monitor/trend', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function monthlyMonitorReportApi(projectId: string): Promise<{
  ok: boolean;
  mode: string;
  monthlyReport?: import('../types/geo').MonthlyMonitorReport;
  trend?: import('../types/geo').MonitorTrend;
}> {
  return requestJson('/api/monitor/monthly-report', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function fetchKeywordPoolApi(
  projectId: string
): Promise<{ ok: boolean } & import('../types/geo').KeywordPoolSummary> {
  return requestJson('/api/artifacts/keyword-pool', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });
}

export function ensureKeywordPoolApi(
  projectId: string,
  options?: { forceRefresh?: boolean; async?: boolean }
): Promise<{
  ok: boolean;
  mode: string;
  found?: boolean;
  job?: { id: string; bizRunId?: string };
  preview?: string;
  lineCount?: number;
}> {
  return requestJson('/api/artifacts/ensure-keyword-pool', {
    method: 'POST',
    body: JSON.stringify({
      projectId,
      forceRefresh: Boolean(options?.forceRefresh),
      async: options?.async !== false,
    }),
  });
}

/** Embeds Host：项目列表 */
export function listProjectsApi(): Promise<{ ok: boolean; projects: import('../types/geo').ProjectSummary[] }> {
  return requestJson('/api/projects');
}

/** Embeds Host：鉴权上下文 */
export function getContextApi(
  projectId?: string
): Promise<{ ok: boolean; context: import('../types/geo').DeployBridgeContext }> {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return requestJson(`/api/context${query}`);
}

export function openCmsApi(origin?: string): Promise<{ ok: boolean }> {
  return requestJson('/api/context/open-cms', {
    method: 'POST',
    body: JSON.stringify({ origin: origin || undefined }),
  });
}

export function openCrmApi(opts?: { origin?: string; loginUrl?: string }): Promise<{ ok: boolean }> {
  return requestJson('/api/context/open-crm', {
    method: 'POST',
    body: JSON.stringify({
      origin: opts?.origin || undefined,
      loginUrl: opts?.loginUrl || undefined,
    }),
  });
}

export function openCfAuthApi(reason?: string): Promise<{ ok: boolean }> {
  return requestJson('/api/context/open-cf-auth', {
    method: 'POST',
    body: JSON.stringify({ reason: reason || '工作台请求 Cloudflare 授权' }),
  });
}
