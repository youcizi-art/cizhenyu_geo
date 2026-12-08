import type { DiagnosisProgressStep } from '../types/geo';

interface DiagnosisScannerProps {
  targetUrl: string;
  steps: DiagnosisProgressStep[];
}

const STAGES: Array<{ key: DiagnosisProgressStep['stage']; label: string }> = [
  { key: 'fetch', label: '1. 抓取页面源码' },
  { key: 'crawl_files', label: '2. 探测爬虫与协议' },
  { key: 'analyze', label: '3. 九大维度深度解析' },
  { key: 'report', label: '4. 生成诊断报告' },
];

const STAGE_RANK: Record<DiagnosisProgressStep['stage'], number> = {
  connect: 0,
  fetch: 0,
  crawl_files: 1,
  analyze: 2,
  report: 3,
};

function statusMark(status: DiagnosisProgressStep['status']): { icon: string; color: string } {
  if (status === 'done') return { icon: '✓', color: '#34d399' };
  if (status === 'warn') return { icon: '!', color: '#fbbf24' };
  if (status === 'fail') return { icon: '✕', color: '#f87171' };
  if (status === 'info') return { icon: '•', color: '#94a3b8' };
  return { icon: '◉', color: '#38bdf8' };
}

/**
 * 实时扫描动画组件：将后端真实探测进度以雷达与实时流水形式呈现
 */
export function DiagnosisScanner({ targetUrl, steps }: DiagnosisScannerProps) {
  const latest = steps[steps.length - 1];
  const percent = latest?.percent ?? 5;
  const activeRank = latest ? STAGE_RANK[latest.stage] : 0;

  return (
    <section className="dx-scanner" aria-live="polite">
      <div className="dx-scanner-top">
        <div className="dx-radar" aria-hidden="true">
          <div className="dx-radar-ring" />
          <div className="dx-radar-sweep" />
          <div className="dx-radar-dot" />
        </div>
        <div className="dx-scan-meta">
          <div className="dx-scan-headline">
            <div className="dx-scan-title">
              正在实时诊断：{targetUrl}
            </div>
            <div className="dx-scan-pct">{percent}%</div>
          </div>
          <div style={{ fontSize: 13, color: '#94a3b8' }}>
            {latest?.message || '正在初始化探测引擎并建立安全连接…'}
          </div>
          <div className="dx-scan-progress-track">
            <div className="dx-scan-progress-fill" style={{ width: `${Math.max(6, Math.min(100, percent))}%` }} />
          </div>
        </div>
      </div>

      <div className="dx-stages">
        {STAGES.map((st, idx) => {
          const cls = idx < activeRank ? 'done' : idx === activeRank ? 'active' : '';
          return (
            <div key={st.key} className={`dx-stage-pill ${cls}`}>
              {idx < activeRank ? '✓ ' : idx === activeRank ? '● ' : ''}
              {st.label}
            </div>
          );
        })}
      </div>

      <div className="dx-log-box">
        {steps.length === 0 ? (
          <div className="dx-log-row">
            <span style={{ color: '#38bdf8' }}>◉ 正在启动实时探测任务…</span>
            <span className="dx-log-time">0 ms</span>
          </div>
        ) : (
          steps.map((step, idx) => {
            const mark = statusMark(step.status);
            return (
              <div key={`${step.stage}-${idx}`} className="dx-log-row">
                <div>
                  <span style={{ color: mark.color, fontWeight: 700, marginRight: 8 }}>{mark.icon}</span>
                  <span style={{ color: '#f1f5f9' }}>{step.message}</span>
                  {step.detail ? <span style={{ color: '#94a3b8', marginLeft: 8, fontSize: 12 }}>({step.detail})</span> : null}
                </div>
                <span className="dx-log-time">{step.elapsedMs} ms</span>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
