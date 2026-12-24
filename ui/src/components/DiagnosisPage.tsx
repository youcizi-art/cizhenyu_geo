import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { geoApi } from '../api/geoApi';
import '../styles/diagnosis.css';
import type { DailyDiagnosisReport, DiagnosisProgressStep, SiteDiagnosisReport, TabKey, WorkspaceSnapshot } from '../types/geo';
import { DailyDiagnosisPanel, isDailyPayload } from './DailyDiagnosisPanel';
import { DiagnosisReportView } from './DiagnosisReportView';
import { DiagnosisScanner } from './DiagnosisScanner';

interface DiagnosisPageProps {
  workspace: WorkspaceSnapshot;
  onNavigate: (tab: TabKey) => void;
  onDiagnosisCompleted: () => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

function isSiteDiagnosisPayload(payload: unknown): payload is SiteDiagnosisReport {
  return Boolean(payload && typeof payload === 'object' && Array.isArray((payload as SiteDiagnosisReport).categories));
}

function isAgentEngine(payload: unknown): boolean {
  return Boolean(payload && typeof payload === 'object' && (payload as { engine?: string }).engine === 'agent');
}

export function DiagnosisPage({ workspace, onNavigate, onDiagnosisCompleted, onNotify }: DiagnosisPageProps) {
  const { projectId, profile, reports, jobs } = workspace;
  const [diagTab, setDiagTab] = useState<'site_check' | 'daily'>('site_check');
  const [urlInput, setUrlInput] = useState(profile.siteUrl || '');
  const [diagMode, setDiagMode] = useState<'site' | 'single'>('single');
  const [forceAgent, setForceAgent] = useState(false);
  const [dailyDays, setDailyDays] = useState<7 | 28>(7);
  const [includePaidDfs, setIncludePaidDfs] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [agentLaunching, setAgentLaunching] = useState(false);
  const [scanTarget, setScanTarget] = useState('');
  const [scanSteps, setScanSteps] = useState<DiagnosisProgressStep[]>([]);
  const [activeSiteReport, setActiveSiteReport] = useState<{ id?: string; data: SiteDiagnosisReport } | null>(null);
  const [activeDailyReport, setActiveDailyReport] = useState<{ id?: string; data: DailyDiagnosisReport } | null>(null);
  const [deletingId, setDeletingId] = useState('');
  const [lastExportPath, setLastExportPath] = useState('');
  const eventSourceRef = useRef<EventSource | null>(null);
  const prevAgentJobStatusRef = useRef<string>('');

  const siteHistory = useMemo(
    () => reports.filter((r) => r.reportType === 'site_diagnosis' && isSiteDiagnosisPayload(r.payload)),
    [reports]
  );
  const dailyHistory = useMemo(
    () => reports.filter((r) => r.reportType === 'daily_diagnosis' && isDailyPayload(r.payload)),
    [reports]
  );

  const agentJob = useMemo(
    () => (jobs || []).find((j) => j.jobKind === 'agent_diagnosis' && (j.status === 'running' || j.status === 'queued')) || null,
    [jobs]
  );
  const latestAgentJob = useMemo(
    () => (jobs || []).find((j) => j.jobKind === 'agent_diagnosis') || null,
    [jobs]
  );

  useEffect(() => {
    setUrlInput(profile.siteUrl || '');
    const latestSite = siteHistory[0];
    setActiveSiteReport(latestSite && isSiteDiagnosisPayload(latestSite.payload) ? { id: latestSite.id, data: latestSite.payload } : null);
    const latestDaily = dailyHistory[0];
    setActiveDailyReport(latestDaily && isDailyPayload(latestDaily.payload) ? { id: latestDaily.id, data: latestDaily.payload } : null);
  }, [projectId]);

  useEffect(() => () => eventSourceRef.current?.close(), []);

  useEffect(() => {
    const status = latestAgentJob?.status || '';
    const prev = prevAgentJobStatusRef.current;
    prevAgentJobStatusRef.current = status;
    if (prev === 'running' && (status === 'completed' || status === 'failed' || status === 'cancelled')) {
      onDiagnosisCompleted();
      if (status === 'completed') {
        onNotify('ok', 'Agent 诊断已完成，报告已写入历史列表');
      } else if (status === 'failed') {
        onNotify('err', latestAgentJob?.message || 'Agent 诊断失败');
      }
    }
  }, [latestAgentJob?.status, latestAgentJob?.message, onDiagnosisCompleted, onNotify]);

  // After bootstrap refresh, open newest report of current tab (covers Agent completion)
  useEffect(() => {
    if (diagTab === 'site_check' && siteHistory[0] && isSiteDiagnosisPayload(siteHistory[0].payload)) {
      if (activeSiteReport?.id !== siteHistory[0].id && latestAgentJob?.status === 'completed') {
        setActiveSiteReport({ id: siteHistory[0].id, data: siteHistory[0].payload });
      }
    }
    if (diagTab === 'daily' && dailyHistory[0] && isDailyPayload(dailyHistory[0].payload)) {
      if (activeDailyReport?.id !== dailyHistory[0].id && latestAgentJob?.status === 'completed') {
        setActiveDailyReport({ id: dailyHistory[0].id, data: dailyHistory[0].payload });
      }
    }
  }, [siteHistory, dailyHistory, diagTab, latestAgentJob?.status]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      onNotify('err', '请先输入目标网站网址');
      return;
    }

    eventSourceRef.current?.close();
    setScanning(true);
    setScanSteps([]);

    if (diagTab === 'daily') {
      setScanTarget(`${trimmed}（近 ${dailyDays} 天多源日常巡检）`);
      const es = new EventSource(geoApi.dailyDiagnosisStreamUrl(projectId, { url: trimmed, days: dailyDays, includePaidDfs }));
      eventSourceRef.current = es;
      es.addEventListener('step', (evt) => {
        try { setScanSteps((prev) => [...prev, JSON.parse((evt as MessageEvent).data) as DiagnosisProgressStep]); } catch { /* ignore */ }
      });
      es.addEventListener('done', (evt) => {
        es.close();
        eventSourceRef.current = null;
        setScanning(false);
        try {
          const res = JSON.parse((evt as MessageEvent).data) as { reportId?: string; report: DailyDiagnosisReport };
          setActiveDailyReport({ id: res.reportId, data: res.report });
          onNotify('ok', `日常诊断完成：红灯 ${res.report.summary.redCount} 项 · 黄灯 ${res.report.summary.yellowCount} 项`);
          onDiagnosisCompleted();
        } catch { onNotify('err', '日常诊断结果解析失败'); }
      });
      es.addEventListener('diag_error', (evt) => {
        es.close();
        eventSourceRef.current = null;
        setScanning(false);
        try { onNotify('err', (JSON.parse((evt as MessageEvent).data) as { error?: string }).error || '日常诊断失败'); } catch { onNotify('err', '日常诊断失败'); }
      });
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED) return;
        es.close();
        eventSourceRef.current = null;
        setScanning(false);
        onNotify('err', '日常诊断连接中断，请确认本地服务正常');
      };
      return;
    }

    setScanTarget(trimmed);
    const streamUrl = geoApi.diagnosisStreamUrl(projectId, trimmed, {
      mode: diagMode,
      forceAgent: diagMode === 'site' && forceAgent,
      includePaidDfs,
    });
    const es = new EventSource(streamUrl);
    eventSourceRef.current = es;
    es.addEventListener('step', (evt) => {
      try { setScanSteps((prev) => [...prev, JSON.parse((evt as MessageEvent).data) as DiagnosisProgressStep]); } catch { /* ignore */ }
    });
    es.addEventListener('done', (evt) => {
      es.close();
      eventSourceRef.current = null;
      setScanning(false);
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { reportId?: string; report: SiteDiagnosisReport };
        setActiveSiteReport({ id: payload.reportId, data: payload.report });
        onNotify('ok', `诊断完成：综合得分 ${payload.report.totalScore} 分（${payload.report.grade.label}）`);
        onDiagnosisCompleted();
      } catch { onNotify('err', '诊断结果解析失败，请重试'); }
    });
    es.addEventListener('diag_error', (evt) => {
      es.close();
      eventSourceRef.current = null;
      setScanning(false);
      try { onNotify('err', (JSON.parse((evt as MessageEvent).data) as { error?: string }).error || '站点诊断失败'); } catch { onNotify('err', '站点诊断失败'); }
    });
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) return;
      es.close();
      eventSourceRef.current = null;
      setScanning(false);
      onNotify('err', '实时诊断连接中断，请确认本地服务正常后重试');
    };
  };

  const handleAgentDiagnosis = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      onNotify('err', '请先输入目标网站网址');
      return;
    }
    if (agentJob || agentLaunching) {
      onNotify('err', 'Agent 诊断任务进行中，请稍候');
      return;
    }
    setAgentLaunching(true);
    try {
      const res = await geoApi.runAgentDiagnosis(projectId, trimmed, {
        kind: diagTab === 'daily' ? 'daily' : 'site',
        mode: diagMode,
        days: dailyDays,
        includePaidDfs,
      });
      onNotify('ok', res.job?.message || '已启动 Agent 诊断（产出与规则引擎同格式报告）');
      onDiagnosisCompleted();
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : String(err));
    } finally {
      setAgentLaunching(false);
    }
  };

  const handleExportSiteHistory = async (reportId: string, format: 'html' | 'md', title: string) => {
    try {
      const res = await geoApi.downloadReport(projectId, reportId, format, title);
      if (res.cancelled) return;
      setLastExportPath(res.filePath);
      onNotify('ok', `报告已保存至：${res.filePath}`);
    } catch (err) {
      onNotify('err', String((err as Error)?.message || err));
    }
  };

  const handleDeleteSiteHistory = async (reportId: string) => {
    if (deletingId) return;
    setDeletingId(reportId);
    try {
      await geoApi.deleteReport(projectId, reportId);
      if (activeSiteReport?.id === reportId) {
        const next = siteHistory.find((r) => r.id !== reportId);
        setActiveSiteReport(next && isSiteDiagnosisPayload(next.payload) ? { id: next.id, data: next.payload } : null);
      }
      onNotify('ok', '已删除该条历史诊断记录');
      onDiagnosisCompleted();
    } catch (err) {
      onNotify('err', String((err as Error)?.message || err));
    } finally {
      setDeletingId('');
    }
  };

  const busy = scanning || agentLaunching;

  return (
    <div className="dx-page">
      <section className="dx-hero">
        <div className="gf-between" style={{ marginBottom: 14 }}>
          <div>
            <div className="dx-hero-eyebrow">
              {diagTab === 'site_check'
                ? 'SEO · GEO 站内技术诊断 · 真实抓取'
                : '运营基础数据巡检 · 已授权源实测'}
            </div>
            <h1 className="dx-hero-title">基础诊断</h1>
          </div>
          <div className="dx-seg" role="tablist" aria-label="诊断类型">
            <button
              type="button"
              className={`dx-seg-btn ${diagTab === 'site_check' ? 'active' : ''}`}
              disabled={busy}
              onClick={() => setDiagTab('site_check')}
            >
              站点技术体检
            </button>
            <button
              type="button"
              className={`dx-seg-btn ${diagTab === 'daily' ? 'active' : ''}`}
              disabled={busy}
              onClick={() => setDiagTab('daily')}
            >
              日常运营诊断
            </button>
          </div>
        </div>

        <p className="dx-hero-sub">
          {diagTab === 'site_check'
            ? '「开始诊断」由规则引擎自动抓取打分；「Agent诊断」交给 Agent 用工具实测，但产出同一格式报告，共用历史列表（可查看 / 导出 / 删除）。约束条件（单页 / 整站）会一并传给 Agent。'
            : '「开始日常诊断」由程序巡检已授权数据源；「Agent诊断」由 Agent 实测并返回同格式日常报告。近 7 / 28 天与付费抽检选项会传给 Agent。'}
        </p>

        <form className="dx-search-shell" onSubmit={handleSubmit}>
          <span className="dx-search-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
          </span>
          <input
            type="text"
            className="dx-url-input"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder={diagTab === 'site_check' ? '请输入网页或官网网址，例如 https://ycz.me' : '请输入主站网址，例如 https://ycz.me'}
            disabled={busy}
          />
          <div className="dx-search-actions">
            <button type="submit" className="dx-start-btn" disabled={busy || !urlInput.trim()}>
              <span>{scanning ? '正在诊断…' : diagTab === 'daily' ? '开始日常诊断' : '开始诊断'}</span>
            </button>
            <button
              type="button"
              className="dx-start-btn secondary"
              disabled={busy || Boolean(agentJob) || !urlInput.trim()}
              onClick={() => void handleAgentDiagnosis()}
            >
              <span>{agentLaunching || agentJob ? 'Agent 诊断中…' : 'Agent诊断'}</span>
            </button>
          </div>
        </form>

        {(agentJob || agentLaunching) ? (
          <div className="dx-agent-progress" role="status">
            <strong>Agent 诊断进行中</strong>
            <div style={{ marginTop: 4 }}>
              {agentJob?.message ||
                (diagTab === 'daily'
                  ? `正在按近 ${dailyDays} 天约束执行日常诊断…`
                  : `正在按${diagMode === 'site' ? '整站' : '单页'}约束执行站点诊断…`)}
            </div>
            <div style={{ marginTop: 4, fontSize: 12, opacity: 0.85 }}>
              完成后写入与规则引擎相同的报告格式，并出现在下方历史列表中。
            </div>
          </div>
        ) : null}

        {diagTab === 'site_check' ? (
          <div className="gf-between" style={{ marginTop: 16 }}>
            <div className="gf-row" style={{ gap: 14 }}>
              <div className="dx-seg" role="radiogroup" aria-label="体检模式">
                <button type="button" className={`dx-seg-btn ${diagMode === 'single' ? 'active' : ''}`} disabled={busy} onClick={() => setDiagMode('single')}>
                  单页诊断
                </button>
                <button type="button" className={`dx-seg-btn ${diagMode === 'site' ? 'active' : ''}`} disabled={busy} onClick={() => setDiagMode('site')}>
                  整站诊断
                </button>
              </div>
              {diagMode === 'site' ? (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#475569', cursor: 'pointer', userSelect: 'none' }}>
                  <input type="checkbox" checked={forceAgent} disabled={busy} onChange={(e) => setForceAgent(e.target.checked)} />
                  <span>始终启用 Agent 复核</span>
                </label>
              ) : null}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#475569', cursor: 'pointer', userSelect: 'none' }}>
                <input type="checkbox" checked={includePaidDfs} disabled={busy} onChange={(e) => setIncludePaidDfs(e.target.checked)} />
                <span>可选实验：DataForSEO 增强（按量计费；完整外链/权重/排名下一期）</span>
              </label>
            </div>
            <div className="dx-flow-bar" style={{ marginTop: 0 }}>
              <span className="dx-flow-step"><span className="dx-flow-num">1</span>抓取源码</span>
              <span className="dx-flow-arrow">→</span>
              <span className="dx-flow-step"><span className="dx-flow-num">2</span>{diagMode === 'site' ? '识别结构' : '协议检测'}</span>
              <span className="dx-flow-arrow">→</span>
              <span className="dx-flow-step"><span className="dx-flow-num">3</span>站内技术分析</span>
              <span className="dx-flow-arrow">→</span>
              <span className="dx-flow-step"><span className="dx-flow-num">4</span>生成报告</span>
            </div>
          </div>
        ) : (
          <div className="gf-between" style={{ marginTop: 16 }}>
            <div className="gf-row" style={{ gap: 14 }}>
              <div className="dx-seg" role="radiogroup" aria-label="对比周期">
                <button type="button" className={`dx-seg-btn ${dailyDays === 7 ? 'active' : ''}`} disabled={busy} onClick={() => setDailyDays(7)}>
                  近 7 天对比
                </button>
                <button type="button" className={`dx-seg-btn ${dailyDays === 28 ? 'active' : ''}`} disabled={busy} onClick={() => setDailyDays(28)}>
                  近 28 天对比
                </button>
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#475569', cursor: 'pointer', userSelect: 'none' }}>
                <input type="checkbox" checked={includePaidDfs} disabled={busy} onChange={(e) => setIncludePaidDfs(e.target.checked)} />
                <span>含 DataForSEO AI 抽检（按量计费，默认免费档关闭）</span>
              </label>
            </div>
            <span style={{ fontSize: 12, color: '#64748b' }}>只需输入主站地址，无需模板识别</span>
          </div>
        )}
      </section>

      {lastExportPath ? (
        <div className="dx-card" style={{ padding: '12px 18px', background: '#f0fdf4', borderColor: '#bbf7d0' }}>
          <div className="gf-between">
            <div style={{ fontSize: 13, color: '#166534', wordBreak: 'break-all' }}>
              <strong>✓ 报告已保存至：</strong>
              <span style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>{lastExportPath}</span>
            </div>
            <div className="gf-row" style={{ gap: 8 }}>
              <button type="button" className="gf-btn sm primary" onClick={() => void geoApi.revealReportFile(lastExportPath)}>打开所在文件夹</button>
              <button type="button" className="gf-btn sm" onClick={() => setLastExportPath('')}>关闭</button>
            </div>
          </div>
        </div>
      ) : null}

      {diagTab === 'daily' ? (
        <DailyDiagnosisPanel
          workspace={workspace}
          running={scanning}
          scanTarget={scanTarget}
          steps={scanSteps}
          active={activeDailyReport}
          onSelectReport={setActiveDailyReport}
          onNavigate={onNavigate}
          onCompleted={onDiagnosisCompleted}
          onNotify={onNotify}
          onExportSaved={setLastExportPath}
        />
      ) : (
        <>
          {scanning ? <DiagnosisScanner targetUrl={scanTarget} steps={scanSteps} /> : null}
          {!scanning && activeSiteReport ? (
            <DiagnosisReportView
              projectId={projectId}
              siteKey={profile.siteKey}
              reportId={activeSiteReport.id}
              report={activeSiteReport.data}
              onNavigate={onNavigate}
              onNotify={onNotify}
              onExportSaved={setLastExportPath}
            />
          ) : null}
          {!scanning && !activeSiteReport ? (
            <div className="dx-card" style={{ textAlign: 'center', padding: '52px 24px' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 17, color: '#0f172a' }}>输入官网地址，开始站内 SEO · GEO 技术体检</h3>
              <p className="gf-help" style={{ maxWidth: 560, margin: '0 auto', fontSize: 13.5, lineHeight: 1.65 }}>
                规则引擎与 Agent 产出同一格式报告，都会进入下方历史列表，可查看、导出与删除。
              </p>
            </div>
          ) : null}
          {!scanning && siteHistory.length > 0 ? (
            <section className="dx-card">
              <div className="dx-section-head">
                <div>
                  <h3 className="dx-section-title">历史诊断记录</h3>
                  <p className="dx-section-sub">规则引擎与 Agent 报告共用此列表；标题含「Agent」表示为工具实测。</p>
                </div>
              </div>
              <table className="gf-table">
                <thead>
                  <tr>
                    <th>诊断对象</th>
                    <th>结果摘要</th>
                    <th style={{ width: 90 }}>引擎</th>
                    <th style={{ width: 165 }}>时间</th>
                    <th style={{ width: 255 }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {siteHistory.map((r) => {
                    const isCurrent = activeSiteReport?.id === r.id;
                    const agent = isAgentEngine(r.payload);
                    return (
                      <tr key={r.id}>
                        <td><strong>{r.title}</strong></td>
                        <td style={{ fontSize: 13, color: '#475569' }}>{r.summary}</td>
                        <td>{agent ? <span className="gf-pill info">Agent</span> : <span className="gf-pill">规则</span>}</td>
                        <td style={{ fontSize: 12.5, color: '#64748b' }}>{new Date(r.createdAt).toLocaleString()}</td>
                        <td>
                          <div className="gf-row" style={{ gap: 6 }}>
                            {isCurrent ? (
                              <span className="dx-current-badge" aria-current="true">当前查看</span>
                            ) : (
                              <button
                                type="button"
                                className="gf-btn sm"
                                onClick={() => {
                                  if (isSiteDiagnosisPayload(r.payload)) setActiveSiteReport({ id: r.id, data: r.payload });
                                }}
                              >
                                查看
                              </button>
                            )}
                            <button type="button" className="gf-btn sm" onClick={() => void handleExportSiteHistory(r.id, 'html', r.title)}>导出</button>
                            <button type="button" className="gf-btn sm dx-btn-danger-ghost" disabled={deletingId === r.id} onClick={() => void handleDeleteSiteHistory(r.id)}>
                              {deletingId === r.id ? '删除中…' : '删除'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
