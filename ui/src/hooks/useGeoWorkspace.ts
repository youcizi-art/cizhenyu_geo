/**
 * GEO 工作台核心业务状态与操作自定义 Hook
 * 封装项目切换、自动轮询后台业务模型任务、全局轻提示与业务动作调度。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addPromptsApi,
  cancelJobApi,
  deleteDraftApi,
  deletePromptApi,
  extractProfileFromSiteApi,
  fanoutPromptsApi,
  fetchBootstrap,
  generateDraftApi,
  openExternalUrl,
  publishDraftToCmsApi,
  publishTruthArtifactApi,
  runTechAuditApi,
  runVisibilityCheckApi,
  saveDraftApi,
  saveProfileApi,
  syncProfileFromArtifactsApi,
  updatePromptApi,
  writeLocalLlmsTxtApi,
} from '../api/geoApi';
import type {
  BootstrapResponse,
  ContentDraft,
  ProjectProfile,
  TrackingPrompt,
} from '../types/geo';

export interface ToastNotice {
  type: 'success' | 'error' | 'info';
  text: string;
}

/**
 * 管理整个 GEO 工作台的项目快照、加载态与领域动作
 */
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

  const showNotice = useCallback((type: ToastNotice['type'], text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const reload = useCallback(
    async (targetProjectId?: string, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const pid = targetProjectId ?? selectedProjectId;
        const res = await fetchBootstrap(pid || undefined);
        setData(res);
        setSelectedProjectId(res.workspace.projectId);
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

  // 当存在运行中的后台随包模型任务时，每 3.5 秒静默刷新一次快照
  const hasRunningJobs = useMemo(
    () => Boolean(data?.workspace.jobs.some((j) => j.status === 'running')),
    [data]
  );

  useEffect(() => {
    if (!hasRunningJobs) return undefined;
    const timer = window.setInterval(() => {
      void reload(selectedProjectId, true);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [hasRunningJobs, reload, selectedProjectId]);

  const switchProject = useCallback(
    async (nextProjectId: string) => {
      setSelectedProjectId(nextProjectId);
      const url = new URL(window.location.href);
      url.searchParams.set('projectId', nextProjectId);
      window.history.replaceState({}, '', url.toString());
      await reload(nextProjectId);
    },
    [reload]
  );

  const runAction = useCallback(
    async <T,>(actionKey: string, fn: () => Promise<T>, successMsg?: string): Promise<T | null> => {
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
      runAction('saveProfile', () => saveProfileApi(selectedProjectId, profile), '企业可信事实档案已保存'),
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
        '已从官网提取品牌标题、产品线索与认证词'
      ),
    [runAction, selectedProjectId]
  );

  const publishTruthToPool = useCallback(
    () =>
      runAction(
        'publishTruth',
        () => publishTruthArtifactApi(selectedProjectId),
        '已将可信事实档案归档至项目工件池，供下游业务模型共享'
      ),
    [runAction, selectedProjectId]
  );

  const addPrompts = useCallback(
    (items: Array<Partial<TrackingPrompt>>) =>
      runAction(
        'addPrompts',
        async () => {
          const res = await addPromptsApi(selectedProjectId, items);
          showNotice('success', `成功新增 ${res.added} 条买家追踪提问`);
          return res;
        }
      ),
    [runAction, selectedProjectId, showNotice]
  );

  const togglePrompt = useCallback(
    (id: string, patch: Partial<TrackingPrompt>) =>
      runAction('updatePrompt', () => updatePromptApi(id, patch)),
    [runAction]
  );

  const removePrompt = useCallback(
    (id: string) => runAction('deletePrompt', () => deletePromptApi(id), '已移除该条提问'),
    [runAction]
  );

  const fanoutPrompts = useCallback(
    (countries: string[], preferBizModel: boolean) =>
      runAction('fanout', async () => {
        const res = await fanoutPromptsApi(selectedProjectId, countries, preferBizModel);
        if (res.mode === 'async_biz_model') {
          showNotice('info', '已启动随包业务模型后台裂变任务，完成后将自动入库');
        } else {
          showNotice('success', `买家多角色提问裂变完成，新增 ${res.added ?? 0} 条高意图提问`);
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
        'AI 搜索可见性探测已完成并更新机会池'
      ),
    [runAction, selectedProjectId]
  );

  const runAudit = useCallback(
    (siteUrl?: string) =>
      runAction(
        'techAudit',
        () => runTechAuditApi(selectedProjectId, siteUrl),
        '独立站 6 维 AEO 技术就绪度诊断完成'
      ),
    [runAction, selectedProjectId]
  );

  const writeLocalLlms = useCallback(
    (siteKey: string, llmsTxt: string) =>
      runAction(
        'writeLlms',
        async () => {
          const res = await writeLocalLlmsTxtApi(siteKey, llmsTxt);
          showNotice('success', `已写入本地站点：${res.filePath}`);
          return res;
        }
      ),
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
          showNotice('info', '已提交随包业务模型撰写夺位内容，可在顶栏查看实时进度');
        } else {
          showNotice('success', 'GEO 夺位文章已生成并完成质量门禁校验');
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
        '草稿已保存并重新核算质量门禁得分'
      ),
    [runAction, selectedProjectId]
  );

  const removeDraft = useCallback(
    (id: string) => runAction('deleteDraft', () => deleteDraftApi(id), '草稿已删除'),
    [runAction]
  );

  const publishDraftCms = useCallback(
    (params: { draftId: string; siteKey: string; collection: string; mode: 'draft' | 'publish' }) =>
      runAction(
        'publishCms',
        () => publishDraftToCmsApi(params),
        params.mode === 'publish'
          ? '已正式发布至 Payload CMS 并开启 7 天后可见性自动复测！'
          : '已推送至 Payload CMS 草稿箱'
      ),
    [runAction]
  );

  const cancelJob = useCallback(
    (jobId: string, bizRunId: string) =>
      runAction('cancelJob', () => cancelJobApi(jobId, bizRunId), '已中止后台任务'),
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

  return {
    data,
    selectedProjectId,
    loading,
    busyAction,
    notice,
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
  };
}
