import { useEffect, useState } from 'react';
import type { ContentDraft, FaqPair, ProjectProfile } from '../types/geo';

interface ContentStudioViewProps {
  profile: ProjectProfile;
  drafts: ContentDraft[];
  cmsCollections: string[];
  presetQuery: { promptId?: string; targetQuery: string; contentType?: string } | null;
  busyAction: string;
  onGenerateDraft: (params: {
    promptId?: string;
    targetQuery: string;
    contentType: string;
    cmsCollection: string;
    preferBizModel: boolean;
  }) => void;
  onSaveDraft: (draft: Partial<ContentDraft>) => void;
  onDeleteDraft: (id: string) => void;
  onPublishCms: (params: {
    draftId: string;
    siteKey: string;
    collection: string;
    mode: 'draft' | 'publish';
  }) => void;
}

/**
 * GEO 夺位内容工坊：事实锚定内容生成、确定性 0-100 质量门禁核验与 Payload CMS 直发
 */
export function ContentStudioView({
  profile,
  drafts,
  cmsCollections,
  presetQuery,
  busyAction,
  onGenerateDraft,
  onSaveDraft,
  onDeleteDraft,
  onPublishCms,
}: ContentStudioViewProps) {
  const [targetQuery, setTargetQuery] = useState(presetQuery?.targetQuery || '');
  const [promptId, setPromptId] = useState(presetQuery?.promptId || '');
  const [contentType, setContentType] = useState(presetQuery?.contentType || 'comparison_guide');
  const [cmsCollection, setCmsCollection] = useState(cmsCollections[0] || 'posts');
  const [preferBizModel, setPreferBizModel] = useState(false);

  const [selectedId, setSelectedId] = useState<string>(drafts[0]?.id || '');
  const activeDraft = drafts.find((d) => d.id === selectedId) || drafts[0] || null;

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [blufSummary, setBlufSummary] = useState('');
  const [bodyMarkdown, setBodyMarkdown] = useState('');
  const [faqList, setFaqList] = useState<FaqPair[]>([]);
  const [jsonLd, setJsonLd] = useState('');
  const [confirmMode, setConfirmMode] = useState<'draft' | 'publish' | null>(null);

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
      setCmsCollection(activeDraft.cmsCollection || cmsCollections[0] || 'posts');
    }
  }, [activeDraft, cmsCollections]);

  const handleSave = () => {
    if (!activeDraft) return;
    onSaveDraft({
      id: activeDraft.id,
      title,
      slug,
      cmsCollection,
      blufSummary,
      bodyMarkdown,
      faq: faqList,
      jsonLd,
    });
  };

  const updateFaqItem = (index: number, field: keyof FaqPair, val: string) => {
    setFaqList((prev) => prev.map((it, idx) => (idx === index ? { ...it, [field]: val } : it)));
  };

  return (
    <div>
      <div className="geo-card" style={{ marginBottom: 18 }}>
        <div className="geo-card-header" style={{ marginBottom: 10 }}>
          <h3 className="geo-card-title">新建事实锚定 GEO 夺位内容（BLUF 结论前置 + 参数对比表 + FAQ + JSON-LD）</h3>
          <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input
              type="checkbox"
              checked={preferBizModel}
              onChange={(e) => setPreferBizModel(e.target.checked)}
            />
            调用随包业务模型深度调研撰写
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: 10, alignItems: 'end' }}>
          <div className="geo-field" style={{ marginBottom: 0 }}>
            <label>目标海外买家提问词（Target Buyer Prompt）</label>
            <input
              className="geo-input"
              value={targetQuery}
              onChange={(e) => setTargetQuery(e.target.value)}
              placeholder="例如：How to select reliable ISO 9001 CNC aluminum machining suppliers for German OEMs?"
            />
          </div>
          <div className="geo-field" style={{ marginBottom: 0 }}>
            <label>高引用文章体裁</label>
            <select className="geo-select" value={contentType} onChange={(e) => setContentType(e.target.value)}>
              <option value="comparison_guide">供应商与工艺选型横评 (Comparison Guide)</option>
              <option value="supplier_evaluation">采购资质核验清单 (Supplier Evaluation)</option>
              <option value="spec_checklist">工程参数与标准白皮书 (Spec Checklist)</option>
            </select>
          </div>
          <div className="geo-field" style={{ marginBottom: 0 }}>
            <label>目标 CMS 集合</label>
            <select className="geo-select" value={cmsCollection} onChange={(e) => setCmsCollection(e.target.value)}>
              {cmsCollections.map((col) => (
                <option key={col} value={col}>
                  {col}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="geo-btn primary"
            disabled={!targetQuery.trim() || busyAction === 'generateDraft'}
            onClick={() =>
              onGenerateDraft({
                promptId,
                targetQuery: targetQuery.trim(),
                contentType,
                cmsCollection,
                preferBizModel,
              })
            }
          >
            {busyAction === 'generateDraft' ? '撰写并过检中…' : '✨ AI 生成夺位文章'}
          </button>
        </div>
      </div>

      <div className="geo-studio-layout">
        <div className="geo-card">
          <div className="geo-card-header">
            <h3 className="geo-card-title">内容资产库 ({drafts.length})</h3>
          </div>
          {drafts.length === 0 ? (
            <div className="geo-empty">尚无文章草稿，在上方输入买家提问或从空白机会池一键创建。</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {drafts.map((item) => {
                const active = activeDraft?.id === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      border: `1px solid ${active ? '#0f52ba' : '#e2e8f0'}`,
                      background: active ? '#eff6ff' : '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{item.title}</div>
                    <div className="geo-actions-row" style={{ justifyContent: 'space-between' }}>
                      <span className={`geo-pill ${item.gateScore >= 70 ? 'ok' : 'warn'}`}>
                        门禁 {item.gateScore} 分
                      </span>
                      <span className={`geo-pill ${item.status === 'published' ? 'ok' : 'info'}`}>
                        {item.status === 'published' ? '已发布 CMS' : item.status === 'approved' ? '已推草稿' : '待审校'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {activeDraft ? (
          <div className="geo-card">
            <div className="geo-card-header">
              <div>
                <h3 className="geo-card-title">确定性 AI 质量门禁核验（Quality Gate：{activeDraft.gateScore} / 100 分）</h3>
                {activeDraft.recheckDueAt && (
                  <div style={{ fontSize: 12, color: '#059669', marginTop: 2 }}>
                    ✓ 已安排自动复测时间：{new Date(activeDraft.recheckDueAt).toLocaleDateString()}
                  </div>
                )}
              </div>
              <div className="geo-actions-row">
                <button type="button" className="geo-btn sm" onClick={handleSave} disabled={Boolean(busyAction)}>
                  保存修改并重算门禁
                </button>
                <button
                  type="button"
                  className="geo-btn sm"
                  onClick={() => setConfirmMode('draft')}
                  disabled={!profile.siteKey}
                >
                  推送 CMS 草稿
                </button>
                <button
                  type="button"
                  className="geo-btn sm emerald"
                  onClick={() => setConfirmMode('publish')}
                  disabled={!profile.siteKey}
                  title={profile.siteKey ? '发布至 Payload CMS 并刷新站点缓存' : '请先在企业事实卡配置 siteKey'}
                >
                  正式发布至官网 CMS
                </button>
                <button type="button" className="geo-btn sm" onClick={() => onDeleteDraft(activeDraft.id)}>
                  删除
                </button>
              </div>
            </div>

            {confirmMode && (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', padding: 12, borderRadius: 8, marginBottom: 14 }}>
                <div style={{ fontSize: 13, marginBottom: 8 }}>
                  <strong>人工审核放行确认：</strong>即将把《{title}》以{' '}
                  <strong>{confirmMode === 'publish' ? '正式上线并刷新缓存' : '草稿待审'}</strong> 模式写入站点{' '}
                  <code>{profile.siteKey}</code> 的 <code>{cmsCollection}</code> 集合。
                </div>
                <div className="geo-actions-row">
                  <button
                    type="button"
                    className="geo-btn sm primary"
                    disabled={busyAction === 'publishCms'}
                    onClick={() => {
                      onPublishCms({
                        draftId: activeDraft.id,
                        siteKey: profile.siteKey,
                        collection: cmsCollection,
                        mode: confirmMode,
                      });
                      setConfirmMode(null);
                    }}
                  >
                    确认执行 CMS 写入
                  </button>
                  <button type="button" className="geo-btn sm" onClick={() => setConfirmMode(null)}>
                    取消
                  </button>
                </div>
              </div>
            )}

            {activeDraft.gateReport?.warnings?.length > 0 && (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: 10, borderRadius: 8, marginBottom: 12, fontSize: 12, color: '#991b1b' }}>
                {activeDraft.gateReport.warnings.map((w) => (
                  <div key={w}>⚠️ {w}</div>
                ))}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8, marginBottom: 16 }}>
              {(activeDraft.gateReport?.checks || []).map((c) => (
                <div key={c.key} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 7, padding: 8, fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                    <span>{c.label}</span>
                    <span style={{ color: c.passed ? '#059669' : '#d97706' }}>
                      {c.score}/{c.maxScore}
                    </span>
                  </div>
                  <div style={{ color: '#64748b', marginTop: 4 }}>{c.detail}</div>
                </div>
              ))}
            </div>

            <div className="geo-grid-2" style={{ gridTemplateColumns: '2fr 1fr', gap: 12, marginBottom: 0 }}>
              <div className="geo-field">
                <label>英文文章标题（H1 Title）</label>
                <input className="geo-input" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="geo-field">
                <label>URL Slug</label>
                <input className="geo-input" value={slug} onChange={(e) => setSlug(e.target.value)} />
              </div>
            </div>

            <div className="geo-field">
              <label>首屏开门见山结论块（BLUF Summary · 40–120 词最佳，供 AI 直接摘录引用）</label>
              <textarea
                className="geo-textarea"
                value={blufSummary}
                onChange={(e) => setBlufSummary(e.target.value)}
              />
            </div>

            <div className="geo-field">
              <label>Markdown 结构化正文（需包含客观参数对比表与选型核查清单）</label>
              <textarea
                className="geo-textarea"
                style={{ minHeight: 220, fontFamily: 'Consolas, monospace' }}
                value={bodyMarkdown}
                onChange={(e) => setBodyMarkdown(e.target.value)}
              />
            </div>

            <div className="geo-field">
              <label>
                结构化采购问答对（FAQ · {faqList.length} 组）{' '}
                <button
                  type="button"
                  className="geo-btn sm"
                  style={{ marginLeft: 8 }}
                  onClick={() => setFaqList([...faqList, { question: '', answer: '' }])}
                >
                  + 新增一组问答
                </button>
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {faqList.map((f, idx) => (
                  <div key={idx} style={{ background: '#f8fafc', padding: 10, borderRadius: 7, border: '1px solid #e2e8f0' }}>
                    <input
                      className="geo-input"
                      style={{ marginBottom: 6 }}
                      value={f.question}
                      onChange={(e) => updateFaqItem(idx, 'question', e.target.value)}
                      placeholder="Question"
                    />
                    <textarea
                      className="geo-textarea"
                      style={{ minHeight: 54 }}
                      value={f.answer}
                      onChange={(e) => updateFaqItem(idx, 'answer', e.target.value)}
                      placeholder="Answer"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="geo-field" style={{ marginBottom: 0 }}>
              <label>随文内嵌 Schema.org JSON-LD</label>
              <textarea
                className="geo-code"
                style={{ minHeight: 150 }}
                value={jsonLd}
                onChange={(e) => setJsonLd(e.target.value)}
              />
            </div>
          </div>
        ) : (
          <div className="geo-card geo-empty">请从左侧选择一篇草稿或点击上方「AI 生成夺位文章」。</div>
        )}
      </div>
    </div>
  );
}
