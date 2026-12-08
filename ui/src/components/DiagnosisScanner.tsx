import type { DiagnosisProgressStep } from '../types/geo';

interface DiagnosisScannerProps {
  targetUrl: string;
  steps: DiagnosisProgressStep[];
}

const STAGES: Array<{ key: DiagnosisProgressStep['stage']; label: string }> = [
  { key: 'fetch', label: '1. 抓取首页与协议' },
  { key: 'discover', label: '2. 识别全站模板页' },
  { key: 'analyze', label: '3. 批量九维分析' },
  { key: 'report', label: '4. 生成整站报告' },
];

const STAGE_RANK: Record<DiagnosisProgressStep['stage'], number> = {
  connect: 0,
  fetch: 0,
  crawl_files: 0,
  discover: 1,
  analyze: 2,
  report: 3,
};

function statusDot(status: DiagnosisProgressStep['status']): { icon: string; color: string } {
  if (status === 'done') return { icon: '✓', color: '#059669' };
  if (status === 'warn') return { icon: '!', color: '#d97706' };
  if (status === 'fail') return { icon: '✕', color: '#dc2626' };
  if (status === 'info') return { icon: '•', color: '#64748b' };
  return { icon: '●', color: '#2563eb' };
}

/**
 * 浅色通透实时扫描动画组件：展示后端真实探测的每一步进度与耗时
 */
export function DiagnosisScanner({ targetUrl, steps }: DiagnosisScannerProps) {
  const latest = steps[steps.length - 1];
  const percent = latest?.percent ?? 6;
  const activeRank = latest ? STAGE_RANK[latest.stage] : 0;

  return (
    <section className="dx-scanner" aria-live="polite">
      <div className="dx-scanner-beam">
        <div className="dx-scanner-beam-fill" style={{ width: `${Math.max(6, Math.min(100, percent))}%` }} />
      </div>

      <div className="dx-scanner-head">
        <div className="dx-pulse-orb" aria-hidden="true">
          <svg className="dx-spinner-svg" width="32" height="32" viewBox="0 0 32 32" fill="none">
            <circle cx="16" cy="16" r="12" stroke="#bfdbfe" strokeWidth="2.5" />
            <path d="M16 4a12 12 0 0 1 12 12" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="gf-between" style={{ marginBottom: 4 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
              正在实时检测：{targetUrl}
            </div>
            <div className="dx-scan-pct">{percent}%</div>
          </div>
          <div style={{ fontSize: 13.5, color: '#475569' }}>
            {latest?.message || '正在建立连接并获取页面源码与响应头…'}
          </div>
        </div>
      </div>

      <div className="dx-stages">
        {STAGES.map((st, idx) => {
          const cls = idx < activeRank ? 'done' : idx === activeRank ? 'active' : '';
          return (
            <div key={st.key} className={`dx-stage-pill ${cls}`}>
              <span>{idx < activeRank ? '✓' : idx === activeRank ? '●' : '○'}</span>
              <span>{st.label}</span>
            </div>
          );
        })}
      </div>

      <div className="dx-log-box">
        {steps.length === 0 ? (
          <div className="dx-log-row">
            <span style={{ color: '#2563eb' }}>● 正在初始化本地直连探测引擎…</span>
            <span className="dx-log-time">0 ms</span>
          </div>
        ) : (
          steps.map((step, idx) => {
            const dot = statusDot(step.status);
            return (
              <div key={`${step.stage}-${idx}`} className="dx-log-row">
                <div>
                  <span style={{ color: dot.color, fontWeight: 700, marginRight: 8 }}>{dot.icon}</span>
                  <span style={{ color: '#0f172a', fontWeight: 500 }}>{step.message}</span>
                  {step.detail ? (
                    <span style={{ color: '#64748b', marginLeft: 8, fontSize: 12 }}>{step.detail}</span>
                  ) : null}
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
