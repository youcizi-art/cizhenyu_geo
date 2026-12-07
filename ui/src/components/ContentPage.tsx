import { useEffect, useState } from 'react';
import type { ContentDraft, FaqPair, OwnedPage, ProjectProfile } from '../types/geo';

interface ContentPageProps {
  profile: ProjectProfile;
  drafts: ContentDraft[];
  ownedPages: OwnedPage[];
  cmsCollections: string[];
  presetQuery: { promptId?: string; targetQuery: string; contentType?: string } | null;
  busyAction: string;
  onGenerateDraft: (params: {
    promptId?: string;
    targetQuery: string;
    contentType: string;
    cmsCollection: string;
    preferBizModel: boolean;
    mode: 'create' | 'refresh';
  }) => void;
  onLoadRefreshPage: (logical: string, entityId: string, query: string) => void;
  onSaveDraft: (draft: Partial<ContentDraft>) => void;
  onDeleteDraft: (id: string) => void;
  onPublishCms: (params: { draftId: string; siteKey: string; collection: string; mode: 'draft' | 'publish'; syncKb?: boolean }) => void;
}

export function ContentPage({
  profile,
  drafts,
  ownedPages,
  cmsCollections,
  presetQuery,
  busyAction,
  onGenerateDraft,
  onLoadRefreshPage,
  onSaveDraft,
  onDeleteDraft,
  onPublishCms,
}: ContentPageProps) {
  const [targetQuery, setTargetQuery] = useState(presetQuery?.targetQuery || '');
  const [promptId, setPromptId] = useState(presetQuery?.promptId || '');
  const [contentType, setContentType] = useState(presetQuery?.contentType || 'comparison_guide');
  const [cmsCollection, setCmsCollection] = useState(cmsCollections[0] || 'article');
  const [useBizAgent, setUseBizAgent] = useState(true);
  const [selectedCmsPage, setSelectedCmsPage] = useState('');

  const [selectedId, setSelectedId] = useState(drafts[0]?.id || '');
  const activeDraft = drafts.find((d) => d.id === selectedId) || drafts[0] || null;
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [blufSummary, setBlufSummary] = useState('');
  const [bodyMarkdown, setBodyMarkdown] = useState('');
  const [faqList, setFaqList] = useState<FaqPair[]>([]);
  const [jsonLd, setJsonLd] = useState('');
  const [confirmMode, setConfirmMode] = useState<'draft' | 'publish' | null>(null);
  const [syncKb, setSyncKb] = useState(false);

  useEffect(() => {
    if (presetQuery?.targetQuery) {
      setTargetQuery(presetQuery.targetQuery);
      setPromptId(presetQuery.promptId || '');
      if (presetQuery.contentType) setContentType(presetQuery.contentType);
    }
  }, [presetQuery]);

  useEffect(() => {
    if (activeDraft) {
      setSelectedId(activeDraft.id);
      setTitle(activeDraft.title);
      setSlug(activeDraft.slug);
      setBlufSummary(activeDraft.blufSummary);
      setBodyMarkdown(activeDraft.bodyMarkdown);
      setFaqList(activeDraft.faq || []);
      setJsonLd(activeDraft.jsonLd);
      setCmsCollection(activeDraft.cmsCollection || cmsCollections[0] || 'article');
    }
  }, [activeDraft, cmsCollections]);

  const cmsBackedPages = ownedPages.filter((p) => p.cmsEntityId);

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">05 · GEO 内容工厂与旧页改造</h1>
          <p className="gf-page-desc">强制锚定 CRM 知识库与原子事实卡，禁止无依据生成假文；支持新建专题页与拉取现网 CMS 旧页改造。</p>
        </div>
      </div>

      <div className="gf-grid-2" style={{ gap: 16, marginBottom: 16 }}>
        <div className="gf-card">
          <div className="gf-between" style={{ marginBottom: 8 }}>
            <strong style={{ fontSize: 14 }}>模式 A：新建 GEO 落地页</strong>
            <label style={{ fontSize: 12, color: '#6b7280', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <input type="checkbox" checked={useBizAgent} onChange={(e) => setUseBizAgent(e.target.checked)} />
              使用 geo-content 业务模型（推荐）
            </label>
          </div>
          <input className="gf-input" style={{ marginBottom: 8 }} value={targetQuery} onChange={(e) => setTargetQuery(e.target.value)} placeholder="输入目标买家问题…" />
          <div className="gf-row" style={{ gap: 8 }}>
            <select className="gf-select" style={{ flex: 1 }} value={contentType} onChange={(e) => setContentType(e.target.value)}>
              <option value="comparison_guide">选型对比指南</option>
              <option value="buying_guide">采购决策指南</option>
              <option value="technical_doc">产品技术文档</option>
              <option value="supplier_evaluation">供应商评估清单</option>
              <option value="faq_hub">FAQ 问答专题</option>
            </select>
            <select className="gf-select" style={{ width: 120 }} value={cmsCollection} onChange={(e) => setCmsCollection(e.target.value)}>
              {cmsCollections.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <button
              type="button"
              className="gf-btn primary"
              disabled={!targetQuery.trim() || Boolean(busyAction)}
              onClick={() => onGenerateDraft({ promptId, targetQuery: targetQuery.trim(), contentType, cmsCollection, preferBizModel: useBizAgent, mode: 'create' })}
            >
              {busyAction === 'generateDraft' ? '生成中…' : '生成草稿'}
            </button>
          </div>
        </div>

        <div className="gf-card">
          <strong style={{ fontSize: 14, display: 'block', marginBottom: 8 }}>模式 B：拉取 CMS 现网旧页做 GEO 改造</strong>
          <p className="gf-help" style={{ marginTop: 0 }}>保留原页面 URL 权重，补齐首屏 `_geo.short_answer` 结论块、对比表与 FAQ。</p>
          <div className="gf-row" style={{ gap: 8 }}>
            <select className="gf-select" style={{ flex: 1 }} value={selectedCmsPage} onChange={(e) => setSelectedCmsPage(e.target.value)}>
              <option value="">选择已同步的现网 CMS 页面 ({cmsBackedPages.length})</option>
              {cmsBackedPages.map((p) => (
                <option key={p.url} value={`${p.collection}::${p.cmsEntityId}::${p.title || p.slug}`}>
                  [{p.collection}] {p.title || p.slug} {p.shortAnswer ? '✓已有简答' : '⚠缺简答'}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="gf-btn primary"
              disabled={!selectedCmsPage || Boolean(busyAction)}
              onClick={() => {
                const [col, eid, q] = selectedCmsPage.split('::');
                onLoadRefreshPage(col, eid, q);
              }}
            >
              拉取改造
            </button>
          </div>
        </div>
      </div>

      <div className="gf-studio-split">
        <div className="gf-card" style={{ padding: 12 }}>
          <strong style={{ fontSize: 14, display: 'block', marginBottom: 10 }}>草稿与发布队列 ({drafts.length})</strong>
          {drafts.length === 0 ? (
            <div className="gf-empty">暂无内容草稿</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {drafts.map((d) => (
                <div
                  key={d.id}
                  onClick={() => setSelectedId(d.id)}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    border: `1px solid ${activeDraft?.id === d.id ? '#2563eb' : '#eaedf2'}`,
                    background: activeDraft?.id === d.id ? '#eff6ff' : '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
                    <span className="gf-pill info" style={{ marginRight: 6 }}>{d.mode === 'refresh' ? '旧页改造' : '新建'}</span>
                    {d.title}
                  </div>
                  <div className="gf-between">
                    <span className={`gf-pill ${d.gateReport?.passed ? 'ok' : 'warn'}`}>质检 {d.gateScore} 分</span>
                    <span className={`gf-pill ${d.status === 'published' ? 'ok' : 'info'}`}>{d.status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {activeDraft ? (
          <div className="gf-card">
            <div className="gf-between" style={{ marginBottom: 12 }}>
              <div>
                <strong>Quality Gate v2：{activeDraft.gateScore}/100</strong>
                <span className={`gf-pill ${activeDraft.gateReport?.passed ? 'ok' : 'danger'}`} style={{ marginLeft: 8 }}>
                  {activeDraft.gateReport?.passed ? '通过放行' : '闸门拦截'}
                </span>
                {activeDraft.recheckDueAt && (
                  <span className="gf-pill info" style={{ marginLeft: 8 }}>复测日 {new Date(activeDraft.recheckDueAt).toLocaleDateString()}</span>
                )}
              </div>
              <div className="gf-row">
                <button type="button" className="gf-btn sm" onClick={() => onSaveDraft({ id: activeDraft.id, title, slug, cmsCollection, blufSummary, bodyMarkdown, faq: faqList, jsonLd })}>
                  保存并重检
                </button>
                <button type="button" className="gf-btn sm" disabled={!profile.siteKey || !activeDraft.gateReport?.passed} onClick={() => setConfirmMode('draft')}>
                  推 CMS 草稿
                </button>
                <button type="button" className="gf-btn sm green" disabled={!profile.siteKey || !activeDraft.gateReport?.passed} onClick={() => setConfirmMode('publish')}>
                  确认发布官网
                </button>
                <button type="button" className="gf-btn sm" onClick={() => onDeleteDraft(activeDraft.id)}>删</button>
              </div>
            </div>

            {confirmMode && (
              <div className="gf-alert-banner" style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 13 }}>
                  确认以 <strong>{confirmMode === 'publish' ? '正式发布' : '草稿箱'}</strong> 推送《{title}》至 CMS（{cmsCollection}）？
                  {confirmMode === 'publish' && (
                    <label style={{ marginLeft: 12, fontSize: 12 }}>
                      <input type="checkbox" checked={syncKb} onChange={(e) => setSyncKb(e.target.checked)} /> 同步回 CRM 知识库
                    </label>
                  )}
                </div>
                <div className="gf-row">
                  <button
                    type="button"
                    className="gf-btn sm primary"
                    onClick={() => {
                      onPublishCms({ draftId: activeDraft.id, siteKey: profile.siteKey, collection: cmsCollection, mode: confirmMode, syncKb });
                      setConfirmMode(null);
                    }}
                  >
                    确认执行
                  </button>
                  <button type="button" className="gf-btn sm" onClick={() => setConfirmMode(null)}>取消</button>
                </div>
              </div>
            )}

            {(activeDraft.gateReport?.warnings || []).length > 0 && (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: 10, borderRadius: 8, marginBottom: 12, fontSize: 12, color: '#991b1b' }}>
                {activeDraft.gateReport.warnings!.map((w) => <div key={w}>⚠ {w}</div>)}
              </div>
            )}

            <div className="gf-row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {(activeDraft.gateReport?.checks || []).map((c) => (
                <span key={c.key} className={`gf-pill ${c.passed ? 'ok' : 'warn'}`} title={c.detail}>
                  {c.passed ? '✓' : '!'} {c.label}
                </span>
              ))}
            </div>

            <div className="gf-field">
              <label>标题</label>
              <input className="gf-input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="gf-field">
              <label>首屏直接结论（写入 CMS `_geo.short_answer`，建议 40–110 词）</label>
              <textarea className="gf-textarea" value={blufSummary} onChange={(e) => setBlufSummary(e.target.value)} />
            </div>
            <div className="gf-field">
              <label>正文 Markdown（含对比表格与站内内链）</label>
              <textarea className="gf-textarea" style={{ minHeight: 200 }} value={bodyMarkdown} onChange={(e) => setBodyMarkdown(e.target.value)} />
            </div>
            <div className="gf-field">
              <div className="gf-between" style={{ marginBottom: 6 }}>
                <label style={{ marginBottom: 0 }}>FAQ 问答（{faqList.length} 组）</label>
                <button type="button" className="gf-btn sm" onClick={() => setFaqList([...faqList, { question: '', answer: '' }])}>+ 新增 FAQ</button>
              </div>
              {faqList.map((f, idx) => (
                <div key={idx} style={{ background: '#fafbfd', padding: 8, borderRadius: 8, marginBottom: 6, border: '1px solid #eaedf2' }}>
                  <input className="gf-input" style={{ marginBottom: 4 }} value={f.question} onChange={(e) => setFaqList((prev) => prev.map((x, i) => (i === idx ? { ...x, question: e.target.value } : x)))} placeholder="问题" />
                  <textarea className="gf-textarea" style={{ minHeight: 46 }} value={f.answer} onChange={(e) => setFaqList((prev) => prev.map((x, i) => (i === idx ? { ...x, answer: e.target.value } : x)))} placeholder="回答" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="gf-card gf-empty">请从左侧选择草稿，或在上方新建/拉取旧页。</div>
        )}
      </div>
    </div>
  );
}
