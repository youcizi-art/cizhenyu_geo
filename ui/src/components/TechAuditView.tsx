import { useEffect, useState } from 'react';
import type { ProjectProfile, TechAuditRecord } from '../types/geo';

interface TechAuditViewProps {
  profile: ProjectProfile;
  audit: TechAuditRecord | null;
  busyAction: string;
  onRunAudit: (siteUrl: string) => void;
  onWriteLocalLlms: (siteKey: string, llmsTxt: string) => void;
}

/**
 * 独立站 6 维 AEO / GEO 技术就绪度扫描与 llms.txt / JSON-LD 资产生成器
 */
export function TechAuditView({
  profile,
  audit,
  busyAction,
  onRunAudit,
  onWriteLocalLlms,
}: TechAuditViewProps) {
  const [targetUrl, setTargetUrl] = useState(profile.siteUrl || audit?.siteUrl || '');
  const [llmsDraft, setLlmsDraft] = useState(audit?.llmsTxt || '');
  const [jsonLdDraft, setJsonLdDraft] = useState(audit?.jsonLd || '');
  const [copiedKey, setCopiedKey] = useState('');
  const [confirmWrite, setConfirmWrite] = useState(false);

  useEffect(() => {
    if (profile.siteUrl && !targetUrl) setTargetUrl(profile.siteUrl);
  }, [profile.siteUrl, targetUrl]);

  useEffect(() => {
    if (audit) {
      setLlmsDraft(audit.llmsTxt);
      setJsonLdDraft(audit.jsonLd);
    }
  }, [audit]);

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(''), 2000);
  };

  return (
    <div>
      <div className="geo-card" style={{ marginBottom: 18 }}>
        <div className="geo-card-header" style={{ marginBottom: 10 }}>
          <div>
            <h3 className="geo-card-title">0 Token 独立站 AI 爬虫准入与结构化就绪度审计</h3>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              秒级检测 GPTBot / PerplexityBot / ClaudeBot 放行策略、/llms.txt 完备度、首页 JSON-LD、BLUF 结论块密度与量化事实表。
            </div>
          </div>
        </div>
        <div className="geo-actions-row">
          <input
            className="geo-input"
            style={{ maxWidth: 460 }}
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="输入外贸独立站网址，例如 https://www.example.com"
          />
          <button
            type="button"
            className="geo-btn primary"
            disabled={!targetUrl.trim() || busyAction === 'techAudit'}
            onClick={() => onRunAudit(targetUrl.trim())}
          >
            {busyAction === 'techAudit' ? '正在扫描站点…' : '立即执行 6 维技术审计'}
          </button>
        </div>
      </div>

      {audit ? (
        <>
          <div className="geo-card" style={{ marginBottom: 18 }}>
            <div className="geo-card-header">
              <h3 className="geo-card-title">
                诊断总分：{audit.totalScore} / 100 分（扫描目标：{audit.siteUrl}）
              </h3>
              <span className={`geo-pill ${audit.totalScore >= 75 ? 'ok' : audit.totalScore >= 45 ? 'warn' : 'danger'}`}>
                {audit.totalScore >= 75 ? 'AI 友好型站点' : audit.totalScore >= 45 ? '存在结构短板' : '急需技术加固'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 14 }}>
              {audit.dimensions.map((dim) => (
                <div
                  key={dim.key}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: 8,
                    padding: 12,
                    background: '#f8fafc',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <strong>{dim.label}</strong>
                    <span
                      className={`geo-pill ${
                        dim.status === 'pass' ? 'ok' : dim.status === 'warn' ? 'warn' : 'danger'
                      }`}
                    >
                      {dim.score} / {dim.maxScore}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#475569' }}>{dim.finding}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="geo-grid-2">
            <div className="geo-card">
              <div className="geo-card-header">
                <h3 className="geo-card-title">标准 /llms.txt 资产（基于企业事实自动生成）</h3>
                <div className="geo-actions-row">
                  <button
                    type="button"
                    className="geo-btn sm"
                    onClick={() => copyText('llms', llmsDraft)}
                  >
                    {copiedKey === 'llms' ? '✓ 已复制' : '复制内容'}
                  </button>
                  {!confirmWrite ? (
                    <button
                      type="button"
                      className="geo-btn sm emerald"
                      disabled={!profile.siteKey}
                      title={profile.siteKey ? `写入本地站点 ${profile.siteKey}/public/llms.txt` : '请先在企业事实卡填写 siteKey'}
                      onClick={() => setConfirmWrite(true)}
                    >
                      写入本地站点 public/llms.txt
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="geo-btn sm primary"
                        disabled={busyAction === 'writeLlms'}
                        onClick={() => {
                          onWriteLocalLlms(profile.siteKey, llmsDraft);
                          setConfirmWrite(false);
                        }}
                      >
                        确认覆盖写入 ({profile.siteKey})
                      </button>
                      <button type="button" className="geo-btn sm" onClick={() => setConfirmWrite(false)}>
                        取消
                      </button>
                    </>
                  )}
                </div>
              </div>
              <textarea
                className="geo-code"
                value={llmsDraft}
                onChange={(e) => setLlmsDraft(e.target.value)}
              />
            </div>

            <div className="geo-card">
              <div className="geo-card-header">
                <h3 className="geo-card-title">首页 Organization + WebSite 复合 JSON-LD</h3>
                <button
                  type="button"
                  className="geo-btn sm"
                  onClick={() => copyText('jsonld', jsonLdDraft)}
                >
                  {copiedKey === 'jsonld' ? '✓ 已复制' : '复制 JSON-LD'}
                </button>
              </div>
              <textarea
                className="geo-code"
                value={jsonLdDraft}
                onChange={(e) => setJsonLdDraft(e.target.value)}
              />
            </div>
          </div>
        </>
      ) : (
        <div className="geo-card geo-empty">
          输入外贸官网地址并点击「立即执行 6 维技术审计」，即可秒级获取诊断报告与定制版 <code>llms.txt</code>。
        </div>
      )}
    </div>
  );
}
