import { geoApi } from '../api/geoApi';
import type { SiteDiagnosisReport, TabKey } from '../types/geo';

interface DiagnosisReportViewProps {
  projectId: string;
  reportId?: string;
  report: SiteDiagnosisReport;
  onNavigate: (tab: TabKey) => void;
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

function priorityLabel(p: 'P0' | 'P1' | 'P2'): { text: string; cls: string } {
  if (p === 'P0') return { text: '紧急处理', cls: 'gf-pill danger' };
  if (p === 'P1') return { text: '建议优化', cls: 'gf-pill warn' };
  return { text: '进阶加分', cls: 'gf-pill info' };
}

/**
 * 站点九维 GEO 诊断完整报告视图
 */
export function DiagnosisReportView({ projectId, reportId, report, onNavigate }: DiagnosisReportViewProps) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, report.totalScore)) / 100) * circumference;
  const ringStroke = scoreColor(report.totalScore);
  const ev = report.evidence;

  return (
    <div>
      {/* 一、总评与核心结论 */}
      <section className="dx-summary-card">
        <div className="dx-summary-top">
          <div className="dx-ring-wrap">
            <svg width="126" height="126" viewBox="0 0 126 126">
              <circle cx="63" cy="63" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="10" />
              <circle
                cx="63"
                cy="63"
                r={radius}
                fill="none"
                stroke={ringStroke}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={offset}
                transform="rotate(-90 63 63)"
              />
            </svg>
            <div className="dx-ring-center">
              <div className="dx-ring-score" style={{ color: ringStroke }}>{report.totalScore}</div>
              <div className="dx-ring-label">GEO 综合分</div>
            </div>
          </div>

          <div className="dx-verdict-box">
            <div className="gf-between" style={{ marginBottom: 6 }}>
              <div className="gf-row" style={{ gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 19 }}>{report.hostname} 诊断结论</h2>
                <span className={`gf-pill ${report.grade.tone}`}>{report.grade.label}</span>
              </div>
              {reportId ? (
                <div className="gf-row" style={{ gap: 8 }}>
                  <a className="gf-btn sm primary" href={geoApi.reportExportUrl(projectId, reportId, 'html')} target="_blank" rel="noreferrer">
                    导出可打印报告 (HTML)
                  </a>
                  <a className="gf-btn sm" href={geoApi.reportExportUrl(projectId, reportId, 'md')} target="_blank" rel="noreferrer">
                    下载 Markdown
                  </a>
                </div>
              ) : null}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
              检测地址：{ev.finalUrl || report.targetUrl} · 真实耗时 {report.durationMs} ms · {new Date(report.createdAt).toLocaleString()}
            </div>
            <p style={{ margin: 0, color: 'var(--text-sub)', fontSize: 14 }}>{report.grade.verdict}</p>
            <div className="dx-priority-callout">
              <strong>最优先行动：</strong>
              {report.priorityAction}
            </div>
          </div>
        </div>
      </section>

      {/* 二、优势与短板 + GEO 就绪漏斗 */}
      <div className="dx-two-col">
        <div className="gf-card">
          <h3 style={{ marginTop: 0, marginBottom: 12 }}>核心亮点与主要缺口</h3>
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--green)', marginBottom: 6 }}>已具备优势</div>
            {report.strengths.map((s, idx) => (
              <div key={idx} style={{ fontSize: 13, marginBottom: 5 }}>✓ {s}</div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--red)', marginBottom: 6 }}>亟需补齐的缺口</div>
            {report.gaps.map((g, idx) => (
              <div key={idx} style={{ fontSize: 13, marginBottom: 5 }}>! {g}</div>
            ))}
          </div>
        </div>

        <div className="gf-card">
          <h3 style={{ marginTop: 0, marginBottom: 12 }}>AI 搜索就绪度漏斗</h3>
          {report.funnel.map((step) => (
            <div key={step.key} className="dx-funnel-row">
              <div style={{ width: 92, fontSize: 13, fontWeight: 600, flexShrink: 0 }}>{step.label}</div>
              <div style={{ flex: 1 }}>
                <div className="gf-bar-track">
                  <div className="gf-bar-fill" style={{ width: `${step.score}%`, background: scoreColor(step.score) }} />
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{step.desc}</div>
              </div>
              <div style={{ width: 44, textAlign: 'right', fontWeight: 700, color: scoreColor(step.score) }}>{step.score}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 三、九大维度全景诊断明细 */}
      <div className="gf-between" style={{ marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>九大核心维度检测明细</h3>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>以下每一项均来自对目标网址的真实实时探测，无估算数据</span>
      </div>

      <div className="dx-cat-grid">
        {report.categories.map((cat) => (
          <div key={cat.key} className="dx-cat-card">
            <div className="dx-cat-head">
              <div>
                <strong style={{ fontSize: 15 }}>{cat.name}</strong>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 6 }}>{cat.enName}</span>
              </div>
              <span style={{ fontWeight: 700, fontSize: 15, color: scoreColor(cat.score) }}>{cat.score} 分</span>
            </div>
            <div>
              {cat.items.map((item) => (
                <div key={item.key} className="dx-check-row" title={item.tip}>
                  <span style={{ color: 'var(--text-sub)' }}>{item.label}</span>
                  <span className={pillClass(item.status)}>{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* 四、可执行优化建议（大白话按优先级排序） */}
      <section className="gf-card" style={{ marginBottom: 18 }}>
        <div className="gf-between" style={{ marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0 }}>优化行动建议（按提分优先级排序）</h3>
            <p className="gf-help" style={{ margin: '4px 0 0' }}>按顺序逐条整改，优先消除红色“紧急处理”项，可最快提升 AI 搜索可见度。</p>
          </div>
          <div className="gf-row">
            <button type="button" className="gf-btn sm" onClick={() => onNavigate('content')}>去优化内容</button>
            <button type="button" className="gf-btn sm" onClick={() => onNavigate('knowledge')}>完善品牌实体</button>
          </div>
        </div>

        {report.recommendations.length === 0 ? (
          <p className="gf-help">当前网站基础体检全部达标，建议前往「AI 效果监测」验证真实提问下的品牌提及率。</p>
        ) : (
          report.recommendations.map((rec, idx) => {
            const badge = priorityLabel(rec.priority);
            return (
              <div key={`${rec.itemKey}-${idx}`} className={`dx-rec-item ${rec.priority}`}>
                <div className="gf-between" style={{ marginBottom: 4 }}>
                  <div className="gf-row" style={{ gap: 8 }}>
                    <span className={badge.cls}>{badge.text}</span>
                    <strong>{rec.category} · {rec.title}</strong>
                  </div>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-sub)' }}>{rec.action}</div>
              </div>
            );
          })
        )}
      </section>

      {/* 五、真实探测证据快照 */}
      <section className="gf-card" style={{ marginBottom: 18 }}>
        <h3 style={{ marginTop: 0, marginBottom: 12 }}>真实抓取证据摘要</h3>
        <div className="dx-evidence-grid">
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ marginTop: 0 }}>HTTP 状态 / 响应速度</div>
            <strong>{ev.statusCode || '连接失败'} · {ev.ttfbMs} ms</strong>
          </div>
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ marginTop: 0 }}>原始 HTML 体积 / 正文量</div>
            <strong>{ev.htmlSizeKb} KB · {ev.effectiveWords} 词</strong>
          </div>
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ marginTop: 0 }}>语言声明 / 图片数</div>
            <strong>{ev.htmlLang || '未声明'} · {ev.imgCount} 张图</strong>
          </div>
          <div className="dx-evidence-tile">
            <div className="gf-help" style={{ marginTop: 0 }}>已识别 Schema 标记</div>
            <strong>{ev.schemaTypes.length ? ev.schemaTypes.join(', ') : '未检测到'}</strong>
          </div>
        </div>
        {ev.title ? (
          <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--text-sub)' }}>
            <strong>页面标题：</strong>{ev.title}
          </div>
        ) : null}
        {ev.description ? (
          <div style={{ marginTop: 4, fontSize: 12.5, color: 'var(--text-sub)' }}>
            <strong>页面摘要：</strong>{ev.description}
          </div>
        ) : null}
      </section>
    </div>
  );
}
