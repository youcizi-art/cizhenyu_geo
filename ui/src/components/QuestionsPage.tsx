import { useState } from 'react';
import { geoApi } from '../api/geoApi';
import type {
  ProjectProfile,
  PromptExploreResult,
  PromptResearchResult,
  PromptTopic,
  TrackingPrompt,
} from '../types/geo';

interface QuestionsPageProps {
  projectId: string;
  profile: ProjectProfile;
  topics: PromptTopic[];
  prompts: TrackingPrompt[];
  busyAction: string;
  onUpsertTopic: (name: string) => void;
  onAddPrompts: (items: Array<Partial<TrackingPrompt>>) => void;
  onUpdatePrompt: (id: string, patch: Partial<TrackingPrompt>) => void;
  onDeletePrompt: (id: string) => void;
  onMapPages: () => void;
  onImportGsc: () => void;
  onFanoutAgent: () => void;
  onPublishResearch: () => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const INTENT_LABELS: Record<string, string> = {
  product_cognition: '产品认知',
  product_selection: '产品选择',
  product_comparison: '产品对比',
  sourcing: '采购需求',
  business_decision: '商业决策',
  technical: '产品技术',
  supplier_eval: '供应商评估',
};

export function QuestionsPage({
  projectId,
  profile,
  topics,
  prompts,
  busyAction,
  onUpsertTopic,
  onAddPrompts,
  onUpdatePrompt,
  onDeletePrompt,
  onMapPages,
  onImportGsc,
  onFanoutAgent,
  onPublishResearch,
  onNotify,
}: QuestionsPageProps) {
  const [subTab, setSubTab] = useState<'tracked' | 'research' | 'explorer'>('tracked');
  const [topicName, setTopicName] = useState('');
  const [newQ, setNewQ] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [country, setCountry] = useState(profile.targetCountries[0] || 'US');

  // Prompt Research 状态
  const [seedInput, setSeedInput] = useState((profile.coreProducts || []).slice(0, 2).join(', '));
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchRes, setResearchRes] = useState<PromptResearchResult | null>(null);

  // Prompt Explorer 状态
  const [exploreQuery, setExploreQuery] = useState('');
  const [exploreBusy, setExploreBusy] = useState(false);
  const [exploreRes, setExploreRes] = useState<PromptExploreResult | null>(null);

