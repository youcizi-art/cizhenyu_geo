import { Fragment, useState } from 'react';
import type {
  AgentLaunchRequest,
  CitationOpportunity,
  GapPlan,
  MonitorTrend,
  MonthlyMonitorReport,
  VisibilityInsights,
  VisibilityResultItem,
  VisibilityRun,
} from '../types/geo';

interface TrackingPageProps {
  runs: VisibilityRun[];
  results: VisibilityResultItem[];
  insights: VisibilityInsights;
  monitorTrend?: MonitorTrend | null;
  monthlyReport?: MonthlyMonitorReport | null;
  busyAction: string;
  onRunVisibility: () => void;
  onWriteForOpportunity: (opp: CitationOpportunity) => void;
  onOpenExternalUrl: (url: string) => void;
  onRunGapPlan: () => void;
  onBuildMonthlyReport: () => void;
  onLaunchAgent: (req: AgentLaunchRequest) => void;
  gapPlan: GapPlan | null;
}

function deltaText(n: number | undefined | null) {
  const v = Number(n || 0);
  if (!v) return '持平';
  return v > 0 ? `+${v}` : `${v}`;
}

const SENTIMENT_LABELS: Record<string, string> = {
  positive: '正面推荐',
  neutral: '中性提及',
  negative: '负面评价',
};

/**
 * AI 推荐追踪页：查看 AI 到底有没有推荐我们、有哪些待抢占的空白问题，以及展开查看 AI 原文回答
 */
