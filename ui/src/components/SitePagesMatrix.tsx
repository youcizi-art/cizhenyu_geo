import { Fragment, useState } from 'react';
import type { SiteDiagnosisReport } from '../types/geo';

interface SitePagesMatrixProps {
  report: SiteDiagnosisReport;
}

function scoreColor(score: number): string {
  if (score >= 85) return '#059669';
  if (score >= 70) return '#2563eb';
  if (score >= 50) return '#d97706';
  return '#dc2626';
}

function sourceLabel(src: string): { text: string; cls: string } {
  if (src === 'cms') return { text: 'CMS 资产', cls: 'gf-pill ok' };
  if (src === 'dsh') return { text: 'dsh Agent', cls: 'gf-pill info' };
  if (src === 'opencode') return { text: 'OpenCode', cls: 'gf-pill info' };
  return { text: '规则识别', cls: 'gf-pill neutral' };
}

function priorityBadge(p: 'P0' | 'P1' | 'P2'): { text: string; cls: string } {
  if (p === 'P0') return { text: '紧急', cls: 'gf-pill danger' };
  if (p === 'P1') return { text: '建议', cls: 'gf-pill warn' };
  return { text: '进阶', cls: 'gf-pill info' };
}

/**
 * 整站模板抽检矩阵 + 全站模板级共性缺陷归因视图
 */
export function SitePagesMatrix({ report }: SitePagesMatrixProps) {
  const [expandedUrl, setExpandedUrl] = useState<string>('');
  const pages = report.pageResults || [];
  const summary = report.siteSummary;
  const systemic = report.systemicIssues || [];

  if (!summary || pages.length === 0) return null;

  return (
    <>
      <section className="dx-card">
        <div className="dx-section-head">
          <div>
            <h3 className="dx-section-title">整站模板抽检矩阵（实测 {summary.auditedPageCount} 页 / 发现 {summary.totalDiscovered} 页）</h3>
            <p className="dx-section-sub">
              识别类型：{summary.siteType} · 覆盖 {summary.templateCount} 类页面模板 · 平均 TTFB {summary.avgTtfbMs} ms · {summary.agentNote}
            </p>
          </div>
          <span className={`gf-pill ${summary.agentUsed ? 'info' : 'neutral'}`}>
            {summary.agentUsed ? `已启用 ${summary.agentEngine} Agent 复核` : '规则引擎直出'}
          </span>
        </div>

        <table className="gf-table">
          <thead>
            <tr>
              <th style={{ width: 135 }}>模板类型</th>
              <th>抽检网址</th>
              <th style={{ width: 95 }}>识别方式</th>
              <th style={{ width: 120 }}>状态 / 耗时</th>
              <th style={{ width: 72 }}>得分</th>
              <th>主要缺口</th>
              <th style={{ width: 82 }}>明细</th>
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => {
              const src = sourceLabel(p.source);
              const isOpen = expandedUrl === p.url;
              return (
                <Fragment key={p.url}>
                  <tr>
                    <td>
                      <strong style={{ color: '#0f172a' }}>{p.templateLabel}</strong>
                    </td>
                    <td style={{ fontSize: 12.5, color: '#334155', wordBreak: 'break-all' }}>{p.url}</td>
                    <td><span className={src.cls}>{src.text}</span></td>
                    <td style={{ fontSize: 12.5, color: '#475569' }}>
                      HTTP {p.statusCode || '—'} · {p.ttfbMs}ms
                    </td>
                    <td>
                      <strong style={{ fontSize: 15, color: scoreColor(p.totalScore), fontVariantNumeric: 'tabular-nums' }}>
                        {p.totalScore}
                      </strong>
                    </td>
                    <td style={{ fontSize: 12.5, color: '#475569' }}>{p.topGap}</td>
                    <td>
                      <button
                        type="button"
                        className="gf-btn sm"
                        onClick={() => setExpandedUrl(isOpen ? '' : p.url)}
                      >
                        {isOpen ? '收起' : '展开'}
                      </button>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr>
                      <td colSpan={7} style={{ background: '#f8fafc', padding: '14px 16px' }}>
                        <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>
                          归类依据：{p.reason} · 正文约 {p.effectiveWords} 词 · 已配 Schema：{p.schemaTypes.join('、') || '无'}
                        </div>
                        <div className="gf-row" style={{ gap: 8 }}>
                          {p.categories.map((cat) => (
                            <span key={cat.key} className="gf-pill neutral" style={{ background: '#ffffff', border: '1px solid #e2e8f0' }}>
                              <span style={{ color: '#475569' }}>{cat.name}</span>
                              <strong style={{ color: scoreColor(cat.score), marginLeft: 4 }}>{cat.score}</strong>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>

      {systemic.length > 0 ? (
        <section className="dx-card">
          <div className="dx-section-head">
            <div>
              <h3 className="dx-section-title">全站模板级共性缺陷（改 1 次模板全站生效）</h3>
              <p className="dx-section-sub">以下问题在 50% 以上抽检模板页中同时出现，优先在公共布局/模板层修复收益最高</p>
            </div>
          </div>
          <div className="dx-rec-list">
            {systemic.map((s) => {
              const badge = priorityBadge(s.priority);
              return (
                <div key={s.key} className={`dx-rec-item ${s.priority}`}>
                  <div className="gf-between">
                    <div className="gf-row" style={{ gap: 8 }}>
                      <span className={badge.cls}>{badge.text}</span>
                      <strong style={{ fontSize: 14, color: '#0f172a' }}>{s.category} · {s.label}</strong>
                    </div>
                    <span className="gf-pill neutral">
                      影响 {s.affectedCount}/{s.totalPages} 页（{s.affectedPercent}%）
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.6 }}>{s.action}</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    涉及模板：{s.affectedTemplates.join('、')}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </>
  );
}
