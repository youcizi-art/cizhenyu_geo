import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { geoApi } from '../api/geoApi';
import '../styles/diagnosis.css';
import type { DiagnosisProgressStep, SiteDiagnosisReport, TabKey, WorkspaceSnapshot } from '../types/geo';
import { DailyDiagnosisPanel } from './DailyDiagnosisPanel';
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

export function DiagnosisPage({ workspace, onNavigate, onDiagnosisCompleted, onNotify }: DiagnosisPageProps) {
  const { projectId, profile, reports } = workspace;
  const [diagTab, setDiagTab] = useState<'site_check' | 'daily'>('site_check');
  const [urlInput, setUrlInput] = useState(profile.siteUrl || '');
  const [diagMode, setDiagMode] = useState<'site' | 'single'>('single');
  const [forceAgent, setForceAgent] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanTarget, setScanTarget] = useState('');
  const [scanSteps, setScanSteps] = useState<DiagnosisProgressStep[]>([]);
  const [activeReport, setActiveReport] = useState<{ id?: string; data: SiteDiagnosisReport } | null>(null);
  const [deletingId, setDeletingId] = useState('');
  const [lastExportPath, setLastExportPath] = useState('');
  const eventSourceRef = useRef<EventSource | null>(null);

  const historyReports = useMemo(
    () => reports.filter((r) => r.reportType === 'site_diagnosis' && isSiteDiagnosisPayload(r.payload)),
    [reports]
  );

  useEffect(() => {
    setUrlInput(profile.siteUrl || '');
    const latest = historyReports[0];
    if (latest && isSiteDiagnosisPayload(latest.payload)) {
      setActiveReport({ id: latest.id, data: latest.payload });
    } else {
      setActiveReport(null);
    }
  }, [projectId]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const handleStartDiagnosis = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      onNotify('err', '请先输入要诊断的网站网址');
      return;
    }

    eventSourceRef.current?.close();
    setScanning(true);
    setScanTarget(trimmed);
    setScanSteps([]);

    const streamUrl = geoApi.diagnosisStreamUrl(projectId, trimmed, {
      mode: diagMode,
      forceAgent: diagMode === 'site' && forceAgent,
    });
    const es = new EventSource(streamUrl);
    eventSourceRef.current = es;

    es.addEventListener('step', (evt) => {
      try {
        const step = JSON.parse((evt as MessageEvent).data) as DiagnosisProgressStep;
        setScanSteps((prev) => [...prev, step]);
      } catch {
        // 忽略单条解析异常
      }
    });

    es.addEventListener('done', (evt) => {
      es.close();
      eventSourceRef.current = null;
      setScanning(false);
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { reportId?: string; report: SiteDiagnosisReport };
        setActiveReport({ id: payload.reportId, data: payload.report });
        onNotify('ok', `诊断完成：综合得分 ${payload.report.totalScore} 分（${payload.report.grade.label}）`);
        onDiagnosisCompleted();
      } catch {
        onNotify('err', '诊断结果解析失败，请重试');
      }
    });

    es.addEventListener('diag_error', (evt) => {
      es.close();
      eventSourceRef.current = null;
      setScanning(false);
      try {
        const errObj = JSON.parse((evt as MessageEvent).data) as { error?: string };
        onNotify('err', errObj.error || '站点诊断失败');
      } catch {
        onNotify('err', '站点诊断失败，请检查网址是否可访问');
      }
    });

    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) return;
      es.close();
      eventSourceRef.current = null;
      setScanning(false);
      onNotify('err', '实时诊断连接中断，请确认本地服务正常后重试');
    };
  };

  const handleExportHistory = async (reportId: string, format: 'html' | 'md', title: string) => {
    try {
      const res = await geoApi.downloadReport(projectId, reportId, format, title);
      if (res.cancelled) return;
      setLastExportPath(res.filePath);
      onNotify('ok', `报告已保存至：${res.filePath}`);
    } catch (err) {
      onNotify('err', String((err as Error)?.message || err));
    }
  };

  const handleDeleteHistory = async (reportId: string) => {
    if (deletingId) return;
    setDeletingId(reportId);
    try {
      await geoApi.deleteReport(projectId, reportId);
      if (activeReport?.id === reportId) {
        const next = historyReports.find((r) => r.id !== reportId);
        setActiveReport(next && isSiteDiagnosisPayload(next.payload) ? { id: next.id, data: next.payload } : null);
      }
      onNotify('ok', '已删除该条历史诊断记录');
      onDiagnosisCompleted();
    } catch (err) {
      onNotify('err', String((err as Error)?.message || err));
    } finally {
      setDeletingId('');
    }
  };

  return (
    <div className="dx-page">
      {/* 顶部分层切换：站点体检（单页/整站） vs 日常运营诊断（多源巡检） */}
      <div className="gf-subtabs" style={{ marginBottom: -6 }}>
        <button
          type="button"
          className={`gf-subtab ${diagTab === 'site_check' ? 'active' : ''}`}
          onClick={() => setDiagTab('site_check')}
        >
          <span className="gf-dot" style={{ background: '#2563eb' }} />
          站点体检（单页 / 整站）
        </button>
        <button
          type="button"
          className={`gf-subtab ${diagTab === 'daily' ? 'active' : ''}`}
          onClick={() => setDiagTab('daily')}
        >
          <span className="gf-dot" style={{ background: '#059669' }} />
          日常运营诊断（多源巡检）
        </button>
      </div>

      {diagTab === 'daily' ? (
        <DailyDiagnosisPanel
          workspace={workspace}
          onNavigate={onNavigate}
          onCompleted={onDiagnosisCompleted}
          onNotify={onNotify}
        />
      ) : (
        <>
      {/* 极简浅色诊断入口：一个网址输入框 + 一个开始诊断按钮 */}
      <section className="dx-hero">
        <div className="dx-hero-eyebrow">本地直连实时探测 · 九大 GEO / AIO 维度</div>
        <h1 className="dx-hero-title">网站 GEO 智能诊断</h1>
        <p className="dx-hero-sub">
          输入目标网页 URL，本地引擎将直连抓取页面源码、Schema 标签、AI 爬虫策略与内容结构，生成完整可读的优化诊断报告。
        </p>

        <form className="dx-search-shell" onSubmit={handleStartDiagnosis}>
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
            placeholder="请输入网站网址，例如 https://ycz.me"
            disabled={scanning}
          />
          <button type="submit" className="dx-start-btn" disabled={scanning || !urlInput.trim()}>
            <span>{scanning ? '正在诊断…' : '开始诊断'}</span>
          </button>
        </form>

        <div className="gf-between" style={{ marginTop: 16 }}>
          <div className="gf-row" style={{ gap: 14 }}>
            <div className="dx-seg" role="radiogroup" aria-label="诊断模式">
              <button
                type="button"
                className={`dx-seg-btn ${diagMode === 'single' ? 'active' : ''}`}
                disabled={scanning}
                onClick={() => setDiagMode('single')}
              >
                单页诊断
              </button>
              <button
                type="button"
                className={`dx-seg-btn ${diagMode === 'site' ? 'active' : ''}`}
                disabled={scanning}
                onClick={() => setDiagMode('site')}
              >
                整站诊断
              </button>
            </div>

            {diagMode === 'site' ? (
              <label
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#475569', cursor: 'pointer', userSelect: 'none' }}
                title="默认仅在站点路径模糊/扁平时自动调用内嵌 Agent（优先 dsh，次选 opencode）；勾选后强制复核模板归类"
              >
                <input
                  type="checkbox"
                  checked={forceAgent}
                  disabled={scanning}
                  onChange={(e) => setForceAgent(e.target.checked)}
                />
                <span>高级：始终启用 Agent 复核（优先 dsh，次选 opencode）</span>
              </label>
            ) : null}
          </div>

          <div className="dx-flow-bar" style={{ marginTop: 0 }}>
            <span className="dx-flow-step"><span className="dx-flow-num">1</span>抓取源码</span>
            <span className="dx-flow-arrow">→</span>
            <span className="dx-flow-step"><span className="dx-flow-num">2</span>{diagMode === 'site' ? '识别模板' : '协议检测'}</span>
            <span className="dx-flow-arrow">→</span>
            <span className="dx-flow-step"><span className="dx-flow-num">3</span>{diagMode === 'site' ? '批量九维' : '九维分析'}</span>
            <span className="dx-flow-arrow">→</span>
            <span className="dx-flow-step"><span className="dx-flow-num">4</span>生成报告</span>
          </div>
        </div>
      </section>

      {lastExportPath ? (
        <div className="dx-card" style={{ padding: '12px 18px', background: '#f0fdf4', borderColor: '#bbf7d0' }}>
          <div className="gf-between">
            <div style={{ fontSize: 13, color: '#166534', wordBreak: 'break-all' }}>
              <strong>✓ 报告已保存至：</strong>
              <span style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>{lastExportPath}</span>
            </div>
            <div className="gf-row" style={{ gap: 8 }}>
              <button type="button" className="gf-btn sm primary" onClick={() => void geoApi.revealReportFile(lastExportPath)}>
                打开所在文件夹
              </button>
              <button type="button" className="gf-btn sm" onClick={() => setLastExportPath('')}>
                关闭
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 实时扫描动画 */}
      {scanning ? <DiagnosisScanner targetUrl={scanTarget} steps={scanSteps} /> : null}

      {/* 诊断报告主体 */}
      {!scanning && activeReport ? (
        <DiagnosisReportView
          projectId={projectId}
          reportId={activeReport.id}
          report={activeReport.data}
          onNavigate={onNavigate}
          onNotify={onNotify}
          onExportSaved={setLastExportPath}
        />
      ) : null}

      {/* 首次空状态 */}
      {!scanning && !activeReport ? (
        <div className="dx-card" style={{ textAlign: 'center', padding: '52px 24px' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 17, color: '#0f172a' }}>输入官网地址，立即获取全面 GEO 体检报告</h3>
          <p className="gf-help" style={{ maxWidth: 520, margin: '0 auto', fontSize: 13.5, lineHeight: 1.65 }}>
            系统将在数秒内完成真实抓取与 60+ 项指标校验，直观展示 AI 搜索就绪漏斗、风险热力图、Schema 缺口与分阶段整改路线。
          </p>
        </div>
      ) : null}

      {/* 历史诊断记录 */}
      {!scanning && historyReports.length > 0 ? (
        <section className="dx-card">
          <div className="dx-section-head">
            <div>
              <h3 className="dx-section-title">本项目历史诊断记录</h3>
              <p className="dx-section-sub">点击任意记录可立即切换回看，或直接导出交付文件。</p>
            </div>
          </div>
          <table className="gf-table">
            <thead>
              <tr>
                <th>诊断对象</th>
                <th>结果摘要</th>
                <th style={{ width: 165 }}>时间</th>
                <th style={{ width: 255 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {historyReports.map((r) => {
                const isCurrent = activeReport?.id === r.id;
                return (
                  <tr key={r.id}>
                    <td><strong>{r.title}</strong></td>
                    <td style={{ fontSize: 13, color: '#475569' }}>{r.summary}</td>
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
                              if (isSiteDiagnosisPayload(r.payload)) setActiveReport({ id: r.id, data: r.payload });
                            }}
                          >
                            查看
                          </button>
                        )}
                        <button
                          type="button"
                          className="gf-btn sm"
                          onClick={() => void handleExportHistory(r.id, 'html', r.title)}
                        >
                          导出
                        </button>
                        <button
                          type="button"
                          className="gf-btn sm dx-btn-danger-ghost"
                          disabled={deletingId === r.id}
                          onClick={() => void handleDeleteHistory(r.id)}
                        >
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