export function TrackingPage({
  runs,
  results,
  insights,
  monitorTrend,
  monthlyReport,
  busyAction,
  onRunVisibility,
  onWriteForOpportunity,
  onOpenExternalUrl,
  onRunGapPlan,
  onBuildMonthlyReport,
  onLaunchAgent,
  gapPlan,
}: TrackingPageProps) {
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [expandedId, setExpandedId] = useState('');

  const countries = Array.from(new Set(results.map((r) => r.country)));
  const filtered = countryFilter === 'ALL' ? results : results.filter((r) => r.country === countryFilter);
  const wow = monitorTrend?.wow;
  const week = monitorTrend?.weekOverWeek;

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">AI 推荐追踪</h1>
          <p className="gf-page-desc">
            多引擎复测、周环比与月报素材；缺口可一键拉起 geo-content / geo-audit，不以传统排名冒充 GEO。
          </p>
        </div>
        <div className="gf-row">
          <button
            type="button"
            className="gf-btn"
            disabled={Boolean(busyAction)}
            onClick={onBuildMonthlyReport}
          >
            {busyAction === 'monthlyReport' ? '生成中…' : '生成月报工件'}
          </button>
          <button
            type="button"
            className="gf-btn"
            disabled={Boolean(busyAction)}
            onClick={onRunGapPlan}
          >
            生成夺位计划
          </button>
          {countries.length > 1 && (
            <select
              className="gf-select"
              style={{ width: 130 }}
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
            >
              <option value="ALL">全部国家</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  国家：{c}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="gf-btn primary"
            disabled={busyAction === 'visibilityRun'}
            onClick={onRunVisibility}
          >
            {busyAction === 'visibilityRun' ? '正在检测 AI 回答…' : '立即检测 AI 推荐'}
          </button>
        </div>
      </div>

      <div
        className="gf-card"
        style={{
          marginBottom: 18,
          display: 'grid',
          gap: 12,
          gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))',
        }}
      >
        <div>
          <div className="gf-muted">轮次环比·提及率</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            {monitorTrend?.latest ? `${monitorTrend.latest.mentionRate}%` : '—'}
          </div>
          <div className="gf-help">
            {wow?.hasPrevious ? `较上轮 ${deltaText(wow.mentionRateDelta)} pt` : '需至少两轮监测'}
          </div>
        </div>
        <div>
          <div className="gf-muted">周环比·提及率</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            {week ? `${week.avgMentionRate}%` : '—'}
          </div>
          <div className="gf-help">
            {week?.hasPreviousWeek ? `较上周 ${deltaText(week.mentionRateDelta)} pt` : '周数据积累中'}
          </div>
        </div>
        <div>
          <div className="gf-muted">推荐率</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            {monitorTrend?.latest ? `${monitorTrend.latest.recommendedRate}%` : '—'}
          </div>
          <div className="gf-help">
            {wow?.hasPrevious ? `较上轮 ${deltaText(wow.recommendedRateDelta)} pt` : '—'}
          </div>
        </div>
        <div>
          <div className="gf-muted">监测轮次</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{monitorTrend?.runCount || runs.length}</div>
          <div className="gf-help">引擎数 {monitorTrend?.engineTrends?.length || 0}</div>
        </div>
      </div>

      {(monitorTrend?.engineTrends?.length || 0) > 0 && (
        <div className="gf-card" style={{ marginBottom: 18 }}>
          <strong style={{ fontSize: 14 }}>多引擎提及率趋势</strong>
          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            {monitorTrend!.engineTrends.slice(0, 8).map((e) => (
              <div key={e.engine} className="gf-between" style={{ fontSize: 13 }}>
                <span className="gf-pill info">{e.engine}</span>
                <span>
                  {e.latestMentionRate == null ? '—' : `${e.latestMentionRate}%`}
                  <span className="gf-help" style={{ marginLeft: 8 }}>
                    环比 {deltaText(e.delta)} pt
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {monthlyReport && (
        <div className="gf-card" style={{ marginBottom: 18 }}>
          <strong style={{ fontSize: 14 }}>最近月报素材</strong>
          <p style={{ fontSize: 13, color: '#4b5563', margin: '8px 0' }}>{monthlyReport.summary}</p>
          {(monthlyReport.nextTasks || []).length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
              {monthlyReport.nextTasks!.slice(0, 5).map((t, i) => (
                <li key={`${t.agent}-${i}`} style={{ marginBottom: 6 }}>
                  <strong>{t.agent}</strong>：{t.title}{' '}
                  {t.agent === 'geo-content' && insights.opportunities[0] ? (
                    <button
                      type="button"
                      className="gf-btn sm"
                      onClick={() =>
                        onLaunchAgent({
                          kind: 'content',
                          targetQuery: insights.opportunities[0].promptText,
                          contentType: insights.opportunities[0].recommendedContentType,
                          promptId: insights.opportunities[0].promptId,
                        })
                      }
                    >
                      拉起
                    </button>
                  ) : null}
                  {t.agent === 'geo-audit' ? (
                    <button
                      type="button"
                      className="gf-btn sm"
                      onClick={() => onLaunchAgent({ kind: 'gap_plan' })}
                    >
                      拉起
                    </button>
                  ) : null}
                  {t.agent === 'geo-knowledge' ? (
                    <button
                      type="button"
                      className="gf-btn sm"
                      onClick={() => onLaunchAgent({ kind: 'knowledge_entity' })}
                    >
                      拉起
                    </button>
                  ) : null}
                  {t.agent === 'geo-authority' ? (
                    <button
                      type="button"
                      className="gf-btn sm"
                      onClick={() => onLaunchAgent({ kind: 'authority_scout' })}
                    >
                      拉起
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {gapPlan && (
        <div className="gf-card" style={{ marginBottom: 18 }}>
          <strong style={{ fontSize: 15 }}>夺位计划（30/60 天）</strong>
          <p style={{ fontSize: 13, color: '#4b5563', margin: '8px 0 12px' }}>{gapPlan.summary || '已生成计划'}</p>
          <div className="gf-grid-2" style={{ gap: 12 }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>30 天</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5 }}>
                {(gapPlan.days30 || []).slice(0, 6).map((item, i) => (
                  <li key={i}>
                    {item.query || item.action}
                    {item.contentType ? (
                      <button
                        type="button"
                        className="gf-btn sm"
                        style={{ marginLeft: 6 }}
                        onClick={() =>
                          onWriteForOpportunity({
                            promptId: '',
                            promptText: String(item.query || ''),
                            country: 'US',
                            persona: 'search',
                            stage: 'discovery',
                            currentScore: 0,
                            competitorHits: [],
                            sampleCitations: [],
                            urgency: 'high',
                            recommendedContentType: item.contentType || 'comparison_guide',
                          })
                        }
                      >
                        写文
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>60 天</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5 }}>
                {(gapPlan.days60 || []).slice(0, 6).map((item, i) => (
                  <li key={i}>{item.query || item.action}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* 待抢占的空白问题 */}
      <div className="gf-card" style={{ marginBottom: 18 }}>
        <div className="gf-between" style={{ marginBottom: 14 }}>
          <div>
            <strong style={{ fontSize: 15 }}>待抢占的客户问题（共 {insights.opportunities.length} 个）</strong>
            <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>
              针对这些问题在官网发布专业解答文章，能最快让 AI 开始推荐您的品牌
            </div>
          </div>
          <span className="gf-pill warn">优先处理</span>
        </div>

        {insights.opportunities.length === 0 ? (
          <div className="gf-empty">
            {results.length === 0
              ? '还没有检测记录，请点击右上角「立即检测 AI 推荐」。'
              : '太棒了！当前检测的问题都已经获得了良好的品牌推荐。'}
          </div>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th>客户提问</th>
                <th style={{ width: 70 }}>国家</th>
                <th style={{ width: 210 }}>目前谁被推荐了</th>
                <th style={{ width: 135 }}>下一步</th>
              </tr>
            </thead>
            <tbody>
              {insights.opportunities.map((opp) => (
                <tr key={opp.promptId}>
                  <td style={{ fontWeight: 500 }}>{opp.promptText}</td>
                  <td><span className="gf-pill info">{opp.country}</span></td>
                  <td>
                    {opp.competitorHits.length > 0 ? (
                      <span className="gf-pill danger">同行：{opp.competitorHits.join(', ')}</span>
                    ) : (
                      <span className="gf-pill warn">暂未推荐任何关注同行</span>
                    )}
                  </td>
                  <td>
                    <div className="gf-row" style={{ gap: 4 }}>
                      <button
                        type="button"
                        className="gf-btn sm primary"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          onLaunchAgent({
                            kind: 'content',
                            promptId: opp.promptId,
                            targetQuery: opp.promptText,
                            contentType: opp.recommendedContentType,
                          })
                        }
                      >
                        拉起 geo-content
                      </button>
                      <button
                        type="button"
                        className="gf-btn sm"
                        onClick={() => onWriteForOpportunity(opp)}
                      >
                        去编辑
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* 逐条检测记录 */}
      <div className="gf-card">
        <div className="gf-between" style={{ marginBottom: 14 }}>
          <strong style={{ fontSize: 15 }}>
            最近一次检测明细
            {runs[0] ? (
              <span style={{ fontWeight: 400, fontSize: 12, color: '#9ca3af', marginLeft: 8 }}>
                检测时间：{new Date(runs[0].createdAt).toLocaleString()}
              </span>
            ) : null}
          </strong>
        </div>

        {filtered.length === 0 ? (
          <div className="gf-empty">暂无检测结果。</div>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th style={{ width: 150 }}>检测渠道</th>
                <th style={{ width: 65 }}>国家</th>
                <th>客户提问</th>
                <th style={{ width: 150 }}>是否推荐我方</th>
                <th style={{ width: 90 }}>评价倾向</th>
                <th style={{ width: 70 }}>得分</th>
                <th style={{ width: 95 }}>AI 原文</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const open = expandedId === item.id;
                return (
                  <Fragment key={item.id}>
                    <tr>
                      <td><span className="gf-pill info">{item.engine}</span></td>
                      <td>{item.country}</td>
                      <td>{item.promptText}</td>
                      <td>
                        {item.mentioned ? (
                          <span className="gf-pill ok">有推荐（第 {item.rankPosition} 位）</span>
                        ) : (
                          <span className="gf-pill danger">未提及</span>
                        )}
                      </td>
                      <td>{SENTIMENT_LABELS[item.sentiment] || item.sentiment}</td>
                      <td><strong>{item.score}</strong></td>
                      <td>
                        <button
                          type="button"
                          className="gf-btn sm"
                          onClick={() => setExpandedId(open ? '' : item.id)}
                        >
                          {open ? '收起' : '看原文'}
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={7} style={{ background: '#f8fafc', padding: 14 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>AI 给客户的回答原文：</div>
                          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, color: '#374151', marginBottom: 10 }}>
                            {item.answerExcerpt || '（无文本内容）'}
                          </div>
                          {item.citations.length > 0 && (
                            <div className="gf-row">
                              <span style={{ fontSize: 12, color: '#6b7280' }}>AI 引用的参考网页：</span>
                              {item.citations.map((u) => (
                                <button
                                  key={u}
                                  type="button"
                                  className="gf-btn sm"
                                  onClick={() => onOpenExternalUrl(u)}
                                >
                                  {u}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
