import type { GapPlan, TabKey, WorkspaceSnapshot } from '../types/geo';

interface DiagnosisPageProps {
  workspace: WorkspaceSnapshot;
  busyAction: string;
  gapPlan?: GapPlan | null;
  onRunVisibility: () => void;
  onRunAudit: (url?: string) => void;
  onRunGapPlan: () => void;
  onBuildDiagnosisPack: () => void;
  onNavigate: (tab: TabKey) => void;
}

/**
 * 01 诊断：技术审计 + 初轮监测 + 机会清单 → 诊断包
 */
export function DiagnosisPage({
  workspace,
  busyAction,
  gapPlan,
  onRunVisibility,
  onRunAudit,
  onRunGapPlan,
  onBuildDiagnosisPack,
  onNavigate,
}: DiagnosisPageProps) {
  const { profile, latestAudit, runs, insights } = workspace;
  const latestRun = runs[0];
  const oppCount = insights.opportunities?.length || 0;

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">AI 搜索现状诊断</h1>
          <p className="gf-page-desc">
            先弄清品牌在 AI 答案中的可见度、竞品占位与技术可达性，再谈内容生产。交付物：诊断摘要、机会清单、技术审计。
          </p>
        </div>
        <div className="gf-row">
          <button
            type="button"
            className="gf-btn"
            disabled={!!busyAction}
            onClick={() => onRunAudit(profile.siteUrl)}
          >
            {busyAction === 'audit' ? '审计中…' : '跑技术审计'}
          </button>
          <button
            type="button"
            className="gf-btn"
            disabled={!!busyAction}
            onClick={onRunVisibility}
          >
            {busyAction === 'visibilityRun' ? '监测中…' : '初轮 AI 监测'}
          </button>
          <button
            type="button"
            className="gf-btn primary"
            disabled={!!busyAction}
            onClick={onBuildDiagnosisPack}
          >
            {busyAction === 'diagnosisPack' ? '生成中…' : '生成诊断包'}
          </button>
        </div>
      </div>

      <div className="gf-card-grid" style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
        <div className="gf-card">
          <div className="gf-muted">最近监测提及率</div>
          <div style={{ fontSize: 28, fontWeight: 700 }}>{latestRun ? `${latestRun.mentionRate}%` : '—'}</div>
          <div className="gf-help">{latestRun ? `均分 ${latestRun.avgScore}` : '尚未跑监测'}</div>
        </div>
        <div className="gf-card">
          <div className="gf-muted">引用空白机会</div>
          <div style={{ fontSize: 28, fontWeight: 700 }}>{oppCount}</div>
          <button type="button" className="gf-btn sm" style={{ marginTop: 8 }} onClick={() => onNavigate('monitor')}>
            查看监测明细
          </button>
        </div>
        <div className="gf-card">
          <div className="gf-muted">技术审计得分</div>
          <div style={{ fontSize: 28, fontWeight: 700 }}>
            {latestAudit ? latestAudit.totalScore : '—'}
          </div>
          <button type="button" className="gf-btn sm" style={{ marginTop: 8 }} onClick={() => onNavigate('tech')}>
            打开网站技术
          </button>
        </div>
      </div>

      <div className="gf-card" style={{ marginTop: 16 }}>
        <div className="gf-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>机会清单 / 夺位计划</h3>
          <button type="button" className="gf-btn sm" disabled={!!busyAction} onClick={onRunGapPlan}>
            {busyAction === 'gapPlan' ? '生成中…' : '用 geo-audit 生成'}
          </button>
        </div>
        {gapPlan ? (
          <div>
            <p>{gapPlan.summary}</p>
            <ul>
              {(gapPlan.days30 || []).slice(0, 6).map((item, i) => (
                <li key={i}>
                  P{item.priority}: {item.title || item.query || item.action || JSON.stringify(item)}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="gf-help">完成监测后生成机会清单，作为诊断包核心交付物。</p>
        )}
      </div>
    </div>
  );
}
