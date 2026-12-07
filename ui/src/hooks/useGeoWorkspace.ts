import { useCallback, useEffect, useState } from 'react';
import { geoApi } from '../api/geoApi';
import type { BootstrapResponse } from '../types/geo';

function initialProjectIdFromUrl(): string {
  try {
    return new URLSearchParams(window.location.search).get('projectId') || '';
  } catch {
    return '';
  }
}

export function useGeoWorkspace() {
  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProjectIdFromUrl);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4500);
  }, []);

  const reload = useCallback(
    async (projectIdOverride?: string) => {
      const targetId = projectIdOverride !== undefined ? projectIdOverride : selectedProjectId;
      try {
        const res = await geoApi.bootstrap(targetId);
        setData(res);
        const resolvedId = res.workspace?.projectId || targetId || '';
        if (resolvedId && resolvedId !== selectedProjectId) setSelectedProjectId(resolvedId);
      } catch (err) {
        notify('err', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [notify, selectedProjectId]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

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
      setSelectedProjectId(pid);
      setLoading(true);
      await reload(pid);
    },
    [reload]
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
