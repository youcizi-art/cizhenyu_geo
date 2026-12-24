import { useEffect, useMemo, useState } from 'react';
import { geoApi } from '../api/geoApi';
import type { DailyDiagnosisReport, DiagnosisProgressStep, TabKey, WorkspaceSnapshot } from '../types/geo';
import { DiagnosisScanner } from './DiagnosisScanner';

interface DailyDiagnosisPanelProps {
  workspace: WorkspaceSnapshot;
  running: boolean;
  scanTarget: string;
  steps: DiagnosisProgressStep[];
  active: { id?: string; data: DailyDiagnosisReport } | null;
  onSelectReport: (item: { id?: string; data: DailyDiagnosisReport } | null) => void;
  onNavigate: (tab: TabKey) => void;
  onCompleted: () => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
  onExportSaved: (filePath: string) => void;
}

export function isDailyPayload(p: unknown): p is DailyDiagnosisReport {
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
 * 基础诊断 · 日常运营数据巡检结果与历史（共用顶部网址输入）
 */
export function DailyDiagnosisPanel({
  workspace,
  running,
  scanTarget,
  steps,
  active,
  onSelectReport,
  onNavigate,
  onCompleted,
  onNotify,
  onExportSaved,
}: DailyDiagnosisPanelProps) {
  const { projectId, profile, reports } = workspace;
  const [deletingId, setDeletingId] = useState('');

  const history = useMemo(
    () => reports.filter((r) => r.reportType === 'daily_diagnosis' && isDailyPayload(r.payload)),
    [reports]
  );

  useEffect(() => {
    if (!active && history[0] && isDailyPayload(history[0].payload)) {
      onSelectReport({ id: history[0].id, data: history[0].payload });
    }
  }, [projectId]);

  const handleExport = async (reportId: string, format: 'html' | 'md', title: string) => {
    try {
      const res = await geoApi.downloadReport(projectId, reportId, format, title);
      if (res.cancelled) return;
      onExportSaved(res.filePath);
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
        onSelectReport(next && isDailyPayload(next.payload) ? { id: next.id, data: next.payload } : null);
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
      {running ? <DiagnosisScanner targetUrl={scanTarget} steps={steps} /> : null}

      {!running && !active ? (
        <div className="dx-card" style={{ textAlign: 'center', padding: '52px 24px' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 17, color: '#0f172a' }}>输入主站网址，开始日常诊断</h3>
          <p className="gf-help" style={{ maxWidth: 560, margin: '0 auto', fontSize: 13.5, lineHeight: 1.65 }}>
            「开始日常诊断」由程序巡检；「Agent诊断」由 Agent 实测。两者产出同格式报告，共用下方历史列表（可查看 / 导出 / 删除）。
          </p>
        </div>
      ) : null}

      {!running && active ? (
        <>
          <section className="dx-card">
            <div className="gf-between" style={{ marginBottom: 14 }}>
              <div className="gf-row" style={{ gap: 10 }}>
                <span className="gf-pill danger">紧急告警 {active.data.summary.redCount}</span>
                <span className="gf-pill warn">波动关注 {active.data.summary.yellowCount}</span>
                <span className="gf-pill ok">正常达标 {active.data.summary.greenCount}</span>
                <span style={{ fontSize: 12.5, color: '#64748b' }}>
                  目标：{active.data.siteUrl || profile.siteUrl} · 已接入 {active.data.summary.connectedCount}/{active.data.summary.totalSources} 个数据源
                  {active.data.engine === 'agent' ? ' · Agent' : ' · 规则引擎'} · {new Date(active.data.createdAt).toLocaleString()}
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
              <p className="gf-help">本次已接入数据源未发现高危异常。</p>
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
            <div>
              <h3 className="dx-section-title">历史日常诊断记录</h3>
              <p className="dx-section-sub">规则引擎与 Agent 报告共用此列表；标题含「Agent」表示为工具实测。</p>
            </div>
          </div>
          <table className="gf-table">
            <thead>
              <tr>
                <th>巡检标题</th>
                <th>摘要</th>
                <th style={{ width: 90 }}>引擎</th>
                <th style={{ width: 165 }}>时间</th>
                <th style={{ width: 245 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {history.map((r) => {
                const isCur = active?.id === r.id;
                const agent = Boolean(r.payload && typeof r.payload === 'object' && (r.payload as { engine?: string }).engine === 'agent');
                return (
                  <tr key={r.id}>
                    <td><strong>{r.title}</strong></td>
                    <td style={{ fontSize: 13, color: '#475569' }}>{r.summary}</td>
                    <td>{agent ? <span className="gf-pill info">Agent</span> : <span className="gf-pill">规则</span>}</td>
                    <td style={{ fontSize: 12.5, color: '#64748b' }}>{new Date(r.createdAt).toLocaleString()}</td>
                    <td>
                      <div className="gf-row" style={{ gap: 6 }}>
                        {isCur ? (
                          <span className="dx-current-badge">当前查看</span>
                        ) : (
                          <button type="button" className="gf-btn sm" onClick={() => { if (isDailyPayload(r.payload)) onSelectReport({ id: r.id, data: r.payload }); }}>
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
