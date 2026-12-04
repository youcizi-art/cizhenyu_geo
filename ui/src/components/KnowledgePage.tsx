import { useEffect, useState } from 'react';
import type { KbDocumentSummary, KnowledgeEntityPackSummary, ProjectProfile } from '../types/geo';

interface KnowledgePageProps {
  profile: ProjectProfile;
  bridgeConnected: boolean;
  busyAction: string;
  knowledgePack: KnowledgeEntityPackSummary | null;
  onSearch: (query: string) => Promise<{ hits: unknown[]; count: number; error?: string }>;
  onList: (search?: string) => Promise<{ documents: KbDocumentSummary[]; count: number }>;
  onSave: (doc: { title: string; content: string; domain: string; lang: string }) => Promise<void>;
  onSaveCrmSiteId: (crmSiteId: string) => void;
  onSyncFromCms: () => void;
  onBuildEntityPack: () => void;
}

/**
 * CRM 知识库 + geo-knowledge 实体/一致性/Schema 交付页
 */
export function KnowledgePage({
  profile,
  bridgeConnected,
  busyAction,
  knowledgePack,
  onSearch,
  onList,
  onSave,
  onSaveCrmSiteId,
  onSyncFromCms,
  onBuildEntityPack,
}: KnowledgePageProps) {
  const [crmSiteId, setCrmSiteId] = useState(profile.crmSiteId || profile.siteKey || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [hits, setHits] = useState<unknown[]>([]);
  const [docs, setDocs] = useState<KbDocumentSummary[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [domain, setDomain] = useState('product');
  const [lang, setLang] = useState('en');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setCrmSiteId(profile.crmSiteId || profile.siteKey || '');
  }, [profile.crmSiteId, profile.siteKey]);

  const refreshList = async () => {
    setLocalError('');
    try {
      const res = await onList();
      setDocs(Array.isArray(res.documents) ? res.documents : []);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (bridgeConnected && (profile.crmSiteId || profile.siteKey)) {
      void refreshList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridgeConnected, profile.projectId, profile.crmSiteId, profile.siteKey]);

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">知识库与品牌实体</h1>
          <p className="gf-page-desc">
            知识正文保存在 CRM；本页可生成品牌实体、知识图谱、Schema 方案与事实一致性检查，供内容工厂作证据真源。
          </p>
        </div>
        <div className="gf-row">
          <button
            type="button"
            className="gf-btn primary"
            disabled={Boolean(busyAction)}
            onClick={onBuildEntityPack}
          >
            {busyAction === 'knowledgeEntity' ? '生成中…' : '生成实体/一致性工件'}
          </button>
          <button type="button" className="gf-btn" disabled={Boolean(busyAction)} onClick={() => void refreshList()}>
            刷新文档列表
          </button>
          <button
            type="button"
            className="gf-btn"
            disabled={!bridgeConnected || Boolean(busyAction)}
            onClick={onSyncFromCms}
          >
            从 CMS 同步到知识库
          </button>
        </div>
      </div>

      {knowledgePack && (
        <div className="gf-card" style={{ marginBottom: 16 }}>
          <div className="gf-between" style={{ marginBottom: 10 }}>
            <strong>最近一次实体包</strong>
            <span className={`gf-pill ${knowledgePack.mode === 'artifact' ? 'ok' : 'warn'}`}>
              {knowledgePack.mode === 'artifact' ? '已写入工件池' : '仅本地'}
            </span>
          </div>
          <div className="gf-row" style={{ gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
            <span>一致性得分：{knowledgePack.factScore ?? '—'} / 100</span>
            <span>CRM 文档：{knowledgePack.kbDocCount ?? 0}</span>
            <span>图谱节点：{knowledgePack.nodeCount ?? 0}</span>
            <span>Schema 优先页：{knowledgePack.schemaPageCount ?? 0}</span>
          </div>
          {(knowledgePack.issues || []).length > 0 && (
            <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 13 }}>
              {knowledgePack.issues!.slice(0, 6).map((issue, idx) => (
                <li key={`${issue.issue}-${idx}`}>
                  <span className={`gf-pill ${issue.severity === 'high' ? 'danger' : issue.severity === 'medium' ? 'warn' : 'info'}`}>
                    {issue.severity || 'info'}
                  </span>{' '}
                  {issue.issue}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={{ flex: 1, minWidth: 220 }}>
            <div className="gf-label">CRM 站点 ID（site_id）</div>
            <input
              className="gf-input"
              value={crmSiteId}
              onChange={(e) => setCrmSiteId(e.target.value)}
              placeholder="与 CRM 后台站点一致；可先填 CMS siteKey 试连"
            />
          </label>
          <button
            type="button"
            className="gf-btn primary"
            disabled={Boolean(busyAction) || !crmSiteId.trim()}
            onClick={() => onSaveCrmSiteId(crmSiteId.trim())}
          >
            保存站点 ID
          </button>
        </div>
        {!bridgeConnected && (
          <p style={{ color: '#b45309', fontSize: 13, marginTop: 10 }}>未连接磁帧鱼客户端时无法调用 crmmcp。</p>
        )}
        {localError && <p style={{ color: '#b91c1c', fontSize: 13, marginTop: 10 }}>{localError}</p>}
      </div>

      <div className="gf-grid-2" style={{ gap: 16 }}>
        <div className="gf-card">
          <h3 style={{ marginTop: 0 }}>检索证据</h3>
          <div className="gf-row" style={{ gap: 8, marginBottom: 12 }}>
            <input
              className="gf-input"
              style={{ flex: 1 }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="输入买家问题或产品主题…"
            />
            <button
              type="button"
              className="gf-btn"
              disabled={Boolean(busyAction) || !searchQuery.trim()}
              onClick={() => {
                void (async () => {
                  setLocalError('');
                  try {
                    const res = await onSearch(searchQuery.trim());
                    setHits(Array.isArray(res.hits) ? res.hits : []);
                    if (res.error) setLocalError(res.error);
                  } catch (err) {
                    setLocalError(err instanceof Error ? err.message : String(err));
                  }
                })();
              }}
            >
              检索
            </button>
          </div>
          {hits.length === 0 ? (
            <p style={{ color: '#6b7280', fontSize: 13 }}>暂无命中。成文前也会自动检索并注入证据。</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 }}>
              {hits.slice(0, 8).map((hit, idx) => {
                const row = hit as { title?: string; score?: number; chunk?: { content?: string }; content?: string };
                const text = row.chunk?.content || row.content || '';
                return (
                  <li key={idx} style={{ marginBottom: 10 }}>
                    <strong>{row.title || `命中 ${idx + 1}`}</strong>
                    {row.score != null ? ` · ${Number(row.score).toFixed(2)}` : ''}
                    <div style={{ color: '#4b5563' }}>{String(text).slice(0, 220)}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="gf-card">
          <h3 style={{ marginTop: 0 }}>写入知识文档</h3>
          <input
            className="gf-input"
            style={{ marginBottom: 8 }}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="标题"
          />
          <select className="gf-input" style={{ marginBottom: 8 }} value={domain} onChange={(e) => setDomain(e.target.value)}>
            <option value="product">product</option>
            <option value="policy">policy</option>
            <option value="support">support</option>
            <option value="marketing">marketing</option>
            <option value="seo">seo</option>
          </select>
          <select className="gf-input" style={{ marginBottom: 8 }} value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="en">en</option>
            <option value="zh-CN">zh-CN</option>
            <option value="zh-TW">zh-TW</option>
            <option value="ja">ja</option>
          </select>
          <textarea
            className="gf-input"
            style={{ minHeight: 140, marginBottom: 8 }}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="可核验的产品/政策/规格正文…"
          />
          <button
            type="button"
            className="gf-btn primary"
            disabled={Boolean(busyAction) || !title.trim() || !content.trim()}
            onClick={() => {
              void (async () => {
                setLocalError('');
                try {
                  await onSave({ title: title.trim(), content: content.trim(), domain, lang });
                  setTitle('');
                  setContent('');
                  await refreshList();
                } catch (err) {
                  setLocalError(err instanceof Error ? err.message : String(err));
                }
              })();
            }}
          >
            保存到 CRM 知识库
          </button>
        </div>
      </div>

      <div className="gf-card" style={{ marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>文档列表（CRM）</h3>
        {docs.length === 0 ? (
          <p style={{ color: '#6b7280', fontSize: 13 }}>暂无文档，或尚未配置可用的 CRM site_id / 登录会话。</p>
        ) : (
          <table className="gf-table" style={{ width: '100%', fontSize: 13 }}>
            <thead>
              <tr>
                <th align="left">标题</th>
                <th align="left">域</th>
                <th align="left">状态</th>
                <th align="right">切片</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td>{d.title}</td>
                  <td>{d.domain || '—'}</td>
                  <td>{d.status || '—'}</td>
                  <td align="right">{d.chunks_count ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
