import { Fragment, useState } from 'react';
import type {
  CitationOpportunity,
  VisibilityInsights,
  VisibilityResultItem,
  VisibilityRun,
} from '../types/geo';

interface VisibilityTrackerViewProps {
  runs: VisibilityRun[];
  results: VisibilityResultItem[];
  insights: VisibilityInsights;
  busyAction: string;
  onRunVisibility: () => void;
  onCreateDraftFromOpportunity: (opp: CitationOpportunity) => void;
  onOpenExternalUrl: (url: string) => void;
}

/**
 * AI 搜索可见性追踪明细与引用空白机会挖掘页
 */
export function VisibilityTrackerView({
  runs,
  results,
  insights,
  busyAction,
  onRunVisibility,
  onCreateDraftFromOpportunity,
  onOpenExternalUrl,
}: VisibilityTrackerViewProps) {
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [expandedId, setExpandedId] = useState<string>('');

  const countries = Array.from(new Set(results.map((r) => r.country)));
  const filteredResults =
    countryFilter === 'ALL' ? results : results.filter((r) => r.country === countryFilter);

  return (
    <div>
      <div className="geo-card" style={{ marginBottom: 18 }}>
        <div className="geo-card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="geo-card-title">多引擎 AI 搜索可见性与引用信源探测</h3>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              自动融合已配置的联网大模型（OpenRouter / Perplexity / 本机 Free-Token 网关）与 DataForSEO 目标国搜索结果信源。
            </div>
          </div>
          <div className="geo-actions-row">
            <select
              className="geo-select"
              style={{ width: 150 }}
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
            >
              <option value="ALL">全部市场 ({results.length})</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  市场：{c}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="geo-btn primary"
              disabled={busyAction === 'visibilityRun'}
              onClick={onRunVisibility}
            >
              {busyAction === 'visibilityRun' ? '正在并发探测各引擎…' : '立即执行批量探测'}
            </button>
          </div>
        </div>
      </div>

      <div className="geo-card" style={{ marginBottom: 18 }}>
        <div className="geo-card-header">
          <h3 className="geo-card-title">
            引用空白机会池（Citation Opportunities · 共 {insights.opportunities.length} 项）
          </h3>
          <span className="geo-pill warn">竞品已被引用而我方缺席或低分</span>
        </div>
        {insights.opportunities.length === 0 ? (
          <div className="geo-empty">当前暂无空白机会项，或所有已检测提问均已获得良好品牌曝光。</div>
        ) : (
          <table className="geo-table">
            <thead>
              <tr>
                <th>高价值买家提问</th>
                <th>国家</th>
                <th>竞品命中</th>
                <th>AI 当前高频引用的外部信源样本</th>
                <th>推荐动作</th>
              </tr>
            </thead>
            <tbody>
              {insights.opportunities.map((opp) => (
                <tr key={opp.promptId}>
                  <td>
                    <strong>{opp.promptText}</strong>
                    <div style={{ fontSize: 12, color: '#64748b' }}>
                      角色：{opp.persona} · 阶段：{opp.stage}
                    </div>
                  </td>
                  <td><span className="geo-pill info">{opp.country}</span></td>
                  <td>
                    {opp.competitorHits.length > 0 ? (
                      <span className="geo-pill danger">{opp.competitorHits.join(', ')}</span>
                    ) : (
                      <span style={{ color: '#64748b', fontSize: 12 }}>暂无特定竞品垄断</span>
                    )}
                  </td>
                  <td>
                    {opp.sampleCitations.length === 0 ? (
                      <span style={{ color: '#94a3b8', fontSize: 12 }}>无公开外链样本</span>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {opp.sampleCitations.slice(0, 2).map((u) => (
                          <button
                            key={u}
                            type="button"
                            className="geo-btn sm"
                            style={{ justifyContent: 'flex-start', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}
                            onClick={() => onOpenExternalUrl(u)}
                          >
                            🔗 {u}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="geo-btn sm emerald"
                      onClick={() => onCreateDraftFromOpportunity(opp)}
                    >
                      生成夺位落地页
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="geo-card">
        <div className="geo-card-header">
          <h3 className="geo-card-title">
            最新批次逐引擎探测回答明细 {runs[0] ? `（检测时间：${new Date(runs[0].createdAt).toLocaleString()}）` : ''}
          </h3>
        </div>
        {filteredResults.length === 0 ? (
          <div className="geo-empty">暂无探测记录，点击右上角「立即执行批量探测」获取实时 AI 回答数据。</div>
        ) : (
          <table className="geo-table">
            <thead>
              <tr>
                <th>引擎通道</th>
                <th>国家</th>
                <th>买家提问</th>
                <th>品牌提及 & 顺位</th>
                <th>情感倾向</th>
                <th>GEO 得分</th>
                <th>详情</th>
              </tr>
            </thead>
            <tbody>
              {filteredResults.map((item) => {
                const isExpanded = expandedId === item.id;
                return (
                  <Fragment key={item.id}>
                    <tr>
                      <td><span className="geo-pill info">{item.engine}</span></td>
                      <td>{item.country}</td>
                      <td>{item.promptText}</td>
                      <td>
                        {item.mentioned ? (
                          <span className="geo-pill ok">
                            已提及（第 {item.rankPosition} 梯队 · {item.mentionCount} 次）
                          </span>
                        ) : (
                          <span className="geo-pill danger">未提及</span>
                        )}
                      </td>
                      <td>{item.sentiment}</td>
                      <td><strong>{item.score}</strong></td>
                      <td>
                        <button
                          type="button"
                          className="geo-btn sm"
                          onClick={() => setExpandedId(isExpanded ? '' : item.id)}
                        >
                          {isExpanded ? '收起' : '查看回答'}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr key={`${item.id}-detail`}>
                        <td colSpan={7} style={{ background: '#f8fafc', padding: 14 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                            AI 回答摘要：
                          </div>
                          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, color: '#334155', marginBottom: 10 }}>
                            {item.answerExcerpt || '（无文本摘要）'}
                          </div>
                          {item.citations.length > 0 && (
                            <div className="geo-actions-row">
                              <span style={{ fontSize: 12, color: '#64748b' }}>引用来源：</span>
                              {item.citations.map((u) => (
                                <button
                                  key={u}
                                  type="button"
                                  className="geo-btn sm"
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