  const runResearch = async () => {
    setResearchBusy(true);
    try {
      const seeds = seedInput.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
      const res = await geoApi.researchPrompts(projectId, { seedKeywords: seeds, country, platform: 'google' });
      setResearchRes(res);
      onNotify('ok', `已挖掘 ${res.candidates.length} 条真实候选问题`);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : String(err));
    } finally {
      setResearchBusy(false);
    }
  };

  const runExplore = async () => {
    if (!exploreQuery.trim()) return;
    setExploreBusy(true);
    try {
      const res = await geoApi.explorePrompt(projectId, {
        promptText: exploreQuery.trim(),
        country,
        channels: ['google_aio', 'chatgpt_api', 'perplexity_api'],
      });
      setExploreRes(res);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : String(err));
    } finally {
      setExploreBusy(false);
    }
  };

  const recentCutoff = new Date(Date.now() - 7 * 86400000).toISOString();

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">02 · 用户问题与搜索意图研究</h1>
          <p className="gf-page-desc">三段式工作流：真实数据挖掘（DFS Mentions + PAA）→ 单题实时深潜（Explorer）→ 专题题库与 CMS 页面映射。</p>
        </div>
        <div className="gf-row">
          <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onImportGsc}>导入 GSC 问句</button>
          <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onMapPages}>自动映射 CMS 页面</button>
          <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onFanoutAgent}>拉起 geo-research</button>
          <button type="button" className="gf-btn sm primary" disabled={Boolean(busyAction) || !prompts.length} onClick={onPublishResearch}>沉淀研究工件</button>
        </div>
      </div>

      <div className="gf-subtabs" style={{ marginBottom: 16 }}>
        <button type="button" className={`gf-subtab ${subTab === 'tracked' ? 'active' : ''}`} onClick={() => setSubTab('tracked')}>
          追踪题库 ({prompts.length})
        </button>
        <button type="button" className={`gf-subtab ${subTab === 'research' ? 'active' : ''}`} onClick={() => setSubTab('research')}>
          问题挖掘 (DataForSEO)
        </button>
        <button type="button" className={`gf-subtab ${subTab === 'explorer' ? 'active' : ''}`} onClick={() => setSubTab('explorer')}>
          单题深潜 (Explorer)
        </button>
      </div>

      {subTab === 'tracked' && (
        <>
          <div className="gf-card" style={{ marginBottom: 16 }}>
            <div className="gf-row" style={{ gap: 8, marginBottom: 10 }}>
              <input className="gf-input" style={{ width: 220 }} value={topicName} onChange={(e) => setTopicName(e.target.value)} placeholder="新建专题簇（如 智能猫砂盆批发）" />
              <button type="button" className="gf-btn sm" disabled={!topicName.trim()} onClick={() => { onUpsertTopic(topicName.trim()); setTopicName(''); }}>
                + 新增专题
              </button>
              <span className="gf-help">现有专题：{topics.length ? topics.map((t) => t.name).join(' · ') : '暂无'}</span>
            </div>
            <div className="gf-row" style={{ gap: 8 }}>
              <input className="gf-input" style={{ flex: 1 }} value={newQ} onChange={(e) => setNewQ(e.target.value)} placeholder="手动添加海外买家自然语言提问…" />
              <select className="gf-select" style={{ width: 150 }} value={selectedTopicId} onChange={(e) => setSelectedTopicId(e.target.value)}>
                <option value="">不指定专题</option>
                {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <input className="gf-input" style={{ width: 68 }} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
              <button type="button" className="gf-btn primary" disabled={!newQ.trim()} onClick={() => { onAddPrompts([{ promptText: newQ.trim(), topicId: selectedTopicId, country }]); setNewQ(''); }}>
                加入题库
              </button>
            </div>
          </div>

          <div className="gf-card">
            {prompts.length === 0 ? (
              <div className="gf-empty">暂无追踪问题。请切换到「问题挖掘 (DataForSEO)」或点击「导入 GSC 问句」。</div>
            ) : (
              <table className="gf-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>启用</th>
                    <th>买家问题</th>
                    <th style={{ width: 95 }}>意图</th>
                    <th style={{ width: 62 }}>市场</th>
                    <th style={{ width: 180 }}>CMS 映射页</th>
                    <th style={{ width: 120 }}>最近状态</th>
                    <th style={{ width: 70 }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {prompts.map((p) => {
                    const recentlySampled = Boolean(p.lastCheckedAt && p.lastCheckedAt >= recentCutoff);
                    return (
                      <tr key={p.id}>
                        <td><input type="checkbox" checked={p.enabled} onChange={(e) => onUpdatePrompt(p.id, { enabled: e.target.checked })} /></td>
                        <td style={{ fontWeight: 500 }}>
                          {p.promptText}
                          {recentlySampled ? <span className="gf-pill ok" style={{ marginLeft: 6 }}>近7天已采</span> : null}
                        </td>
                        <td><span className="gf-pill info">{INTENT_LABELS[p.intentType] || p.intentType}</span></td>
                        <td>{p.country}</td>
                        <td style={{ fontSize: 12 }}>
                          {p.mappedPageUrl ? <span className="gf-pill ok">{p.mappedPageUrl.replace(/^https?:\/\/[^/]+/, '')}</span> : <span className="gf-pill warn">缺页待建</span>}
                        </td>
                        <td>
                          {p.latestMentionRate != null ? (
                            <span className={`gf-pill ${p.latestMentionRate > 0 ? 'ok' : 'danger'}`}>提及 {p.latestMentionRate}%</span>
                          ) : (
                            <span className="gf-help">未测</span>
                          )}
                        </td>
                        <td><button type="button" className="gf-btn sm" onClick={() => onDeletePrompt(p.id)}>删除</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {subTab === 'research' && (
        <div className="gf-card">
          <div className="gf-row" style={{ gap: 8, marginBottom: 12 }}>
            <input className="gf-input" style={{ flex: 1 }} value={seedInput} onChange={(e) => setSeedInput(e.target.value)} placeholder="输入 1–3 个核心品类短词（英文逗号分隔），如 automatic cat litter box" />
            <input className="gf-input" style={{ width: 70 }} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
            <button type="button" className="gf-btn primary" disabled={researchBusy} onClick={() => void runResearch()}>
              {researchBusy ? '挖掘中…' : '拉取真实问题与被引域'}
            </button>
          </div>
          {researchRes && (
            <div>
              <p className="gf-help" style={{ marginBottom: 10 }}>{researchRes.provenanceNote}</p>
              {researchRes.errors.length > 0 && (
                <div style={{ color: '#b45309', fontSize: 12, marginBottom: 10 }}>提示：{researchRes.errors.join('；')}</div>
              )}
              {researchRes.topCitedDomains.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <strong style={{ fontSize: 13 }}>该品类 AI 高频引用域名：</strong>
                  <div className="gf-row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                    {researchRes.topCitedDomains.map((d) => (
                      <span key={d.domain} className={`gf-pill ${d.isOwn ? 'ok' : 'info'}`}>{d.domain} ({d.count})</span>
                    ))}
                  </div>
                </div>
              )}
              <table className="gf-table">
                <thead>
                  <tr>
                    <th>候选问题</th>
                    <th style={{ width: 100 }}>来源</th>
                    <th style={{ width: 90 }}>意图</th>
                    <th style={{ width: 80 }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {researchRes.candidates.slice(0, 30).map((c) => (
                    <tr key={c.promptText}>
                      <td>{c.promptText}</td>
                      <td style={{ fontSize: 12 }}>{c.source}</td>
                      <td>{c.intentLabel}</td>
                      <td>
                        <button type="button" className="gf-btn sm primary" onClick={() => onAddPrompts([{ promptText: c.promptText, intentType: c.intentType, stage: c.stage, country: c.country, aiSearchVolume: c.aiSearchVolume }])}>
                          + 追踪
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'explorer' && (
        <div className="gf-card">
          <p className="gf-help" style={{ marginTop: 0 }}>实时对比单题在 Google AI Overview / ChatGPT / Perplexity 的回答与后台检索词（fanOutQueries），不污染定期追踪 KPI。</p>
          <div className="gf-row" style={{ gap: 8, marginBottom: 14 }}>
            <input className="gf-input" style={{ flex: 1 }} value={exploreQuery} onChange={(e) => setExploreQuery(e.target.value)} placeholder="输入单条客户问题实时深潜…" />
            <button type="button" className="gf-btn primary" disabled={exploreBusy || !exploreQuery.trim()} onClick={() => void runExplore()}>
              {exploreBusy ? '实时请求中…' : '多引擎实时对比'}
            </button>
          </div>
          {exploreRes && (
            <div style={{ display: 'grid', gap: 12 }}>
              {exploreRes.results.map((r) => (
                <div key={r.channel} style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 12 }}>
                  <div className="gf-between" style={{ marginBottom: 6 }}>
                    <strong>{r.engine}</strong>
                    <span className={`gf-pill ${r.status === 'ok' ? 'ok' : r.status === 'no_answer' ? 'warn' : 'danger'}`}>
                      {r.status === 'ok' ? (r.mentioned ? '提及我方' : '未提及') : r.status === 'no_answer' ? '未触发 AI 答案' : `失败：${r.errorMessage}`}
                    </span>
                  </div>
                  {r.answer && <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginBottom: 8 }}>{r.answer.slice(0, 900)}</div>}
                  {r.fanOutQueries?.length > 0 && (
                    <div style={{ fontSize: 12, color: '#1d4ed8', marginBottom: 6 }}>
                      后台检索/相关追问：{r.fanOutQueries.join(' | ')}
                    </div>
                  )}
                  {r.citations?.length > 0 && (
                    <div style={{ fontSize: 12, color: '#4b5563' }}>
                      引用源：{r.citations.slice(0, 6).map((c) => c.domain || c.url).join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
