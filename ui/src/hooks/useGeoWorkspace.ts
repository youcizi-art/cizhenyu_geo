/**
 * GEO 工作台核心业务状态与操作自定义 Hook
 * 鉴权/项目硬上下文由 Deploy 壳窗顶栏负责；本 Hook 只做 bootstrap、轮询与业务操作。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addPromptsApi,
  authorityScoutApi,
  cancelJobApi,
  deleteDraftApi,
  deletePromptApi,
  diagnosisPackApi,
  ensureKeywordPoolApi,
  extractProfileFromSiteApi,
  fanoutPromptsApi,
  fetchBootstrap,
  gapPlanApi,
  generateDraftApi,
  kbDocumentsListApi,
  kbDocumentsSaveApi,
  kbSearchApi,
  kbSyncFromCmsApi,
  knowledgeEntityPackApi,
  monthlyMonitorReportApi,
  openExternalUrl,
  publishDraftToCmsApi,
  publishTruthArtifactApi,
  researchSeedApi,
  runTechAuditApi,
  runVisibilityCheckApi,
  saveDraftApi,
  saveProfileApi,
  seoImportGscPromptsApi,
  seoRefreshApi,
  syncProfileFromArtifactsApi,
  updatePromptApi,
  writeLocalLlmsTxtApi,
} from '../api/geoApi';
import type {
  AgentLaunchRequest,
  AuthorityMentions,
  AuthorityPlan,
  BootstrapResponse,
  ContentDraft,
  GapPlan,
  KbDocumentSummary,
  KnowledgeEntityPackSummary,
  MonthlyMonitorReport,
  ProjectProfile,
  TrackingPrompt,
} from '../types/geo';
import { launchGeoAgent, summarizeKnowledgePack } from './geoAgentLaunch';

export interface ToastNotice {
  type: 'success' | 'error' | 'info';
  text: string;
}

export function useGeoWorkspace() {
  const initialProjectId = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('projectId') || '';
  }, []);

  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProjectId);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string>('');
  const [notice, setNotice] = useState<ToastNotice | null>(null);
  const [lastGapPlan, setLastGapPlan] = useState<GapPlan | null>(null);
  const [lastAuthorityPack, setLastAuthorityPack] = useState<{
    authorityPlan?: AuthorityPlan;
    mentions?: AuthorityMentions;
  } | null>(null);
  const [lastKnowledgePack, setLastKnowledgePack] = useState<KnowledgeEntityPackSummary | null>(null);
  const [lastMonthlyReport, setLastMonthlyReport] = useState<MonthlyMonitorReport | null>(null);

  const showNotice = useCallback((type: ToastNotice['type'], text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const hasRunningJobsRef = useRef(false);

  const reload = useCallback(
    async (targetProjectId?: string, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const pid = targetProjectId ?? selectedProjectId;
        const res = await fetchBootstrap(pid || undefined);
        setData(res);
        setSelectedProjectId(res.workspace?.projectId || '');
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : String(err));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedProjectId, showNotice]
  );

  useEffect(() => {
    void reload(initialProjectId || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasRunningJobs = useMemo(
    () => Boolean(data?.workspace?.jobs.some((j) => j.status === 'running')),
    [data]
  );
  hasRunningJobsRef.current = hasRunningJobs;

  useEffect(() => {
    if (!hasRunningJobs || !selectedProjectId) return undefined;
    const timer = window.setInterval(() => {
      void reload(selectedProjectId, true);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [hasRunningJobs, reload, selectedProjectId]);

  const switchProject = useCallback(
    async (nextProjectId: string) => {
      if (!nextProjectId || nextProjectId === selectedProjectId) return;
      if (hasRunningJobsRef.current) {
        const ok = window.confirm(
          '当前项目有进行中的任务，切换后仍会在后台继续（挂在原项目历史）。确定切换？',
        );
        if (!ok) return;
      }
      setLastGapPlan(null);
      setBusyAction('');
      const url = new URL(window.location.href);
      url.searchParams.set('projectId', nextProjectId);
      window.history.replaceState({}, '', url.toString());
      await reload(nextProjectId);
    },
    [reload, selectedProjectId]
  );

  const runAction = useCallback(
    async <T,>(actionKey: string, fn: () => Promise<T>, successMsg?: string): Promise<T | null> => {
      if (!selectedProjectId) {
        showNotice('error', '请先在左下角选择一个磁帧鱼项目');
        return null;
      }
      setBusyAction(actionKey);
      try {
        const result = await fn();
        if (successMsg) showNotice('success', successMsg);
        await reload(selectedProjectId, true);
        return result;
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setBusyAction('');
      }
    },
    [reload, selectedProjectId, showNotice]
  );

  const saveProfile = useCallback(
    (profile: Partial<ProjectProfile>) =>
      runAction('saveProfile', () => saveProfileApi(selectedProjectId, profile), '品牌资料已保存'),
    [runAction, selectedProjectId]
  );

  const syncFromArtifacts = useCallback(
    () =>
      runAction('syncArtifacts', async () => {
        const res = await syncProfileFromArtifactsApi(selectedProjectId);
        showNotice('info', res.message);
        return res;
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const extractFromSite = useCallback(
    (siteUrl: string) =>
      runAction(
        'extractSite',
        () => extractProfileFromSiteApi(selectedProjectId, siteUrl),
        '已自动从官网读取品牌介绍、产品与资质'
      ),
    [runAction, selectedProjectId]
  );

  const publishTruthToPool = useCallback(
    () =>
      runAction(
        'publishTruth',
        () => publishTruthArtifactApi(selectedProjectId),
        '已同步到磁帧鱼项目资料库，其他工具也能共用'
      ),
    [runAction, selectedProjectId]
  );

  const addPrompts = useCallback(
    (items: Array<Partial<TrackingPrompt>>) =>
      runAction('addPrompts', async () => {
        const res = await addPromptsApi(selectedProjectId, items);
        showNotice('success', `已添加 ${res.added} 条客户常问问题`);
        return res;
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const togglePrompt = useCallback(
    (id: string, patch: Partial<TrackingPrompt>) =>
      runAction('updatePrompt', () => updatePromptApi(id, patch)),
    [runAction]
  );

  const removePrompt = useCallback(
    (id: string) => runAction('deletePrompt', () => deletePromptApi(id), '已删除该问题'),
    [runAction]
  );

  const fanoutPrompts = useCallback(
    (countries: string[], preferBizModel: boolean) =>
      runAction('fanout', async () => {
        const res = await fanoutPromptsApi(selectedProjectId, countries, preferBizModel);
        if (res.mode === 'async_biz_model') {
          showNotice('info', 'AI 正在后台帮您生成客户常问问题，稍候自动刷新');
        } else {
          showNotice('success', `已为您生成 ${res.added ?? 0} 条海外客户常问问题`);
        }
        return res;
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const runVisibility = useCallback(
    (promptIds?: string[]) =>
      runAction(
        'visibilityRun',
        () => runVisibilityCheckApi(selectedProjectId, promptIds),
        'AI 推荐检测已完成，结果已更新'
      ),
    [runAction, selectedProjectId]
  );

  const runAudit = useCallback(
    (siteUrl?: string) =>
      runAction('techAudit', async () => {
        const res = await runTechAuditApi(selectedProjectId, siteUrl);
        const mode = res.audit?.artifactMode;
        showNotice(
          'success',
          mode === 'artifact'
            ? '网站体检已完成，tech-audit-geo 已写入工件池'
            : '网站体检已完成',
        );
        return res;
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const writeLocalLlms = useCallback(
    (siteKey: string, llmsTxt: string) =>
      runAction('writeLlms', async () => {
        const res = await writeLocalLlmsTxtApi(siteKey, llmsTxt);
        showNotice('success', `已将网站说明书写入：${res.filePath}`);
        return res;
      }),
    [runAction, showNotice]
  );

  const generateDraft = useCallback(
    (params: {
      promptId?: string;
      targetQuery: string;
      contentType: string;
      cmsCollection: string;
      preferBizModel: boolean;
    }) =>
      runAction('generateDraft', async () => {
        const res = await generateDraftApi({ projectId: selectedProjectId, ...params });
        if (res.mode === 'async_biz_model') {
          showNotice(
            'info',
            `AI 正在后台撰写（已检索知识证据 ${Number((res as { kbHitCount?: number }).kbHitCount || 0)} 条）…`,
          );
        } else {
          const hits = Number((res as { kbHitCount?: number }).kbHitCount || 0);
          showNotice(
            'success',
            hits > 0
              ? `文章已生成并完成质检（注入 CRM 证据 ${hits} 条）`
              : '文章已生成并完成质检（未命中 CRM 证据，已用企业事实卡兜底）',
          );
        }
        return res;
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const saveDraft = useCallback(
    (draft: Partial<ContentDraft>) =>
      runAction(
        'saveDraft',
        () => saveDraftApi({ ...draft, projectId: selectedProjectId }),
        '文章已保存并重新完成质检'
      ),
    [runAction, selectedProjectId]
  );

  const removeDraft = useCallback(
    (id: string) => runAction('deleteDraft', () => deleteDraftApi(id), '已删除文章'),
    [runAction]
  );

  const publishDraftCms = useCallback(
    (params: {
      draftId: string;
      siteKey: string;
      collection: string;
      mode: 'draft' | 'publish';
      syncKb?: boolean;
    }) =>
      runAction(
        'publishCms',
        () => publishDraftToCmsApi(params),
        params.mode === 'publish'
          ? params.syncKb
            ? '已发布到官网，并已请求 CMS→CRM 知识库同步'
            : '已正式发布到官网，并将在 7 天后自动复查 AI 推荐效果'
          : '已推送到官网后台草稿箱'
      ),
    [runAction]
  );

  const cancelJob = useCallback(
    (jobId: string, bizRunId: string) =>
      runAction('cancelJob', () => cancelJobApi(jobId, bizRunId), '已取消后台任务'),
    [runAction]
  );

  const openUrl = useCallback(
    async (url: string) => {
      try {
        await openExternalUrl(url);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : String(err));
      }
    },
    [showNotice]
  );

  const kbSearch = useCallback(
    async (query: string) => {
      const res = await kbSearchApi(selectedProjectId, query);
      return {
        hits: Array.isArray(res.hits) ? res.hits : [],
        count: Number(res.count || 0),
        error: res.error,
      };
    },
    [selectedProjectId]
  );

  const kbListDocuments = useCallback(
    async (search?: string) => {
      const res = await kbDocumentsListApi(selectedProjectId, undefined, search);
      return {
        documents: (Array.isArray(res.documents) ? res.documents : []) as KbDocumentSummary[],
        count: Number(res.count || 0),
      };
    },
    [selectedProjectId]
  );

  const kbSaveDocument = useCallback(
    (doc: { title: string; content: string; domain?: string; lang?: string }) =>
      runAction(
        'kbSave',
        () => kbDocumentsSaveApi(selectedProjectId, doc),
        '已写入 CRM 知识库（权限跟随当前 CRM 登录账号）'
      ),
    [runAction, selectedProjectId]
  );

  const kbSyncFromCms = useCallback(
    () =>
      runAction(
        'kbSyncCms',
        () => kbSyncFromCmsApi(selectedProjectId),
        '已请求从 CMS 同步内容到 CRM 知识库'
      ),
    [runAction, selectedProjectId]
  );

  const refreshSeo = useCallback(
    (gscProperty?: string) =>
      runAction('seoRefresh', () => seoRefreshApi(selectedProjectId, gscProperty), 'SEO 监测已刷新'),
    [runAction, selectedProjectId]
  );

  const importGscPrompts = useCallback(
    () =>
      runAction('seoImport', async () => {
        const res = await seoImportGscPromptsApi(selectedProjectId);
        showNotice('success', res.message || `已导入 ${res.added} 条`);
        return res;
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const runGapPlan = useCallback(
    (preferBizModel = false) =>
      runAction('gapPlan', async () => {
        const res = await gapPlanApi(selectedProjectId, preferBizModel);
        if (res.mode === 'async_biz_model') {
          showNotice('info', '差距计划正在后台生成…');
        } else {
          if (res.plan) setLastGapPlan(res.plan);
          showNotice('success', `已生成夺位计划（机会 ${res.opportunityCount ?? 0}）`);
        }
        return res as { plan?: GapPlan; mode: string; opportunityCount?: number };
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const ensureKeywordPool = useCallback(
    (forceRefresh = false) =>
      runAction('keywordPool', async () => {
        const res = await ensureKeywordPoolApi(selectedProjectId, {
          forceRefresh,
          async: true,
        });
        if (res.mode === 'artifact') {
          showNotice('success', `已读取项目关键词池（${res.lineCount ?? 0} 行）`);
        } else if (res.mode === 'async_biz_model') {
          showNotice('info', '已代跑「关键词池建设」业务模型，完成后自动刷新');
        } else {
          showNotice('success', '关键词池已就绪');
        }
        return res;
      }),
    [runAction, selectedProjectId, showNotice]
  );

  const buildDiagnosisPack = useCallback(
    () =>
      runAction('diagnosisPack', async () => {
        const res = await diagnosisPackApi(selectedProjectId);
        showNotice(
          'success',
          res.mode === 'artifact' ? '诊断包已写入项目工件池' : '诊断包已生成（工件池暂不可用，仅本地）',
        );
        return res;
      }),
    [runAction, selectedProjectId, showNotice],
  );

  const buildResearchSeed = useCallback(
    () =>
      runAction('researchSeed', async () => {
        const res = await researchSeedApi(selectedProjectId);
        showNotice(
          'success',
          res.mode === 'artifact'
            ? '已写入 Prompt 库 / 意图分类 / 选题规划工件'
            : '研究种子已生成（工件池暂不可用，仅本地）',
        );
        return res;
      }),
    [runAction, selectedProjectId, showNotice],
  );

  const scoutAuthority = useCallback(
    () =>
      runAction('authorityScout', async () => {
        const res = await authorityScoutApi(selectedProjectId);
        setLastAuthorityPack({
          authorityPlan: res.authorityPlan,
          mentions: res.mentions,
        });
        showNotice(
          'success',
          res.mode === 'artifact' ? '外部权威计划已写入工件池' : '权威计划已生成（仅本地）',
        );
        return res;
      }),
    [runAction, selectedProjectId, showNotice],
  );

  const buildKnowledgeEntityPack = useCallback(
    () =>
      runAction('knowledgeEntity', async () => {
        const res = await knowledgeEntityPackApi(selectedProjectId);
        setLastKnowledgePack(summarizeKnowledgePack(res));
        showNotice(
          'success',
          res.mode === 'artifact'
            ? '实体/图谱/Schema/一致性工件已写入项目工件池'
            : '知识实体包已生成（工件池暂不可用，仅本地）',
        );
        return res;
      }),
    [runAction, selectedProjectId, showNotice],
  );

  const buildMonthlyReport = useCallback(
    () =>
      runAction('monthlyReport', async () => {
        const res = await monthlyMonitorReportApi(selectedProjectId);
        if (res.monthlyReport) setLastMonthlyReport(res.monthlyReport);
        showNotice(
          'success',
          res.mode === 'artifact'
            ? '月报素材已写入 geo-monthly-report 工件'
            : '月报素材已生成（工件池暂不可用，仅本地）',
        );
        return res;
      }),
    [runAction, selectedProjectId, showNotice],
  );

  const launchAgent = useCallback(
    (req: AgentLaunchRequest) =>
      launchGeoAgent(req, {
        researchSeed: buildResearchSeed,
        knowledgeEntity: buildKnowledgeEntityPack,
        authorityScout: scoutAuthority,
        diagnosisPack: buildDiagnosisPack,
        gapPlan: () => runGapPlan(true),
        visibility: runVisibility,
        techAudit: () => runAudit(),
        monthlyReport: buildMonthlyReport,
        content: generateDraft,
        onMissingQuery: () => showNotice('error', '缺少要攻克的买家问题，无法拉起 geo-content'),
        onUnknown: (kind) => showNotice('error', `未知 Agent 动作：${kind}`),
      }),
    [
      buildResearchSeed,
      buildKnowledgeEntityPack,
      scoutAuthority,
      buildDiagnosisPack,
      runGapPlan,
      runVisibility,
      runAudit,
      buildMonthlyReport,
      generateDraft,
      showNotice,
    ],
  );

  return {
    data,
    selectedProjectId,
    loading,
    busyAction,
    notice,
    lastGapPlan,
    lastAuthorityPack,
    lastKnowledgePack,
    lastMonthlyReport,
    notify: showNotice,
    reload,
    switchProject,
    saveProfile,
    syncFromArtifacts,
    extractFromSite,
    publishTruthToPool,
    addPrompts,
    togglePrompt,
    removePrompt,
    fanoutPrompts,
    runVisibility,
    runAudit,
    writeLocalLlms,
    generateDraft,
    saveDraft,
    removeDraft,
    publishDraftCms,
    cancelJob,
    openUrl,
    kbSearch,
    kbListDocuments,
    kbSaveDocument,
    kbSyncFromCms,
    refreshSeo,
    importGscPrompts,
    runGapPlan,
    ensureKeywordPool,
    buildDiagnosisPack,
    buildResearchSeed,
    scoutAuthority,
    buildKnowledgeEntityPack,
    buildMonthlyReport,
    launchAgent,
  };
}
