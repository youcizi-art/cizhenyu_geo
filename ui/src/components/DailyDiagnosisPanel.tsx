import { useEffect, useMemo, useRef, useState } from 'react';
import { geoApi } from '../api/geoApi';
import type { DailyDiagnosisReport, DiagnosisProgressStep, TabKey, WorkspaceSnapshot } from '../types/geo';
import { DiagnosisScanner } from './DiagnosisScanner';

interface DailyDiagnosisPanelProps {
  workspace: WorkspaceSnapshot;
  onNavigate: (tab: TabKey) => void;
  onCompleted: () => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

function isDailyPayload(p: unknown): p is DailyDiagnosisReport {
  return Boolean(p && typeof p === 'object' && Array.isArray((p as DailyDiagnosisReport).sources));
}

function sourcePill(status: string): { cls: string; text: string } {
  if (status === 'ok') return { cls: 'gf-pill ok', text: '已连接' };
  if (status === 'unconfigured') return { cls: 'gf-pill neutral', text: '未配置' };
  return { cls: 'gf-pill warn', text: '异常' };
}

function alertStyle(level: 'red' | 'yellow' | 'green'): { cls: string; label: string; border: string } {
  if (level === 'red') return { cls: 'gf-pill danger', label: '紧急告警', border: 'P0' };
  if (level === 'yellow') return { cls: 'gf-pill warn', label: '波动关注', border: 'P1' };
  return { cls: 'gf-pill ok', label: '状态良好', border: 'P2' };
}

/**
 * 多源日常运营诊断面板（直连 Deploy 工具箱：GSC / Bing / GA4 / Google Ads / GEO / Crawl4AI 优先）
 */
export function DailyDiagnosisPanel({ workspace, onNavigate, onCompleted, onNotify }: DailyDiagnosisPanelProps) {
  const { projectId, profile, reports } = workspace;
  const [days, setDays] = useState<7 | 28>(7);
  const [includePaidDfs, setIncludePaidDfs] = useState(false);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<DiagnosisProgressStep[]>([]);
  const [active, setActive] = useState<{ id?: string; data: DailyDiagnosisReport } | null>(null);
  const [exportPath, setExportPath] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const esRef = useRef<EventSource | null>(null);

  const history = useMemo(
    () => reports.filter((r) => r.reportType === 'daily_diagnosis' && isDailyPayload(r.payload)),
    [reports]
  );

  useEffect(() => {
    const latest = history[0];
    setActive(latest && isDailyPayload(latest.payload) ? { id: latest.id, data: latest.payload } : null);
  }, [projectId]);

  useEffect(() => () => esRef.current?.close(), []);

  const handleRun = () => {
    esRef.current?.close();
    setRunning(true);
    setSteps([]);
    const es = new EventSource(geoApi.dailyDiagnosisStreamUrl(projectId, { days, includePaidDfs }));
    esRef.current = es;

    es.addEventListener('step', (evt) => {
      try {
        const st = JSON.parse((evt as MessageEvent).data) as DiagnosisProgressStep;
        setSteps((prev) => [...prev, st]);
      } catch {
        // ignore
      }
    });

    es.addEventListener('done', (evt) => {
      es.close();
      esRef.current = null;
      setRunning(false);
      try {
        const res = JSON.parse((evt as MessageEvent).data) as { reportId?: string; report: DailyDiagnosisReport };
        setActive({ id: res.reportId, data: res.report });
        onNotify('ok', `日常诊断完成：红灯 ${res.report.summary.redCount} 项 · 黄灯 ${res.report.summary.yellowCount} 项`);
        onCompleted();
      } catch {
        onNotify('err', '日常诊断结果解析失败');
      }
    });

    es.addEventListener('diag_error', (evt) => {
      es.close();
      esRef.current = null;
      setRunning(false);
      try {
        const err = JSON.parse((evt as MessageEvent).data) as { error?: string };
        onNotify('err', err.error || '日常诊断执行失败');
      } catch {
        onNotify('err', '日常诊断执行失败');
      }
    });

    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) return;
      es.close();
      esRef.current = null;
      setRunning(false);
      onNotify('err', '日常诊断连接中断，请检查本地服务状态');
    };
  };

  const handleExport = async (reportId: string, format: 'html' | 'md', title: string) => {
    try {
      const res = await geoApi.downloadReport(projectId, reportId, format, title);
      if (res.cancelled) return;
      setExportPath(res.filePath);
      onNotify('ok', `日常报告已保存至：${res.filePath}`);
    } catch (err) {
      onNotify('err', String((err as Error)?.message || err));
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    try {
      await geoApi.deleteReport(projectId, id);
      if (active?.id === id) {
        const next = history.find((r) => r.id !== id);
        setActive(next && isDailyPayload(next.payload) ? { id: next.id, data: next.payload } : null);
      }
      onNotify('ok', '已删除该条日常诊断记录');
      onCompleted();
    } catch (err) {
      onNotify('err', String((err as Error)?.message || err));
    } finally {
      setDeletingId('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="dx-hero" style={{ padding: '28px 34px' }}>
        <div className="dx-hero-eyebrow">直连 Deploy 工具箱 · 6 大真实运营数据源</div>
        <h1 className="dx-hero-title">GEO + SEO 日常运营诊断</h1>
        <p className="dx-hero-sub">
          一键并行巡检 GSC、Bing Webmaster、GA4、Google Ads、本地 GEO 监测与 Crawl4AI 现网渲染（Firecrawl 仅兜底），自动识别流量异动、AI 引流、高流量零转化页与高转化反哺词。
        </p>

        <div className="gf-between" style={{ gap: 14 }}>
          <div className="gf-row" style={{ gap: 14 }}>
            <div className="dx-seg" role="radiogroup" aria-label="对比周期">
              <button type="button" className={`dx-seg-btn ${days === 7 ? 'active' : ''}`} disabled={running} onClick={() => setDays(7)}>
                近 7 天对比
              </button>
              <button type="button" className={`dx-seg-btn ${days === 28 ? 'active' : ''}`} disabled={running} onClick={() => setDays(28)}>
                近 28 天对比
              </button>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#475569', cursor: 'pointer' }}>
              <input type="checkbox" checked={includePaidDfs} disabled={running} onChange={(e) => setIncludePaidDfs(e.target.checked)} />
              <span>含 DataForSEO AI 抽检（按量计费，默认免费档关闭）</span>
            </label>
          </div>

          <button type="button" className="dx-start-btn" disabled={running} onClick={handleRun}>
            {running ? '正在多源巡检…' : '开始日常诊断'}
          </button>
        </div>
      </section>

      {exportPath ? (
        <div className="dx-card" style={{ padding: '12px 18px', background: '#f0fdf4', borderColor: '#bbf7d0' }}>
          <div className="gf-between">
            <div style={{ fontSize: 13, color: '#166534', wordBreak: 'break-all' }}>
              <strong>✓ 已保存至：</strong>
              <span style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>{exportPath}</span>
            </div>
            <div className="gf-row" style={{ gap: 8 }}>
              <button type="button" className="gf-btn sm primary" onClick={() => void geoApi.revealReportFile(exportPath)}>打开所在文件夹</button>
              <button type="button" className="gf-btn sm" onClick={() => setExportPath('')}>关闭</button>
            </div>
          </div>
        </div>
      ) : null}

      {running ? <DiagnosisScanner targetUrl={`${profile.brandName || profile.siteUrl || '当前项目'}（近 ${days} 天多源巡检）`} steps={steps} /> : null}

      {!running && active ? (
        <>
          <section className="dx-card">
            <div className="gf-between" style={{ marginBottom: 14 }}>
              <div className="gf-row" style={{ gap: 10 }}>
                <span className="gf-pill danger">紧急告警 {active.data.summary.redCount}</span>
                <span className="gf-pill warn">波动关注 {active.data.summary.yellowCount}</span>
                <span className="gf-pill ok">正常达标 {active.data.summary.greenCount}</span>
                <span style={{ fontSize: 12.5, color: '#64748b' }}>
                  已接入 {active.data.summary.connectedCount}/{active.data.summary.totalSources} 个数据源 · {new Date(active.data.createdAt).toLocaleString()}
                </span>
              </div>
              {active.id ? (
                <div className="gf-row" style={{ gap: 8 }}>
                  <button type="button" className="gf-btn sm primary" onClick={() => void handleExport(active.id!, 'html', `${profile.brandName || 'GEO'}-日常诊断`)}>
                    导出 HTML
                  </button>
                  <button type="button" className="gf-btn sm" onClick={() => void handleExport(active.id!, 'md', `${profile.brandName || 'GEO'}-日常诊断`)}>
                    下载 MD
                  </button>
                </div>
              ) : null}
            </div>

            <div className="dx-three-col">
              {active.data.kpis.map((k) => (
                <div key={k.key} className="dx-kpi-item">
                  <div style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>{k.label}</div>
                  <div className="dx-kpi-val" style={{ color: '#0f172a', fontSize: 22 }}>{k.value}</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>{k.sub}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="dx-card">
            <div className="dx-section-head">
              <div>
                <h3 className="dx-section-title">今日告警与待办清单</h3>
                <p className="dx-section-sub">基于真实环比数据与跨源交叉分析自动生成，点击右侧按钮可直接进入对应工作台处理</p>
              </div>
            </div>
            {active.data.alerts.length === 0 ? (
              <p className="gf-help">本次已接入数据源未发现高危异常。若部分工具显示“未配置”，请在磁帧鱼工具箱完成授权后重跑。</p>
            ) : (
              <div className="dx-rec-list">
                {active.data.alerts.map((a, idx) => {
                  const st = alertStyle(a.level);
                  return (
                    <div key={idx} className={`dx-rec-item ${st.border}`}>
                      <div className="gf-between">
                        <div className="gf-row" style={{ gap: 8 }}>
                          <span className={st.cls}>{st.label}</span>
                          <strong style={{ fontSize: 14, color: '#0f172a' }}>{a.module} · {a.title}</strong>
                        </div>
                        {a.actionLabel && a.actionTab ? (
                          <button type="button" className="gf-btn sm" onClick={() => onNavigate(a.actionTab as TabKey)}>
                            {a.actionLabel}
                          </button>
                        ) : null}
                      </div>
                      <div style={{ fontSize: 13, color: '#475569' }}>{a.detail}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="dx-card">
            <div className="dx-section-head">
              <div>
                <h3 className="dx-section-title">Deploy 工具箱数据源连接状态</h3>
                <p className="dx-section-sub">未授权的工具自动跳过并明示，绝不编造虚假指标</p>
              </div>
            </div>
            <table className="gf-table">
              <thead>
                <tr>
                  <th style={{ width: 220 }}>数据源</th>
                  <th style={{ width: 90 }}>状态</th>
                  <th>实测摘要</th>
                </tr>
              </thead>
              <tbody>
                {active.data.sources.map((s) => {
                  const pill = sourcePill(s.status);
                  return (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong></td>
                      <td><span className={pill.cls}>{pill.text}</span></td>
                      <td style={{ fontSize: 13, color: '#475569' }}>{s.summary}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </>
      ) : null}

      {!running && history.length > 0 ? (
        <section className="dx-card">
          <div className="dx-section-head">
            <h3 className="dx-section-title">历史日常诊断记录</h3>
          </div>
          <table className="gf-table">
            <thead>
              <tr>
                <th>巡检标题</th>
                <th>摘要</th>
                <th style={{ width: 165 }}>时间</th>
                <th style={{ width: 245 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {history.map((r) => {
                const isCur = active?.id === r.id;
                return (
                  <tr key={r.id}>
                    <td><strong>{r.title}</strong></td>
                    <td style={{ fontSize: 13, color: '#475569' }}>{r.summary}</td>
                    <td style={{ fontSize: 12.5, color: '#64748b' }}>{new Date(r.createdAt).toLocaleString()}</td>
                    <td>
                      <div className="gf-row" style={{ gap: 6 }}>
                        {isCur ? (
                          <span className="dx-current-badge">当前查看</span>
                        ) : (
                          <button type="button" className="gf-btn sm" onClick={() => { if (isDailyPayload(r.payload)) setActive({ id: r.id, data: r.payload }); }}>
                            查看
                          </button>
                        )}
                        <button type="button" className="gf-btn sm" onClick={() => void handleExport(r.id, 'html', r.title)}>导出</button>
                        <button type="button" className="gf-btn sm dx-btn-danger-ghost" disabled={deletingId === r.id} onClick={() => void handleDelete(r.id)}>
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
    </div>
  );
}
