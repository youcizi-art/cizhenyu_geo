import { Fragment, useState } from 'react';
import { geoApi } from '../api/geoApi';
import type {
  CitationOpportunity,
  CostEstimateResult,
  MonitorInsights,
  MonitorRun,
  MonitorSample,
  MonitorTrend,
} from '../types/geo';

interface TrackingPageProps {
  projectId: string;
  runs: MonitorRun[];
  samples: MonitorSample[];
  insights: MonitorInsights;
  monitorTrend: MonitorTrend;
  busyAction: string;
  onRunMonitor: (params: { channels: string[]; repeats: number; skipRecentDays: number }) => void;
  onOverrideSample: (sampleId: string, override: Record<string, unknown>) => void;
  onBuildMonthlyReport: () => void;
  onWriteForOpportunity: (opp: CitationOpportunity) => void;
  onOpenUrl: (url: string) => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const CHANNEL_OPTIONS = [
  { id: 'google_aio', label: 'Google AI Overview（默认）', tier: '常规' },
  { id: 'chatgpt_api', label: 'ChatGPT 联网 API（默认）', tier: '常规' },
  { id: 'perplexity_api', label: 'Perplexity 联网 API（默认）', tier: '常规' },
  { id: 'gemini_api', label: 'Gemini 联网 API', tier: '常规' },
  { id: 'claude_api', label: 'Claude 联网 API', tier: '常规' },
  { id: 'chatgpt_web', label: 'ChatGPT 真实网页实采 (Scraper)', tier: '高保真精测' },
  { id: 'gemini_web', label: 'Gemini 真实网页实采 (Scraper)', tier: '高保真精测' },
  { id: 'gateway_grounded', label: '用户自配联网网关', tier: '自配' },
];

export function TrackingPage({
  projectId,
  runs,
  samples,
  insights,
  monitorTrend,
  busyAction,
  onRunMonitor,
  onOverrideSample,
  onBuildMonthlyReport,
  onWriteForOpportunity,
  onOpenUrl,
  onNotify,
}: TrackingPageProps) {
  const [channels, setChannels] = useState<string[]>(['google_aio', 'chatgpt_api', 'perplexity_api']);
  const [repeats, setRepeats] = useState(1);
  const [skipRecentDays, setSkipRecentDays] = useState(0);
  const [estimate, setEstimate] = useState<CostEstimateResult | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [expandedId, setExpandedId] = useState('');

  const toggleChannel = (id: string) => {
    setChannels((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleEstimate = async () => {
    if (!channels.length) return onNotify('err', '请至少勾选 1 个监测通道');
    setEstimating(true);
    try {
      const res = await geoApi.estimateMonitorCost(projectId, { channels, repeats });
      setEstimate(res);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : String(err));
    } finally {
      setEstimating(false);
    }
  };

  const m = insights.metrics;

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">07 · AI 搜索效果监测（多通道独立实采）</h1>
          <p className="gf-page-desc">失败样本单列不计入分母；运行前支持费用预估与余额校验；支持展开完整原始回答与人工改判。</p>
        </div>
        <div className="gf-row">
          <button type="button" className="gf-btn" disabled={Boolean(busyAction)} onClick={onBuildMonthlyReport}>
            {busyAction === 'monthlyReport' ? '生成中…' : '生成月度运营报告'}
          </button>
        </div>
      </div>

      {/* 采样控制与费用预估面板 */}
      <div className="gf-card" style={{ marginBottom: 16 }}>
        <strong style={{ fontSize: 14, display: 'block', marginBottom: 10 }}>采样通道与控本配置</strong>
        <div className="gf-row" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          {CHANNEL_OPTIONS.map((ch) => (
            <label key={ch.id} style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', border: '1px solid #e5e7eb', borderRadius: 8, background: channels.includes(ch.id) ? '#eff6ff' : '#fff' }}>
              <input type="checkbox" checked={channels.includes(ch.id)} onChange={() => toggleChannel(ch.id)} />
              <span>{ch.label}</span>
              <span className={`gf-pill ${ch.tier === '高保真精测' ? 'warn' : 'info'}`}>{ch.tier}</span>
            </label>
          ))}
        </div>
        <div className="gf-row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 12 }}>
            每题重复采样次数：
            <select className="gf-select" style={{ width: 90, marginLeft: 6 }} value={repeats} onChange={(e) => setRepeats(Number(e.target.value))}>
              <option value={1}>1 次 (日常)</option>
              <option value={2}>2 次</option>
              <option value={3}>3 次 (精测)</option>
            </select>
          </label>
          <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <input type="checkbox" checked={skipRecentDays > 0} onChange={(e) => setSkipRecentDays(e.target.checked ? 7 : 0)} />
            跳过近 7 天已成功采样的问题（防重复扣费）
          </label>
          <button type="button" className="gf-btn sm" disabled={estimating || !channels.length} onClick={() => void handleEstimate()}>
            {estimating ? '估算中…' : '1. 预估费用与查余额'}
          </button>
          <button
            type="button"
            className="gf-btn primary"
            disabled={busyAction === 'monitorRun' || !channels.length}
            onClick={() => onRunMonitor({ channels, repeats, skipRecentDays })}
          >
            {busyAction === 'monitorRun' ? '多通道并发采集中…' : '2. 启动真实监测'}
          </button>
        </div>

        {estimate && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12 }}>
            预计监测 <strong>{estimate.promptCount}</strong> 题 × <strong>{estimate.channels.length}</strong> 通道 × <strong>{estimate.repeats}</strong> 轮 = 预估费用 <strong>${estimate.estimatedCostUsd}</strong> USD
            {estimate.balanceUsd != null ? ` · DataForSEO 当前余额 $${estimate.balanceUsd.toFixed(2)} USD` : estimate.balanceError ? ` · 余额查询提示：${estimate.balanceError}` : ''}
          </div>
        )}
      </div>

