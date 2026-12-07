import { useState } from 'react';
import type { AuthorityWorkOrder, WorkspaceSnapshot } from '../types/geo';

interface AuthorityPageProps {
  workspace: WorkspaceSnapshot;
  busyAction: string;
  onScoutAuthority: () => void;
  onUpsertOrder: (order: Partial<AuthorityWorkOrder>) => void;
  onDeleteOrder: (id: string) => void;
  onOpenUrl: (url: string) => void;
}

const SOURCE_TYPE_LABELS: Record<string, string> = {
  list_review: '榜单 / 评测站',
  directory_assoc: '行业目录 / 协会',
  forum_community: '社区论坛',
  editorial_media: '行业媒体 / 百科',
  competitor_owned: '竞品官网',
  own_site: '我方官网',
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待人工执行',
  submitted: '已提交待审',
  live: '已上线(待复测)',
  verified_cited: '已验证被 AI 引用',
};

export function AuthorityPage({
  workspace,
  busyAction,
  onScoutAuthority,
  onUpsertOrder,
  onDeleteOrder,
  onOpenUrl,
}: AuthorityPageProps) {
  const { citationSources, workOrders } = workspace;
  const [title, setTitle] = useState('');
  const [domain, setDomain] = useState('');
  const [channel, setChannel] = useState('directory_assoc');
  const [editingLiveUrl, setEditingLiveUrl] = useState<Record<string, string>>({});

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">06 · 外部权威与品牌声誉（Follow-the-Citations）</h1>
          <p className="gf-page-desc">基于真实 AI 引用信源排行定位高权重外部站点，通过人工外发工单 + 上线 URL 回执沉淀权威背书，禁止黑帽群发。</p>
        </div>
        <button type="button" className="gf-btn primary" disabled={Boolean(busyAction)} onClick={onScoutAuthority}>
          {busyAction === 'authorityScout' ? '扫描信源中…' : '聚合 AI 引用源 & 扫描提及'}
        </button>
      </div>

      {/* 高频被引信源五分类排行 */}
      <div className="gf-card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>AI 高频引用外部信源排行（{citationSources.length} 个域名）</h3>
        {citationSources.length === 0 ? (
          <p className="gf-help">暂无引用源统计。请先跑监测或点击右上角「聚合 AI 引用源」（将联动 DataForSEO LLM Mentions Top Domains）。</p>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th>域名</th>
                <th style={{ width: 120 }}>信源类型</th>
                <th style={{ width: 80 }}>引用频次</th>
                <th style={{ width: 90 }}>含我方</th>
                <th>出现竞品</th>
                <th style={{ width: 110 }}>行动</th>
              </tr>
            </thead>
            <tbody>
              {citationSources.slice(0, 25).map((s) => (
                <tr key={s.domain}>
                  <td><strong>{s.domain}</strong></td>
                  <td><span className="gf-pill info">{SOURCE_TYPE_LABELS[s.sourceType] || s.sourceType}</span></td>
                  <td>{s.citationCount}</td>
                  <td>{s.listsOwn ? <span className="gf-pill ok">已含</span> : <span className="gf-pill warn">缺失</span>}</td>
                  <td style={{ fontSize: 12 }}>{(s.competitors || []).join(', ') || '—'}</td>
                  <td>
                    {!s.listsOwn && s.sourceType !== 'competitor_owned' && s.sourceType !== 'own_site' ? (
                      <button
                        type="button"
                        className="gf-btn sm primary"
                        onClick={() =>
                          onUpsertOrder({
                            channel: s.sourceType,
                            targetDomain: s.domain,
                            targetUrl: s.sampleUrls?.[0] || `https://${s.domain}`,
                            title: `入驻/合作高频 AI 信源：${s.domain}`,
                            actionBrief: `AI 引用 ${s.citationCount} 次；竞品：${(s.competitors || []).join(', ') || '无'}`,
                            priority: s.competitors?.length ? 1 : 2,
                            status: 'pending',
                          })
                        }
                      >
                        建曝光工单
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* 外部曝光人工工单与上线回执 */}
      <div className="gf-card">
        <h3 style={{ marginTop: 0 }}>外部曝光人工工单与回执（{workOrders.length} 项）</h3>
        <div className="gf-row" style={{ gap: 8, marginBottom: 12 }}>
          <select className="gf-select" style={{ width: 145 }} value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="directory_assoc">行业目录 / 协会</option>
            <option value="list_review">榜单 / 评测站</option>
            <option value="forum_community">社区论坛</option>
            <option value="editorial_media">行业媒体</option>
          </select>
          <input className="gf-input" style={{ width: 180 }} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="目标域名（如 thomasnet.com）" />
          <input className="gf-input" style={{ flex: 1 }} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="工单动作说明…" />
          <button
            type="button"
            className="gf-btn primary"
            disabled={!title.trim()}
            onClick={() => {
              onUpsertOrder({ channel, targetDomain: domain.trim(), title: title.trim(), status: 'pending', priority: 2 });
              setTitle(''); setDomain('');
            }}
          >
            + 新建工单
          </button>
        </div>

        {workOrders.length === 0 ? (
          <p className="gf-help" style={{ margin: 0 }}>暂无外部曝光工单。</p>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th>工单标题与目标域</th>
                <th style={{ width: 130 }}>状态</th>
                <th style={{ width: 240 }}>上线 URL 回执</th>
                <th style={{ width: 70 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {workOrders.map((o) => {
                const draftUrl = editingLiveUrl[o.id] ?? o.liveUrl ?? '';
                return (
                  <tr key={o.id}>
                    <td>
                      <strong>{o.title}</strong>
                      <div className="gf-help">{o.targetDomain} · {o.actionBrief}</div>
                    </td>
                    <td>
                      <select
                        className="gf-select"
                        value={o.status}
                        onChange={(e) => onUpsertOrder({ ...o, status: e.target.value as AuthorityWorkOrder['status'] })}
                      >
                        {Object.entries(ORDER_STATUS_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
                      </select>
                    </td>
                    <td>
                      <div className="gf-row" style={{ gap: 4 }}>
                        <input
                          className="gf-input"
                          value={draftUrl}
                          onChange={(e) => setEditingLiveUrl((prev) => ({ ...prev, [o.id]: e.target.value }))}
                          placeholder="上线后回填 URL"
                        />
                        <button
                          type="button"
                          className="gf-btn sm"
                          onClick={() => onUpsertOrder({ ...o, liveUrl: draftUrl, status: draftUrl ? 'live' : o.status })}
                        >
                          存
                        </button>
                        {o.liveUrl && (
                          <button type="button" className="gf-btn sm" onClick={() => onOpenUrl(o.liveUrl)}>开</button>
                        )}
                      </div>
                    </td>
                    <td><button type="button" className="gf-btn sm" onClick={() => onDeleteOrder(o.id)}>删</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
