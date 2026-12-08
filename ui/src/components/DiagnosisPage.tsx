import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { geoApi } from '../api/geoApi';
import '../styles/diagnosis.css';
import type { DiagnosisProgressStep, SiteDiagnosisReport, TabKey, WorkspaceSnapshot } from '../types/geo';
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
  const [urlInput, setUrlInput] = useState(profile.siteUrl || '');
  const [scanning, setScanning] = useState(false);
  const [scanTarget, setScanTarget] = useState('');
  const [scanSteps, setScanSteps] = useState<DiagnosisProgressStep[]>([]);
  const [activeReport, setActiveReport] = useState<{ id?: string; data: SiteDiagnosisReport } | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const historyReports = useMemo(
    () => reports.filter((r) => r.reportType === 'site_diagnosis' && isSiteDiagnosisPayload(r.payload)),
    [reports]
  );

  // 切换项目或初始加载时，同步默认网址与最近一次诊断报告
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

    const streamUrl = geoApi.diagnosisStreamUrl(projectId, trimmed);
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

  return (
    <div>
      {/* 极简诊断入口：一个网址输入框 + 一个开始诊断按钮 */}
      <section className="dx-hero">
        <h1 className="dx-hero-title">网站 GEO / AI 搜索一键诊断</h1>
        <p className="dx-hero-sub">
          输入任意官网网址，实时探测网站在 AI 搜索中的抓取放行、结构化数据、内容可引用性与性能表现，并输出可落地的优化清单。
        </p>

        <form className="dx-search-bar" onSubmit={handleStartDiagnosis}>
          <input
            type="text"
            className="dx-url-input"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="请输入网站网址，例如 https://ycz.me"
            disabled={scanning}
          />
          <button type="submit" className="dx-start-btn" disabled={scanning || !urlInput.trim()}>
            {scanning ? '正在深度扫描…' : '开始诊断'}
          </button>
        </form>

        <div className="dx-hero-tags">
          <span className="dx-hero-tag">AI 访问性</span>
          <span className="dx-hero-tag">AIO 核心结构</span>
          <span className="dx-hero-tag">SEO 基础</span>
          <span className="dx-hero-tag">结构化数据</span>
          <span className="dx-hero-tag">GEO 本地化</span>
          <span className="dx-hero-tag">可抓取性</span>
          <span className="dx-hero-tag">内容可引用性</span>
          <span className="dx-hero-tag">社交与展示</span>
          <span className="dx-hero-tag">性能与安全</span>
        </div>
      </section>

      {/* 实时扫描动画 */}
      {scanning ? <DiagnosisScanner targetUrl={scanTarget} steps={scanSteps} /> : null}

      {/* 诊断报告主体 */}
      {!scanning && activeReport ? (
        <DiagnosisReportView
          projectId={projectId}
          reportId={activeReport.id}
          report={activeReport.data}
          onNavigate={onNavigate}
        />
      ) : null}

      {/* 首次空状态 */}
      {!scanning && !activeReport ? (
        <div className="gf-card" style={{ textAlign: 'center', padding: '44px 24px' }}>
          <h3 style={{ marginTop: 0 }}>输入网址并点击「开始诊断」</h3>
          <p className="gf-help" style={{ maxWidth: 520, margin: '8px auto 0' }}>
            系统将真实访问目标网站，检测 9 大维度共 60+ 项核心指标，几秒内生成清晰易懂的诊断评分报告与优先整改建议。
          </p>
        </div>
      ) : null}

      {/* 历史诊断记录切换（仅在有记录时展示） */}
      {!scanning && historyReports.length > 0 ? (
        <section className="gf-card">
          <h3 style={{ marginTop: 0, marginBottom: 10 }}>本项目历史诊断记录</h3>
          <table className="gf-table">
            <thead>
              <tr>
                <th>诊断对象</th>
                <th>结果摘要</th>
                <th style={{ width: 165 }}>时间</th>
                <th style={{ width: 170 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {historyReports.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.title}</strong></td>
                  <td style={{ fontSize: 12.5 }}>{r.summary}</td>
                  <td style={{ fontSize: 12 }}>{new Date(r.createdAt).toLocaleString()}</td>
                  <td>
                    <div className="gf-row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className={`gf-btn sm ${activeReport?.id === r.id ? 'primary' : ''}`}
                        onClick={() => {
                          if (isSiteDiagnosisPayload(r.payload)) setActiveReport({ id: r.id, data: r.payload });
                        }}
                      >
                        {activeReport?.id === r.id ? '当前查看' : '查看'}
                      </button>
                      <a className="gf-btn sm" href={geoApi.reportExportUrl(projectId, r.id, 'html')} target="_blank" rel="noreferrer">
                        导出
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
