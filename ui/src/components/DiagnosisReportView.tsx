import { useState } from 'react';
import { geoApi } from '../api/geoApi';
import '../styles/diagnosis-report.css';
import type { SiteDiagnosisReport, TabKey } from '../types/geo';
import { OffsiteDiagnosisSection } from './OffsiteDiagnosisSection';
import { SitePagesMatrix } from './SitePagesMatrix';

interface DiagnosisReportViewProps {
  projectId: string;
  siteKey?: string;
  reportId?: string;
  report: SiteDiagnosisReport;
  onNavigate: (tab: TabKey) => void;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
  onExportSaved?: (filePath: string) => void;
}

function scoreColor(score: number): string {
  if (score >= 85) return '#059669';
  if (score >= 70) return '#2563eb';
  if (score >= 50) return '#d97706';
  return '#dc2626';
}

function pillClass(status: 'pass' | 'warn' | 'fail'): string {
  if (status === 'pass') return 'gf-pill ok';
  if (status === 'warn') return 'gf-pill warn';
  return 'gf-pill danger';
}

function priorityBadge(p: 'P0' | 'P1' | 'P2'): { text: string; cls: string } {
  if (p === 'P0') return { text: '紧急', cls: 'gf-pill danger' };
  if (p === 'P1') return { text: '建议', cls: 'gf-pill warn' };
  return { text: '进阶', cls: 'gf-pill info' };
}

/**
 * 站点九维 GEO 诊断高质感报告视图
 * 融合：执行综述 + 四大核心指标 + 就绪漏斗与风险热力图 + Schema 核验 + 九维细项 + 三阶段行动路线 + HTML 证据清单
 */
