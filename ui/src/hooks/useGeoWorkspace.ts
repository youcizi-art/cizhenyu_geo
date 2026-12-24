import { useCallback, useEffect, useRef, useState } from 'react';
import { geoApi } from '../api/geoApi';
import type { BootstrapResponse } from '../types/geo';

function initialProjectIdFromUrl(): string {
  try {
    return new URLSearchParams(window.location.search).get('projectId') || '';
  } catch {
    return '';
  }
}

function syncProjectIdToUrl(projectId: string) {
  try {
    const url = new URL(window.location.href);
    if (projectId) url.searchParams.set('projectId', projectId);
    else url.searchParams.delete('projectId');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore
  }
}

export function useGeoWorkspace() {
  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProjectIdFromUrl);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const selectedRef = useRef(selectedProjectId);
  selectedRef.current = selectedProjectId;

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4500);
  }, []);

  const reload = useCallback(
    async (projectIdOverride?: string) => {
      const targetId = projectIdOverride !== undefined ? projectIdOverride : selectedRef.current;
      try {
        const res = await geoApi.bootstrap(targetId);
        setData(res);
        const resolvedId = res.workspace?.projectId || targetId || '';
        if (resolvedId) {
          setSelectedProjectId(resolvedId);
          syncProjectIdToUrl(resolvedId);
        }
        return res;
      } catch (err) {
        notify('err', err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setLoading(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    void reload();
    // 仅首次挂载拉取；后续切换走 switchProject / runAction
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasRunningJobs = Boolean(data?.workspace?.jobs?.some((j) => j.status === 'running'));
  useEffect(() => {
    if (!hasRunningJobs) return;
    const timer = window.setInterval(() => void reload(), 4500);
    return () => window.clearInterval(timer);
  }, [hasRunningJobs, reload]);

  const runAction = useCallback(
    async <T,>(key: string, fn: () => Promise<T>, successText?: string): Promise<T | null> => {
      setBusyAction(key);
      try {
        const result = await fn();
        if (successText) notify('ok', successText);
        await reload();
        return result;
      } catch (err) {
        notify('err', err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setBusyAction('');
      }
    },
    [notify, reload]
  );

  const switchProject = useCallback(
    async (pid: string) => {
      const nextId = String(pid || '').trim();
      if (!nextId) return;
      if (nextId === selectedRef.current && data?.workspace?.projectId === nextId) {
        notify('ok', '已是当前项目');
        return;
      }
      setSelectedProjectId(nextId);
      syncProjectIdToUrl(nextId);
      setLoading(true);
      const res = await reload(nextId);
      if (!res?.workspace) {
        notify('err', '切换项目失败：未加载到工作区数据');
        return;
      }
      const name =
        res.workspace.profile?.brandName ||
        res.workspace.profile?.projectName ||
        res.projects?.find((p) => p.id === res.workspace?.projectId)?.name ||
        res.workspace.projectId;
      notify('ok', `已切换到项目「${name}」`);
    },
    [data?.workspace?.projectId, notify, reload]
  );

  return {
    data,
    selectedProjectId,
    loading,
    busyAction,
    notice,
    notify,
    reload,
    runAction,
    switchProject,
  };
}
