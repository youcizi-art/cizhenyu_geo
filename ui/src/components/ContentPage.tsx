import { useEffect, useState } from 'react';
import type { ContentDraft, FaqPair, ProjectProfile } from '../types/geo';

interface ContentPageProps {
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
    syncKb?: boolean;
  }) => void;
}

const CHECK_LABELS: Record<string, string> = {
  bluf_summary: '开头核心结论清晰',
  markdown_table: '包含参数对比表格',
  faq_coverage: '文末问答完整（≥3 组）',
  json_ld: '结构化标签无语法错误',
  fact_compliance: '无夸大词与虚假认证',
  kb_evidence: '知识证据已注入',
};

/**
 * 内容管理页：针对客户常问问题生成专业英文文章、发布前自动质检并一键推送到官网
 */
export function ContentPage({
  profile,
  drafts,
  cmsCollections,
  presetQuery,
  busyAction,
  onGenerateDraft,
  onSaveDraft,
  onDeleteDraft,
  onPublishCms,
}: ContentPageProps) {
  const [targetQuery, setTargetQuery] = useState(presetQuery?.targetQuery || '');
  const [promptId, setPromptId] = useState(presetQuery?.promptId || '');
  const [contentType, setContentType] = useState(presetQuery?.contentType || 'comparison_guide');
  const [cmsCollection, setCmsCollection] = useState(cmsCollections[0] || 'article');
  const [deepMode, setDeepMode] = useState(false);
  const [syncKbAfterPublish, setSyncKbAfterPublish] = useState(false);

  const [selectedId, setSelectedId] = useState<string>(drafts[0]?.id || '');
  const activeDraft = drafts.find((d) => d.id === selectedId) || drafts[0] || null;

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [blufSummary, setBlufSummary] = useState('');
  const [bodyMarkdown, setBodyMarkdown] = useState('');
  const [faqList, setFaqList] = useState<FaqPair[]>([]);
  const [jsonLd, setJsonLd] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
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
      setCmsCollection(activeDraft.cmsCollection || cmsCollections[0] || 'article');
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
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">内容管理</h1>
          <p className="gf-page-desc">
            成文强制检索 CRM 知识证据并注入；质检含证据闸门，未通过不得推送 CMS。
          </p>
        </div>
      </div>

      {/* 极简新建文章卡片 */}
      <div className="gf-card" style={{ marginBottom: 18 }}>
        <div className="gf-between" style={{ marginBottom: 10 }}>
          <strong style={{ fontSize: 14 }}>写一篇新文章</strong>
          <label style={{ fontSize: 12, color: '#6b7280', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <input type="checkbox" checked={deepMode} onChange={(e) => setDeepMode(e.target.checked)} />
            启用深度调研撰写（后台生成，约 1–2 分钟）
          </label>
        </div>
        <div className="gf-row">
          <input
            className="gf-input"
            style={{ flex: 1, minWidth: 260 }}
            value={targetQuery}
            onChange={(e) => setTargetQuery(e.target.value)}
            placeholder="输入想回答的海外客户问题（或从「AI 推荐追踪」一键带入）"
          />
          <select
            className="gf-select"
            style={{ width: 170 }}
            value={contentType}
            onChange={(e) => setContentType(e.target.value)}
          >
            <option value="comparison_guide">选型对比指南</option>
            <option value="supplier_evaluation">供应商评估清单</option>
            <option value="spec_checklist">技术参数说明</option>
          </select>
          <select
            className="gf-select"
            style={{ width: 130 }}
            value={cmsCollection}
            onChange={(e) => setCmsCollection(e.target.value)}
            title="发布到官网的栏目"
          >
            {cmsCollections.map((col) => (
              <option key={col} value={col}>
                栏目：{col}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="gf-btn primary"
            disabled={!targetQuery.trim() || busyAction === 'generateDraft'}
            onClick={() =>
              onGenerateDraft({
                promptId,
                targetQuery: targetQuery.trim(),
                contentType,
                cmsCollection,
                preferBizModel: deepMode,
              })
            }
          >
            {busyAction === 'generateDraft' ? '正在撰写…' : '✨ AI 帮我写文章'}
          </button>
        </div>
      </div>

      {/* 左右分栏：左侧文章清单，右侧审校与发布 */}
      <div className="gf-studio-split">
        <div className="gf-card" style={{ padding: 14 }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}>
            文章列表（{drafts.length}）
          </div>
          {drafts.length === 0 ? (
            <div className="gf-empty" style={{ padding: '24px 8px' }}>
              还没有文章，在上方输入客户问题即可生成第一篇。
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {drafts.map((item) => {
                const active = activeDraft?.id === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: `1px solid ${active ? '#2563eb' : '#eaedf2'}`,
                      background: active ? '#eff6ff' : '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{item.title}</div>
                    <div className="gf-between">
                      <span className={`gf-pill ${item.gateScore >= 70 ? 'ok' : 'warn'}`}>
                        质检 {item.gateScore} 分
                      </span>
                      <span className={`gf-pill ${item.status === 'published' ? 'ok' : 'info'}`}>
                        {item.status === 'published' ? '已发官网' : item.status === 'approved' ? '草稿已推' : '待审校'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {activeDraft ? (
          <div className="gf-card">
            <div className="gf-between" style={{ marginBottom: 14 }}>
              <div>
                <strong style={{ fontSize: 15 }}>
                  发布前质检：{activeDraft.gateScore} / 100 分
                </strong>
                <span
                  className={`gf-pill ${activeDraft.gateReport?.passed ? 'ok' : 'warn'}`}
                  style={{ marginLeft: 8 }}
                >
                  {activeDraft.gateReport?.passed ? '可发布' : '闸门未过'}
                </span>
                <span className="gf-pill info" style={{ marginLeft: 8 }}>
                  CRM 证据 {Number(activeDraft.gateReport?.kbHitCount || 0)} 条
                </span>
                {activeDraft.recheckDueAt && (
                  <span className="gf-pill ok" style={{ marginLeft: 8 }}>
                    已约 {new Date(activeDraft.recheckDueAt).toLocaleDateString()} 自动复查
                  </span>
                )}
              </div>
              <div className="gf-row">
                <button type="button" className="gf-btn sm" onClick={handleSave} disabled={Boolean(busyAction)}>
                  保存修改
                </button>
                <button
                  type="button"
                  className="gf-btn sm"
                  disabled={!profile.siteKey || !activeDraft.gateReport?.passed}
                  title={
                    activeDraft.gateReport?.passed
                      ? '推送到 CMS 草稿'
                      : '需先通过含知识证据的质检闸门'
                  }
                  onClick={() => setConfirmMode('draft')}
                >
                  存到官网草稿箱
                </button>
                <button
                  type="button"
                  className="gf-btn sm green"
                  disabled={!profile.siteKey || !activeDraft.gateReport?.passed}
                  title={
                    activeDraft.gateReport?.passed
                      ? '正式发布到官网'
                      : '需先通过含知识证据的质检闸门'
                  }
                  onClick={() => setConfirmMode('publish')}
                >
                  正式发布到官网
                </button>
                <button type="button" className="gf-btn sm" onClick={() => onDeleteDraft(activeDraft.id)}>
                  删除
                </button>
              </div>
            </div>
            {activeDraft.gateReport?.kbEvidencePreview ? (
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  padding: 10,
                  marginBottom: 12,
                  fontSize: 12,
                  color: '#475569',
                  whiteSpace: 'pre-wrap',
                }}
              >
                <strong style={{ color: '#0f172a' }}>已注入证据预览</strong>
                <div style={{ marginTop: 6 }}>{activeDraft.gateReport.kbEvidencePreview.slice(0, 360)}</div>
              </div>
            ) : null}

            {confirmMode && (
              <div className="gf-alert-banner" style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 13, color: '#92400e' }}>
                  <strong>确认发布：</strong>即将把《{title}》以
                  <strong>{confirmMode === 'publish' ? '「正式上线」' : '「草稿箱」'}</strong>
                  方式推送到官网（栏目：{cmsCollection}）。
                </div>
                {confirmMode === 'publish' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 8 }}>
                    <input
                      type="checkbox"
                      checked={syncKbAfterPublish}
                      onChange={(e) => setSyncKbAfterPublish(e.target.checked)}
                    />
                    发布后将 CMS 内容同步到 CRM 知识库
                  </label>
                )}
                <div className="gf-row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="gf-btn sm primary"
                    disabled={busyAction === 'publishCms'}
                    onClick={() => {
                      onPublishCms({
                        draftId: activeDraft.id,
                        siteKey: profile.siteKey,
                        collection: cmsCollection,
                        mode: confirmMode,
                        syncKb: confirmMode === 'publish' ? syncKbAfterPublish : false,
                      });
                      setConfirmMode(null);
                    }}
                  >
                    确认推送
                  </button>
                  <button type="button" className="gf-btn sm" onClick={() => setConfirmMode(null)}>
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

            {/* 简洁横向质检徽标条 */}
            <div className="gf-row" style={{ marginBottom: 16 }}>
              {(activeDraft.gateReport?.checks || []).map((c) => (
                <span key={c.key} className={`gf-pill ${c.passed ? 'ok' : 'warn'}`} title={c.detail}>
                  {c.passed ? '✓' : '!'} {CHECK_LABELS[c.key] || c.label}
                </span>
              ))}
            </div>

            <div className="gf-field">
              <label>文章标题</label>
              <input className="gf-input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>

            <div className="gf-field">
              <label>文章开头核心结论</label>
              <textarea className="gf-textarea" value={blufSummary} onChange={(e) => setBlufSummary(e.target.value)} />
              <div className="gf-help">放在文章最前面直接回答客户问题，ChatGPT 和 Perplexity 最容易摘录这一段。</div>
            </div>

            <div className="gf-field">
              <label>正文内容</label>
              <textarea
                className="gf-textarea"
                style={{ minHeight: 220 }}
                value={bodyMarkdown}
                onChange={(e) => setBodyMarkdown(e.target.value)}
              />
            </div>

            <div className="gf-field">
              <div className="gf-between" style={{ marginBottom: 6 }}>
                <label style={{ marginBottom: 0 }}>文末客户常见问答（{faqList.length} 组）</label>
                <button
                  type="button"
                  className="gf-btn sm"
                  onClick={() => setFaqList([...faqList, { question: '', answer: '' }])}
                >
                  + 加一组问答
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {faqList.map((f, idx) => (
                  <div key={idx} style={{ background: '#fafbfd', padding: 10, borderRadius: 8, border: '1px solid #eaedf2' }}>
                    <input
                      className="gf-input"
                      style={{ marginBottom: 6 }}
                      value={f.question}
                      onChange={(e) => updateFaqItem(idx, 'question', e.target.value)}
                      placeholder="客户常问的问题"
                    />
                    <textarea
                      className="gf-textarea"
                      style={{ minHeight: 52 }}
                      value={f.answer}
                      onChange={(e) => updateFaqItem(idx, 'answer', e.target.value)}
                      placeholder="简洁准确的回答"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div style={{ borderTop: '1px solid #eaedf2', paddingTop: 12 }}>
              <button type="button" className="gf-btn sm" onClick={() => setShowAdvanced(!showAdvanced)}>
                {showAdvanced ? '收起高级设置' : '展开高级设置（网址路径与结构化代码）'}
              </button>
              {showAdvanced && (
                <div style={{ marginTop: 12 }}>
                  <div className="gf-field">
                    <label>网址路径（Slug，自动生成，通常无需修改）</label>
                    <input className="gf-input" value={slug} onChange={(e) => setSlug(e.target.value)} />
                  </div>
                  <div className="gf-field" style={{ marginBottom: 0 }}>
                    <label>页面内嵌结构化代码（JSON-LD）</label>
                    <textarea className="gf-code" value={jsonLd} onChange={(e) => setJsonLd(e.target.value)} />
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="gf-card gf-empty">从左侧选择一篇文章，或在上方输入客户问题生成新文章。</div>
        )}
      </div>
    </div>
  );
}