export function DiagnosisReportView({ projectId, siteKey, reportId, report, onNavigate, onNotify, onExportSaved }: DiagnosisReportViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'issues'>('all');
  const [exporting, setExporting] = useState<'' | 'html' | 'md'>('');

  const handleExport = async (format: 'html' | 'md') => {
    if (!reportId || exporting) return;
    setExporting(format);
    try {
      const res = await geoApi.downloadReport(projectId, reportId, format, `${report.hostname}-GEO诊断报告`);
      if (res.cancelled) return;
      onExportSaved?.(res.filePath);
      onNotify?.('ok', `报告已保存至：${res.filePath}`);
    } catch (err) {
      onNotify?.('err', String((err as Error)?.message || err));
    } finally {
      setExporting('');
    }
  };
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, report.totalScore)) / 100) * circumference;
  const ringStroke = scoreColor(report.totalScore);
  const ev = report.evidence;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* 一、AI 诊断综述 + 环形总分卡 */}
      <section className="dx-card">
        <div className="dx-exec-grid">
          <div>
            <div className="gf-row" style={{ gap: 10, marginBottom: 8 }}>
              <span className="gf-pill info">
                {report.mode === 'site' && (report.pageResults?.length || 0) > 1 ? '整站实时诊断结果' : '单页实时诊断结果'}
              </span>
              <span style={{ fontSize: 12.5, color: '#64748b' }}>
                {ev.finalUrl || report.targetUrl} · 耗时 {report.durationMs} ms · {new Date(report.createdAt).toLocaleString()}
              </span>
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 20, color: '#0f172a', letterSpacing: '-0.01em' }}>
              {report.hostname} — GEO 诊断综述
            </h2>
            <p style={{ margin: 0, fontSize: 14, color: '#475569', lineHeight: 1.7 }}>{report.grade.verdict}</p>

            <div className="dx-priority-callout">
              <strong style={{ color: '#1d4ed8' }}>最优先动作：</strong>
              {report.priorityAction}
            </div>

            <div className="dx-sg-grid">
              <div className="dx-sg-box">
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#059669', marginBottom: 8 }}>已具备优势</div>
                {report.strengths.map((s, idx) => (
                  <div key={idx} style={{ fontSize: 13, color: '#334155', marginBottom: 5, lineHeight: 1.55 }}>
                    ✓ {s}
                  </div>
                ))}
              </div>
              <div className="dx-sg-box">
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#d97706', marginBottom: 8 }}>主要缺口</div>
                {report.gaps.map((g, idx) => (
                  <div key={idx} style={{ fontSize: 13, color: '#334155', marginBottom: 5, lineHeight: 1.55 }}>
                    • {g}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <aside className="dx-score-aside">
            <div className="dx-ring-wrap">
              <svg width="132" height="132" viewBox="0 0 132 132">
                <circle cx="66" cy="66" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="10" />
                <circle
                  cx="66"
                  cy="66"
                  r={radius}
                  fill="none"
                  stroke={ringStroke}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={offset}
                  transform="rotate(-90 66 66)"
                />
              </svg>
              <div className="dx-ring-center">
                <div className="dx-ring-score" style={{ color: ringStroke }}>{report.totalScore}</div>
                <div className="dx-ring-label">综合评分 / 100</div>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <span className={`gf-pill ${report.grade.tone}`} style={{ fontSize: 13, padding: '3px 12px' }}>
                GEO 评级：{report.grade.label}
              </span>
            </div>
            {reportId ? (
              <div className="gf-row" style={{ marginTop: 16, justifyContent: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="gf-btn sm primary"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport('html')}
                >
                  {exporting === 'html' ? '导出中…' : '导出 HTML'}
                </button>
                <button
                  type="button"
                  className="gf-btn sm"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport('md')}
                >
                  {exporting === 'md' ? '导出中…' : '下载 MD'}
                </button>
              </div>
            ) : null}
          </aside>
        </div>
      </section>

      {/* 一点五、四大诊断方向独立评分 + 站外 SEO/GEO 技术底座 + 一键修复资产 */}
      <OffsiteDiagnosisSection
        projectId={projectId}
        siteKey={siteKey}
        pillars={report.pillars}
        offsite={report.offsite}
        recommendedAssets={report.recommendedAssets}
        onNavigate={onNavigate}
        onNotify={onNotify}
      />

      {/* 二、四大 GEO 核心指标（参考 GEORankHub 多维卡片） */}
      {report.coreMetrics && report.coreMetrics.length > 0 ? (
        <section className="dx-kpi-grid">
          {report.coreMetrics.map((m) => (
            <div key={m.key} className="dx-kpi-item">
              <div style={{ fontSize: 13, fontWeight: 600, color: '#475569' }}>{m.label}</div>
              <div className="dx-kpi-val" style={{ color: scoreColor(m.score) }}>{m.score}%</div>
              <div className="gf-bar-track">
                <div className="gf-bar-fill" style={{ width: `${m.score}%`, background: scoreColor(m.score) }} />
              </div>
              <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>{m.detail}</div>
            </div>
          ))}
        </section>
      ) : null}

      {/* 整站模板抽检矩阵与全站共性缺陷（整站模式下自动呈现） */}
      <SitePagesMatrix report={report} />

      {/* 三、GEO 就绪漏斗 + 风险热力图 */}
      <div className="dx-two-col">
        <section className="dx-card">
          <div className="dx-section-head">
            <div>
              <h3 className="dx-section-title">GEO 就绪漏斗</h3>
              <p className="dx-section-sub">页面从被 AI 抓取到被稳定引用的 5 阶推进链</p>
            </div>
          </div>
          {report.funnel.map((step, idx) => (
            <div key={step.key} className="dx-funnel-row">
              <div style={{ width: 24, height: 24, borderRadius: '50%', background: '#eff6ff', color: '#2563eb', fontWeight: 700, fontSize: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                {idx + 1}
              </div>
              <div style={{ width: 84, fontSize: 13, fontWeight: 600, color: '#0f172a', flexShrink: 0 }}>{step.label}</div>
              <div style={{ flex: 1 }}>
                <div className="gf-bar-track">
                  <div className="gf-bar-fill" style={{ width: `${step.score}%`, background: scoreColor(step.score) }} />
                </div>
                <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 3 }}>{step.desc}</div>
              </div>
              <div style={{ width: 42, textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: scoreColor(step.score) }}>
                {step.score}%
              </div>
            </div>
          ))}
        </section>

        <section className="dx-card">
          <div className="dx-section-head">
            <div>
              <h3 className="dx-section-title">风险热力图</h3>
              <p className="dx-section-sub">当前最值得优先修复的低分具体信号</p>
            </div>
          </div>
          {report.risks.length === 0 ? (
            <p className="gf-help">未发现明显低分风险项，整体表现优秀。</p>
          ) : (
            <div className="dx-risk-grid">
              {report.risks.map((r) => (
                <div key={r.key} className={`dx-risk-tile ${r.level}`}>
                  <div className="gf-between" style={{ marginBottom: 4 }}>
                    <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>{r.category || '诊断项'}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: scoreColor(r.score) }}>{r.value || `${r.score}分`}</span>
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>{r.name}</div>
                  <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.5 }}>{r.topIssue}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 四、Schema 标签检测结果（已检测到 vs 建议补充） */}
      {report.schemaAudit ? (
        <section className="dx-card">
          <div className="dx-section-head">
            <div>
              <h3 className="dx-section-title">Schema 结构化标签核验</h3>
              <p className="dx-section-sub">从页面真实 HTML 源码提取 JSON-LD 实体声明</p>
            </div>
          </div>
          <div className="dx-two-col">
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#059669', marginBottom: 10 }}>
                已检测到（{report.schemaAudit.detected.length} 项）
              </div>
              {report.schemaAudit.detected.length === 0 ? (
                <p className="gf-help" style={{ margin: 0 }}>暂未在首页检测到有效 JSON-LD 结构化标记。</p>
              ) : (
                <div className="gf-row" style={{ gap: 8 }}>
                  {report.schemaAudit.detected.map((t) => (
                    <span key={t} className="dx-schema-chip ok">@type: &quot;{t}&quot;</span>
                  ))}
                </div>
              )}
            </div>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#d97706', marginBottom: 10 }}>
                建议补充（{report.schemaAudit.missing.length} 项）
              </div>
              {report.schemaAudit.missing.length === 0 ? (
                <p className="gf-help" style={{ margin: 0 }}>核心推荐 Schema 类型已全部覆盖。</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {report.schemaAudit.missing.map((m) => (
                    <div key={m.type} className="gf-row" style={{ gap: 10 }}>
                      <span className="dx-schema-chip miss">{m.type}</span>
                      <span style={{ fontSize: 12.5, color: '#475569' }}>{m.desc}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : null}

      {/* 五、九大核心维度完整矩阵（支持一键只看待优化项） */}
      <section>
        <div className="dx-section-head">
          <div>
            <h3 className="dx-section-title">九大维度详细体检矩阵</h3>
            <p className="dx-section-sub">鼠标悬停任意条目可查看通俗优化说明，全部数据来自本地直连实测</p>
          </div>
          <div className="dx-seg">
            <button type="button" className={`dx-seg-btn ${filterMode === 'all' ? 'active' : ''}`} onClick={() => setFilterMode('all')}>
              全部检测项
            </button>
            <button type="button" className={`dx-seg-btn ${filterMode === 'issues' ? 'active' : ''}`} onClick={() => setFilterMode('issues')}>
              仅看待优化项
            </button>
          </div>
        </div>

        <div className="dx-three-col">
          {report.categories.map((cat) => {
            const visibleItems = filterMode === 'issues' ? cat.items.filter((i) => i.status !== 'pass') : cat.items;
            return (
              <div key={cat.key} className="dx-cat-card">
                <div className="dx-cat-head">
                  <div>
                    <strong style={{ fontSize: 15, color: '#0f172a' }}>{cat.name}</strong>
                    <span style={{ fontSize: 12, color: '#94a3b8', marginLeft: 6 }}>{cat.enName}</span>
                  </div>
                  <span style={{ fontWeight: 700, fontSize: 15, fontVariantNumeric: 'tabular-nums', color: scoreColor(cat.score) }}>
                    {cat.score} 分
                  </span>
                </div>
                {visibleItems.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#059669', padding: '12px 0' }}>✓ 该维度所有检测项均已达标</div>
                ) : (
                  <div>
                    {visibleItems.map((item) => (
                      <div key={item.key} className="dx-check-row" title={item.tip}>
                        <span style={{ color: '#334155' }}>{item.label}</span>
                        <span className={pillClass(item.status)}>{item.value}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 六、三阶段行动路线（P0 / P1 / P2） */}
      {report.roadmap && report.roadmap.length > 0 ? (
        <section className="dx-card">
          <div className="dx-section-head">
            <div>
              <h3 className="dx-section-title">三阶段行动路线</h3>
              <p className="dx-section-sub">把诊断结果转化为团队可执行的推进节奏</p>
            </div>
            <div className="gf-row" style={{ gap: 8 }}>
              <button type="button" className="gf-btn sm" onClick={() => onNavigate('content')}>去优化内容</button>
              <button type="button" className="gf-btn sm" onClick={() => onNavigate('knowledgeBase')}>完善知识库</button>
            </div>
          </div>
          <div className="dx-three-col">
            {report.roadmap.map((stage) => {
              const badge = priorityBadge(stage.phase);
              return (
                <div key={stage.phase} className="dx-road-card">
                  <div className="gf-row" style={{ gap: 8 }}>
                    <span className={badge.cls}>{stage.phase}</span>
                    <strong style={{ fontSize: 14.5, color: '#0f172a' }}>{stage.title}</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: 13, color: '#475569', lineHeight: 1.6 }}>{stage.summary}</p>
                  <div style={{ fontSize: 12, color: '#2563eb', fontWeight: 500, marginTop: 'auto', paddingTop: 6 }}>
                    {stage.target}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 七、可执行优化建议明细 */}
      <section className="dx-card">
        <div className="dx-section-head">
          <div>
            <h3 className="dx-section-title">优先优化建议清单</h3>
            <p className="dx-section-sub">按对 AI 引用与抓取的影响程度排序，建议自上而下逐项落实</p>
          </div>
        </div>
        {report.recommendations.length === 0 ? (
          <p className="gf-help">当前网站基础体检已全部达标，可前往「AI 效果监测」持续追踪真实提问引用表现。</p>
        ) : (
          <div className="dx-rec-list">
            {report.recommendations.map((rec, idx) => {
              const badge = priorityBadge(rec.priority);
              return (
                <div key={`${rec.itemKey}-${idx}`} className={`dx-rec-item ${rec.priority}`}>
                  <div className="gf-row" style={{ gap: 8 }}>
                    <span className={badge.cls}>{badge.text}</span>
                    <strong style={{ fontSize: 14, color: '#0f172a' }}>{rec.category} · {rec.title}</strong>
                  </div>
                  <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.6 }}>{rec.action}</div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 八、HTML 源码证据清单（5 格卡片） */}
      <section className="dx-card">
        <div className="dx-section-head">
          <div>
            <h3 className="dx-section-title">HTML 源码证据清单</h3>
            <p className="dx-section-sub">报告背后的实时抓取原始信号与数据核验</p>
          </div>
        </div>
        <div className="dx-evidence-grid">
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ margin: '0 0 4px' }}>已识别 Schema</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>{ev.schemaTypes.length} 项</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>{ev.schemaTypes.join('、') || '暂无'}</div>
          </div>
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ margin: '0 0 4px' }}>待补结构化 / Meta</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>
              {(ev.missingSchemaCount ?? 0) + (ev.metaMissing?.length ?? 0)} 项
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              {ev.metaMissing?.length ? `缺 ${ev.metaMissing.slice(0, 3).join('、')}` : 'Meta 字段齐全'}
            </div>
          </div>
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ margin: '0 0 4px' }}>内容快照</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>{ev.effectiveWords} 词/字</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              {ev.listCount} 列表 · {ev.tableCount} 表格 · {ev.imgCount} 图片
            </div>
          </div>
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ margin: '0 0 4px' }}>站内外链接信号</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>{ev.authorityLinks ?? 0} 权威源</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              {ev.externalLinks ?? 0} 外链 · {ev.internalLinks ?? 0} 内链 · {ev.socialLinks ?? 0} 社交
            </div>
          </div>
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ margin: '0 0 4px' }}>响应与体积</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>HTTP {ev.statusCode || '—'}</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              TTFB {ev.ttfbMs} ms · {ev.htmlSizeKb} KB
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
