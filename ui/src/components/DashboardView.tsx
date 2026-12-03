import type { CitationOpportunity, TabKey, WorkspaceSnapshot } from '../types/geo';

interface DashboardViewProps {
  workspace: WorkspaceSnapshot;
  busyAction: string;
  onNavigate: (tab: TabKey) => void;
  onRunVisibility: () => void;
  onQuickCreateDraft: (opp: CitationOpportunity) => void;
}

/**
 * GEO 总览驾驶舱：汇聚 AI 可见性得分、品牌提及率、AEO 技术就绪度、竞品声量对比与高优夺位机会
 */
export function DashboardView({
  workspace,
  busyAction,
  onNavigate,
  onRunVisibility,
  onQuickCreateDraft,
}: DashboardViewProps) {
  const latestRun = workspace.runs[0];
  const visScore = latestRun ? latestRun.avgScore : 0;
  const mentionRate = latestRun ? latestRun.mentionRate : 0;
  const techScore = workspace.latestAudit ? workspace.latestAudit.totalScore : 0;
  const opportunities = workspace.insights.opportunities;
  const publishedCount = workspace.drafts.filter((d) => d.status === 'published').length;

  return (
    <div>
      <div className="geo-kpi-grid">
        <div className="geo-card">
          <div className="geo-kpi-label">AI 搜索综合可见性得分 (0–100)</div>
          <div className="geo-kpi-value">
            <span>{latestRun ? visScore : '--'}</span>
            <span className={`geo-pill ${visScore >= 60 ? 'ok' : visScore >= 30 ? 'warn' : 'info'}`}>
              提及率 {latestRun ? `${mentionRate}%` : '待探测'}
            </span>
          </div>
          <div className="geo-kpi-sub">
            已追踪 {workspace.prompts.length} 条海外买家提问 · 累计检测 {workspace.runs.length} 轮
          </div>
        </div>

        <div className="geo-card">
          <div className="geo-kpi-label">独立站 AEO 技术就绪度 (0–100)</div>
          <div className="geo-kpi-value">
            <span>{workspace.latestAudit ? techScore : '--'}</span>
            <span className={`geo-pill ${techScore >= 75 ? 'ok' : 'warn'}`}>
              {workspace.latestAudit ? '6 维扫描完成' : '尚未审计'}
            </span>
          </div>
          <div className="geo-kpi-sub">
            站点：{workspace.profile.siteUrl || '未绑定独立站 URL'}
          </div>
        </div>

        <div className="geo-card">
          <div className="geo-kpi-label">高价值引用空白机会池</div>
          <div className="geo-kpi-value">
            <span>{opportunities.length}</span>
            <span className="geo-pill warn">待夺位</span>
          </div>
          <div className="geo-kpi-sub">
            竞品已被 AI 推荐但我方尚未进入前三顺位的采购提问
          </div>
        </div>

        <div className="geo-card">
          <div className="geo-kpi-label">GEO 夺位资产与直发闭环</div>
          <div className="geo-kpi-value">
            <span>{workspace.drafts.length}</span>
            <span className="geo-pill ok">已发 CMS {publishedCount} 篇</span>
          </div>
          <div className="geo-kpi-sub">
            自动周期巡检：{workspace.profile.scheduleHours > 0 ? `每 ${workspace.profile.scheduleHours} 小时` : '手动触发'}
          </div>
        </div>
      </div>

      <div className="geo-card" style={{ marginBottom: 18 }}>
        <div className="geo-card-header">
          <h3 className="geo-card-title">外贸 GEO 五步自动化工作流快捷操作</h3>
          <div className="geo-actions-row">
            <button type="button" className="geo-btn" onClick={() => onNavigate('truth')}>
              1. 完善事实与裂变提问
            </button>
            <button type="button" className="geo-btn" onClick={() => onNavigate('audit')}>
              2. 扫描站点 & 部署 llms.txt
            </button>
            <button
              type="button"
              className="geo-btn primary"
              disabled={busyAction === 'visibilityRun'}
              onClick={onRunVisibility}
            >
              {busyAction === 'visibilityRun' ? '探测进行中…' : '3. 立即执行 AI 可见性探测'}
            </button>
            <button type="button" className="geo-btn" onClick={() => onNavigate('studio')}>
              4. 进入夺位内容工坊
            </button>
          </div>
        </div>
      </div>

      <div className="geo-grid-2">
        <div className="geo-card">
          <div className="geo-card-header">
            <h3 className="geo-card-title">我方 vs 海外竞品 AI 引用份额对战卡</h3>
            <span className="geo-pill info">Share of AI Citations</span>
          </div>
          {workspace.insights.battlecards.length === 0 || workspace.latestResults.length === 0 ? (
            <div className="geo-empty">完成首次「AI 可见性探测」后将自动生成品牌与竞品声量对比图。</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {workspace.insights.battlecards.map((item) => (
                <div key={item.name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                    <strong>
                      {item.name} {item.isOwn ? '（我方）' : ''}
                    </strong>
                    <span>
                      命中 {item.mentions} 次 · 占比 {item.sharePercent}%
                    </span>
                  </div>
                  <div className="geo-bar-track">
                    <div
                      className={`geo-bar-fill ${item.isOwn ? 'own' : ''}`}
                      style={{ width: `${Math.max(4, item.sharePercent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="geo-card">
          <div className="geo-card-header">
            <h3 className="geo-card-title">按出口目标国 AI 可见性分布</h3>
            <span className="geo-pill info">Geo-Targeted Tracking</span>
          </div>
          {workspace.insights.countryBreakdown.length === 0 ? (
            <div className="geo-empty">暂无分国家探测数据，支持 US / DE / GB / FR / AE 等多市场买家视角追踪。</div>
          ) : (
            <table className="geo-table">
              <thead>
                <tr>
                  <th>出口国家</th>
                  <th>样本数</th>
                  <th>品牌提及率</th>
                  <th>平均 GEO 得分</th>
                </tr>
              </thead>
              <tbody>
                {workspace.insights.countryBreakdown.map((c) => (
                  <tr key={c.country}>
                    <td><strong>{c.country}</strong></td>
                    <td>{c.samples}</td>
                    <td>{c.mentionRate}%</td>
                    <td>
                      <span className={`geo-pill ${c.avgScore >= 60 ? 'ok' : c.avgScore >= 30 ? 'warn' : 'danger'}`}>
                        {c.avgScore} 分
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="geo-card">
        <div className="geo-card-header">
          <h3 className="geo-card-title">优先攻克：高意图引用空白机会（Top Citation Opportunities）</h3>
          <button type="button" className="geo-btn sm" onClick={() => onNavigate('visibility')}>
            查看全部探测明细
          </button>
        </div>
        {opportunities.length === 0 ? (
          <div className="geo-empty">
            暂无空白机会记录。请先在「企业事实与提问」生成买家提问并运行一次可见性探测。
          </div>
        ) : (
          <table className="geo-table">
            <thead>
              <tr>
                <th>海外买家真实提问（Non-Branded Prompt）</th>
                <th>市场 / 角色</th>
                <th>竞品命中情况</th>
                <th>当前得分</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {opportunities.slice(0, 6).map((opp) => (
                <tr key={opp.promptId}>
                  <td>{opp.promptText}</td>
                  <td>
                    <span className="geo-pill info">{opp.country}</span>{' '}
                    <span style={{ fontSize: 12, color: '#64748b' }}>{opp.persona}</span>
                  </td>
                  <td>
                    {opp.competitorHits.length > 0 ? (
                      <span className="geo-pill danger">竞品占优：{opp.competitorHits.join(', ')}</span>
                    ) : (
                      <span className="geo-pill warn">行业蓝海空白</span>
                    )}
                  </td>
                  <td>{opp.currentScore}</td>
                  <td>
                    <button
                      type="button"
                      className="geo-btn sm primary"
                      onClick={() => onQuickCreateDraft(opp)}
                    >
                      一键生成夺位内容
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
