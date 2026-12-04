import type { AuthorityMentions, AuthorityPlan, WorkspaceSnapshot } from '../types/geo';

interface AuthorityPageProps {
  workspace: WorkspaceSnapshot;
  busyAction: string;
  authorityPack: { authorityPlan?: AuthorityPlan; mentions?: AuthorityMentions } | null;
  onScoutAuthority: () => void;
}

/**
 * 06 外部权威：第三方提及发现与曝光计划（人工确认，不自动发帖）
 */
export function AuthorityPage({
  workspace,
  busyAction,
  authorityPack,
  onScoutAuthority,
}: AuthorityPageProps) {
  const competitors = workspace.profile.competitors || [];
  const battlecards = workspace.insights?.battlecards || [];
  const plan = authorityPack?.authorityPlan;
  const mentions = authorityPack?.mentions?.mentions || [];

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">外部权威与品牌声誉</h1>
          <p className="gf-page-desc">
            AI 会综合多来源判断可信度。本页产出第三方提及报告与曝光计划；不自动发帖，所有外发须人工确认。
          </p>
        </div>
        <button
          type="button"
          className="gf-btn primary"
          disabled={!!busyAction}
          onClick={onScoutAuthority}
        >
          {busyAction === 'authorityScout' ? '调研中…' : '启动 geo-authority 调研'}
        </button>
      </div>

      {plan && (
        <div className="gf-card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>品牌外部曝光计划</h3>
          <p style={{ fontSize: 13, color: '#4b5563' }}>{plan.summary}</p>
          <ol style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
            {(plan.actions || []).map((a, idx) => (
              <li key={`${a.channel}-${idx}`} style={{ marginBottom: 8 }}>
                <strong>P{a.priority}</strong> · {a.channel}
                <div>{a.action}</div>
                {a.needsHumanConfirm ? (
                  <span className="gf-pill warn" style={{ marginTop: 4 }}>
                    需人工确认后外发
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      )}

      {mentions.length > 0 && (
        <div className="gf-card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>第三方提及线索</h3>
          <table className="gf-table" style={{ width: '100%', fontSize: 13 }}>
            <thead>
              <tr>
                <th align="left">来源/竞品</th>
                <th align="right">提及</th>
                <th align="left">备注</th>
              </tr>
            </thead>
            <tbody>
              {mentions.map((m, idx) => (
                <tr key={`${m.competitorOrOutlet}-${idx}`}>
                  <td>{m.competitorOrOutlet || m.source || '—'}</td>
                  <td align="right">{m.mentionCount ?? '—'}</td>
                  <td>{m.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="gf-card">
        <h3 style={{ marginTop: 0 }}>监测中已出现的竞品占位</h3>
        {battlecards.length ? (
          <ul>
            {battlecards.slice(0, 12).map((b) => (
              <li key={b.name}>
                {b.name}
                {b.isOwn ? '（本品牌）' : ''}：提及 {b.mentions} 次（份额 {b.sharePercent}%）
              </li>
            ))}
          </ul>
        ) : (
          <p className="gf-help">暂无竞品对战卡。请先在「AI 监测」跑一轮固定 Prompt 复测。</p>
        )}
      </div>

      <div className="gf-card" style={{ marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>观察名单（资料中的竞品）</h3>
        {competitors.length ? (
          <div className="gf-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {competitors.map((c) => (
              <span key={c} className="gf-pill neutral">
                {c}
              </span>
            ))}
          </div>
        ) : (
          <p className="gf-help">请在「连接与资料」补充竞品域名，便于权威与监测对比。</p>
        )}
      </div>
    </div>
  );
}
