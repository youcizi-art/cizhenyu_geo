import type {
  AeoTask,
  AtomicFact,
  AuthorityWorkOrder,
  BootstrapResponse,
  BrandEntity,
  ContentDraft,
  CostEstimateResult,
  ProjectProfile,
  PromptExploreResult,
  PromptResearchResult,
  TrackingPrompt,
} from '../types/geo';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

export const geoApi = {
  bootstrap(projectId = '') {
    const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return request<BootstrapResponse>(`/api/bootstrap${qs}`);
  },
  openUrl(url: string) {
    return post<{ ok: boolean }>('/api/open-url', { url });
  },
  reportExportUrl(projectId: string, reportId: string, format: 'html' | 'md' = 'html') {
    return `/api/reports/export?projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(reportId)}&format=${format}`;
  },
  /**
   * 弹出系统原生「另存为」窗口让用户自选保存目录并返回完整本地路径；
   * 仅当原生接口不可用时才回退到浏览器 Blob 下载。
   */
  async downloadReport(projectId: string, reportId: string, format: 'html' | 'md' = 'html', suggestedName = '') {
    const saveRes = await post<{ saved: boolean; cancelled: boolean; filePath: string }>('/api/reports/save-as', {
      projectId,
      id: reportId,
      format,
    });
    if (saveRes.cancelled) return { saved: false, cancelled: true, filePath: '' };
    if (saveRes.saved && saveRes.filePath) {
      return { saved: true, cancelled: false, filePath: saveRes.filePath };
    }
    const url = `/api/reports/export?projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(reportId)}&format=${format}`;
    const res = await fetch(url);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(String((errData as { error?: string }).error || `导出失败 (HTTP ${res.status})`));
    }
    const blob = await res.blob();
    const fallbackName = `${(suggestedName || `geo-report-${reportId.slice(0, 8)}`).replace(/[\\/:*?"<>|]+/g, '-').trim()}.${format}`;
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fallbackName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return { saved: true, cancelled: false, filePath: fallbackName };
  },
  revealReportFile(filePath: string) {
    return post<{ ok: boolean }>('/api/reports/reveal', { filePath });
  },
  deleteReport(projectId: string, id: string) {
    return post<{ deleted: boolean }>('/api/reports/delete', { projectId, id });
  },
  diagnosisStreamUrl(
    projectId: string,
    url: string,
    opts?: { mode?: 'site' | 'single'; forceAgent?: boolean; includePaidDfs?: boolean }
  ) {
    const mode = opts?.mode === 'site' ? 'site' : 'single';
    const force = opts?.forceAgent ? '&forceAgent=1' : '';
    const paid = opts?.includePaidDfs ? '&includePaidDfs=1' : '';
    return `/api/diagnosis/stream?projectId=${encodeURIComponent(projectId)}&url=${encodeURIComponent(url)}&mode=${mode}${force}${paid}`;
  },
  submitBingIndexNow(siteUrl: string, urls: string[]) {
    return post<{ submittedCount: number }>('/api/diagnosis/bing-submit', { siteUrl, urls, confirm: true });
  },
  importAuthorityDomains(projectId: string, domains: Array<{ domain: string; mentions?: number }>) {
    return post<{ added: number }>('/api/diagnosis/import-authority', { projectId, domains });
  },
  dailyDiagnosisStreamUrl(projectId: string, opts?: { url?: string; days?: 7 | 28; includePaidDfs?: boolean }) {
    const days = opts?.days === 28 ? 28 : 7;
    const paid = opts?.includePaidDfs ? '&includePaidDfs=1' : '';
    const u = opts?.url ? `&url=${encodeURIComponent(opts.url)}` : '';
    return `/api/diagnosis/daily/stream?projectId=${encodeURIComponent(projectId)}&days=${days}${paid}${u}`;
  },
  runSiteDiagnosis(projectId: string, url: string, opts?: { mode?: 'site' | 'single'; forceAgent?: boolean }) {
    return post<{ reportId: string; report: Record<string, unknown> }>('/api/diagnosis/run', {
      projectId,
      url,
      mode: opts?.mode || 'site',
      forceAgent: Boolean(opts?.forceAgent),
    });
  },
  runAgentDiagnosis(
    projectId: string,
    url: string,
    opts?: { kind?: 'site' | 'daily'; mode?: 'site' | 'single'; days?: 7 | 28; includePaidDfs?: boolean }
  ) {
    return post<{ mode: string; diagnosisKind?: string; job: { id: string; status: string; message: string; bizRunId?: string } }>(
      '/api/diagnosis/agent-run',
      {
        projectId,
        url,
        kind: opts?.kind || 'site',
        mode: opts?.mode || 'single',
        days: opts?.days === 28 ? 28 : 7,
        includePaidDfs: Boolean(opts?.includePaidDfs),
      }
    );
  },

  // 品牌资料、实体与原子事实
  saveProfile(projectId: string, profile: Partial<ProjectProfile>) {
    return post<{ profile: ProjectProfile }>('/api/profile/save', { projectId, profile });
  },
  syncArtifacts(projectId: string) {
    return post<{ syncedCount: number; message: string }>('/api/profile/sync-artifacts', { projectId });
  },
  publishTruthArtifact(projectId: string) {
    return post<{ ok: boolean }>('/api/profile/publish-artifact', { projectId });
  },
  upsertEntity(projectId: string, entity: Partial<BrandEntity>) {
    return post<{ entities: BrandEntity[] }>('/api/entities/upsert', { projectId, entity });
  },
  deleteEntity(projectId: string, id: string) {
    return post<{ ok: boolean }>('/api/entities/delete', { projectId, id });
  },
  upsertFact(projectId: string, fact: Partial<AtomicFact>) {
    return post<{ atomicFacts: AtomicFact[] }>('/api/facts/upsert', { projectId, fact });
  },
  deleteFact(projectId: string, id: string) {
    return post<{ ok: boolean }>('/api/facts/delete', { projectId, id });
  },
  buildKnowledgePack(projectId: string) {
    return post<{ mode: string; factCheck: { score: number; issues: Array<{ severity: string; source: string; issue: string }> } }>(
      '/api/knowledge/entity-pack',
      { projectId }
    );
  },

  // 专题、问题研究、Explorer 与页面映射
  upsertTopic(projectId: string, topic: { id?: string; name: string; description?: string; priority?: number }) {
    return post<{ id: string }>('/api/topics/upsert', { projectId, topic });
  },
  addPrompts(projectId: string, items: Array<Partial<TrackingPrompt>>) {
    return post<{ added: number }>('/api/prompts/add', { projectId, items });
  },
  updatePrompt(projectId: string, id: string, patch: Partial<TrackingPrompt>) {
    return post<{ prompts: TrackingPrompt[] }>('/api/prompts/update', { projectId, id, patch });
  },
  deletePrompt(projectId: string, id: string) {
    return post<{ ok: boolean }>('/api/prompts/delete', { projectId, id });
  },
  researchPrompts(projectId: string, params: { seedKeywords: string[]; country?: string; platform?: string }) {
    return post<PromptResearchResult>('/api/prompts/research', { projectId, ...params });
  },
  explorePrompt(projectId: string, params: { promptText: string; country?: string; channels?: string[] }) {
    return post<PromptExploreResult>('/api/prompts/explore', { projectId, ...params });
  },
  mapPromptPages(projectId: string, refreshCms = true) {
    return post<{ mappedCount: number; ownedPageCount: number }>('/api/prompts/map-pages', { projectId, refreshCms });
  },
  fanoutPrompts(projectId: string, countries: string[]) {
    return post<{ mode: string }>('/api/prompts/fanout', { projectId, countries });
  },
  publishResearchArtifacts(projectId: string) {
    return post<{ mode: string }>('/api/research/publish-artifacts', { projectId });
  },

  // AI 监测
  estimateMonitorCost(projectId: string, params: { channels: string[]; repeats: number; promptIds?: string[] }) {
    return post<CostEstimateResult>('/api/monitor/estimate', { projectId, ...params });
  },
  runMonitor(projectId: string, params: { channels: string[]; repeats: number; skipRecentDays?: number; promptIds?: string[] }) {
    return post<{ run: { validSampleCount: number; errorSampleCount: number; actualCostUsd: number } }>('/api/monitor/run', { projectId, ...params });
  },
  overrideSample(projectId: string, sampleId: string, override: Record<string, unknown>) {
    return post<{ ok: boolean }>('/api/monitor/override', { projectId, sampleId, override });
  },

  // 站点技术体检与 CMS 页面同步
  syncCmsPages(projectId: string) {
    return post<{ synced: number; total: number }>('/api/cms/sync-pages', { projectId });
  },
  runTechAudit(projectId: string, siteUrl?: string) {
    return post<{ audit: { totalScore: number } }>('/api/audit/run', { projectId, siteUrl });
  },
  writeLocalLlms(siteKey: string, llmsTxt: string) {
    return post<{ filePath: string }>('/api/audit/write-llms', { siteKey, llmsTxt, confirm: true });
  },

  // 内容工厂
  generateDraft(projectId: string, params: { promptId?: string; targetQuery: string; contentType: string; cmsCollection: string; preferBizModel: boolean; mode?: 'create' | 'refresh'; targetCmsEntityId?: string }) {
    return post<{ mode: string; draft?: ContentDraft }>('/api/drafts/generate', { projectId, ...params });
  },
  loadCmsPageForRefresh(projectId: string, params: { logical: string; entityId: string; targetQuery?: string }) {
    return post<{ draft: ContentDraft }>('/api/drafts/load-refresh', { projectId, ...params });
  },
  saveDraft(projectId: string, draft: Partial<ContentDraft>) {
    return post<{ draft: ContentDraft }>('/api/drafts/save', { projectId, draft });
  },
  deleteDraft(projectId: string, id: string) {
    return post<{ ok: boolean }>('/api/drafts/delete', { projectId, id });
  },
  publishDraftCms(projectId: string, params: { draftId: string; siteKey: string; collection: string; mode: 'draft' | 'publish'; syncKb?: boolean }) {
    return post<{ ok: boolean; draft: ContentDraft }>('/api/drafts/publish-cms', { projectId, ...params, confirm: true });
  },

  // 外部权威与工单
  scoutAuthority(projectId: string) {
    return post<{ sources: unknown[]; workOrders: AuthorityWorkOrder[]; errors: string[] }>('/api/authority/scout', { projectId });
  },
  upsertWorkOrder(projectId: string, order: Partial<AuthorityWorkOrder>) {
    return post<{ workOrders: AuthorityWorkOrder[] }>('/api/authority/order/upsert', { projectId, order });
  },
  deleteWorkOrder(projectId: string, id: string) {
    return post<{ ok: boolean }>('/api/authority/order/delete', { projectId, id });
  },

  // AEO 评测任务
  listAeoTasks(projectId: string) {
    return post<{ tasks: AeoTask[] }>('/api/aeo/tasks/list', { projectId });
  },
  upsertAeoTask(projectId: string, task: Partial<AeoTask>) {
    return post<{ task: AeoTask; tasks: AeoTask[]; profile: ProjectProfile }>('/api/aeo/tasks/upsert', { projectId, task });
  },
  deleteAeoTask(projectId: string, id: string) {
    return post<{ tasks: AeoTask[] }>('/api/aeo/tasks/delete', { projectId, id });
  },

  // CRM KB & SEO & 报告
  kbSearch(projectId: string, query: string) {
    return post<{ hits: unknown[]; count: number; error?: string }>('/api/kb/search', { projectId, query });
  },
  kbListDocuments(projectId: string, search = '') {
    return post<{ documents: Array<{ id: string; title: string; domain?: string; status?: string; chunks_count?: number }>; count: number }>(
      '/api/kb/documents/list',
      { projectId, search }
    );
  },
  kbSaveDocument(projectId: string, document: { title: string; content: string; domain: string; lang: string }) {
    return post<{ ok: boolean }>('/api/kb/documents/save', { projectId, document, confirm: true });
  },
  kbSyncFromCms(projectId: string) {
    return post<{ ok: boolean }>('/api/kb/sync-from-cms', { projectId, confirm: true });
  },
  refreshSeo(projectId: string) {
    return post<{ ok: boolean }>('/api/seo/refresh', { projectId });
  },
  importGscPrompts(projectId: string) {
    return post<{ added: number; message: string }>('/api/seo/import-gsc-prompts', { projectId });
  },
  ensureKeywordPool(projectId: string, forceRefresh = false) {
    return post<{ mode?: string }>('/api/artifacts/ensure-keyword-pool', { projectId, forceRefresh });
  },
  buildDiagnosisPack(projectId: string) {
    return post<{ mode: string; report: { id: string; title: string; summary: string } }>('/api/diagnosis/pack', { projectId });
  },
  buildMonthlyReport(projectId: string) {
    return post<{ mode: string; report: { id: string; title: string; summary: string } }>('/api/monitor/monthly-report', { projectId });
  },
  runGapPlan(projectId: string) {
    return post<{ mode: string }>('/api/gap/plan', { projectId });
  },
  cancelJob(projectId: string, jobId: string, bizRunId: string) {
    return post<{ ok: boolean }>('/api/jobs/cancel', { projectId, jobId, bizRunId });
  },
};