      {/* 分通道表现表 */}
      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-between" style={{ marginBottom: 10 }}>
          <strong style={{ fontSize: 14 }}>分通道指标对比（历史有效轮次：{monitorTrend.runCount}）</strong>
          <span className="gf-help">有效样本 {m.validSamples} · 失败 {m.errorSamples} · 无AI答案 {m.noAnswerSamples}</span>
        </div>
        {insights.byChannel.length === 0 ? (
          <p className="gf-help" style={{ margin: 0 }}>尚无有效分通道数据。</p>
        ) : (
          <table className="gf-table">
            <thead>
              <tr><th>通道类型</th><th>平台引擎</th><th>有效样本</th><th>提及率</th><th>推荐率</th><th>官网引用率</th></tr>
            </thead>
            <tbody>
              {insights.byChannel.map((c) => (
                <tr key={`${c.channelType}-${c.engine}`}>
                  <td><span className="gf-pill info">{c.channelType}</span></td>
                  <td><strong>{c.engine}</strong></td>
                  <td>{c.samples}</td>
                  <td>{c.mentionRate}%</td>
                  <td>{c.recommendedRate}%</td>
                  <td>{c.citationRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* 空白机会 */}
      {insights.opportunities.length > 0 && (
        <div className="gf-card" style={{ marginBottom: 16 }}>
          <strong style={{ fontSize: 14, display: 'block', marginBottom: 10 }}>待抢占空白问题（{insights.opportunities.length}）</strong>
          <table className="gf-table">
            <thead>
              <tr><th>问题</th><th>竞品占位</th><th>建议动作</th><th style={{ width: 95 }}>操作</th></tr>
            </thead>
            <tbody>
              {insights.opportunities.slice(0, 12).map((o) => (
                <tr key={o.promptId || o.promptText}>
                  <td>{o.promptText}</td>
                  <td style={{ fontSize: 12 }}>{o.competitorHits.join(', ') || '无'}</td>
                  <td><span className="gf-pill warn">{o.recommendedAction === 'refresh_existing_page' ? '旧页改造' : '新建页面'}</span></td>
                  <td><button type="button" className="gf-btn sm primary" onClick={() => onWriteForOpportunity(o)}>去创作</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 逐条样本与人工改判 */}
      <div className="gf-card">
        <div className="gf-between" style={{ marginBottom: 10 }}>
          <strong style={{ fontSize: 14 }}>最新一轮样本明细（共 {samples.length} 条）</strong>
          {runs[0] && <span className="gf-help">花费 ${runs[0].actualCostUsd} · {new Date(runs[0].createdAt).toLocaleString()}</span>}
        </div>
        {samples.length === 0 ? (
          <div className="gf-empty">暂无样本记录</div>
        ) : (
          <table className="gf-table">
            <thead>
              <tr><th>引擎</th><th>问题</th><th>状态</th><th>提及/推荐</th><th>官网引用</th><th>准确率</th><th style={{ width: 80 }}>原文</th></tr>
            </thead>
            <tbody>
              {samples.slice(0, 60).map((s) => {
                const open = expandedId === s.id;
                return (
                  <Fragment key={s.id}>
                    <tr>
                      <td><span className="gf-pill info">{s.engine}</span></td>
                      <td style={{ fontSize: 12 }}>{s.promptText}</td>
                      <td>
                        <span className={`gf-pill ${s.status === 'ok' ? 'ok' : s.status === 'no_answer' ? 'warn' : 'danger'}`}>
                          {s.status === 'ok' ? '有效' : s.status === 'no_answer' ? '无AI答案' : '通道失败'}
                        </span>
                      </td>
                      <td>
                        {s.status === 'ok'
                          ? s.recommended ? `主动推荐${s.rankPosition ? ` (#${s.rankPosition})` : ''}` : s.mentioned ? '仅提及' : '未提及'
                          : '—'}
                      </td>
                      <td>{s.citedOwnSite ? <span className="gf-pill ok">已引用</span> : '—'}</td>
                      <td style={{ fontSize: 12 }}>{s.accuracyStatus}</td>
                      <td>
                        <button type="button" className="gf-btn sm" onClick={() => setExpandedId(open ? '' : s.id)}>
                          {open ? '收起' : '核验'}
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={7} style={{ background: '#f8fafc', padding: 12 }}>
                          {s.status === 'error' ? (
                            <div style={{ color: '#b91c1c', fontSize: 12 }}>通道错误信息：{s.errorMessage}</div>
                          ) : (
                            <>
                              <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginBottom: 10 }}>{s.answerExcerpt || '（无正文）'}</div>
                              {s.citations?.length > 0 && (
                                <div className="gf-row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                                  <span className="gf-help">引用源：</span>
                                  {s.citations.map((c) => (
                                    <button key={c.url} type="button" className="gf-btn sm" onClick={() => onOpenUrl(c.url)}>
                                      {c.domain || c.url}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <div className="gf-row" style={{ gap: 6 }}>
                                <span className="gf-help">人工抽检改判：</span>
                                <button type="button" className="gf-btn sm" onClick={() => onOverrideSample(s.id, { mentioned: true, recommended: true })}>判为主动推荐</button>
                                <button type="button" className="gf-btn sm" onClick={() => onOverrideSample(s.id, { accuracyStatus: 'accurate' })}>事实准确</button>
                                <button type="button" className="gf-btn sm" onClick={() => onOverrideSample(s.id, { accuracyStatus: 'inaccurate' })}>事实有误</button>
                              </div>
                            </>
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
