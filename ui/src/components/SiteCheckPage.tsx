import { useEffect, useState } from 'react';
import type { ProjectProfile, TechAuditRecord } from '../types/geo';

interface SiteCheckPageProps {
  profile: ProjectProfile;
  audit: TechAuditRecord | null;
  busyAction: string;
  onRunAudit: (siteUrl: string) => void;
  onWriteLocalLlms: (siteKey: string, llmsTxt: string) => void;
}

export function SiteCheckPage({ profile, audit, busyAction, onRunAudit, onWriteLocalLlms }: SiteCheckPageProps) {
  const [siteUrl, setSiteUrl] = useState(profile.siteUrl || audit?.siteUrl || '');
  const [llmsTxt, setLlmsTxt] = useState(audit?.llmsTxt || '');
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    if (profile.siteUrl && !siteUrl) setSiteUrl(profile.siteUrl);
  }, [profile.siteUrl, siteUrl]);

  useEffect(() => {
    if (audit) setLlmsTxt(audit.llmsTxt);
  }, [audit]);

  const retrievalBots = (audit?.botMatrix || []).filter((b) => b.role === 'retrieval');
  const trainingBots = (audit?.botMatrix || []).filter((b) => b.role === 'training');

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">04 · 网站技术与多页 AI 可读性审计</h1>
          <p className="gf-page-desc">精准区分检索/引用爬虫与训练控制爬虫，检测 WAF 拦截、客户端 JS 遮蔽及多页 Schema 覆盖。</p>
        </div>
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row">
          <input className="gf-input" style={{ flex: 1, maxWidth: 480 }} value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="https://example.com" />
          <button type="button" className="gf-btn primary" disabled={!siteUrl.trim() || busyAction === 'techAudit'} onClick={() => onRunAudit(siteUrl.trim())}>
            {busyAction === 'techAudit' ? '正在多页体检…' : '立即开始多页 AI 体检'}
          </button>
        </div>
      </div>

      {audit ? (
        <>
          <div className="gf-card" style={{ marginBottom: 16 }}>
            <div className="gf-between" style={{ marginBottom: 12 }}>
              <strong>综合可读性得分：{audit.totalScore} / 100</strong>
              <span className="gf-help">{audit.siteUrl} · {new Date(audit.createdAt).toLocaleString()}</span>
            </div>
            <div className="gf-topic-grid" style={{ marginBottom: 0 }}>
              {audit.dimensions.map((d) => (
                <div key={d.key} style={{ border: '1px solid #eaedf2', borderRadius: 10, padding: 12, background: '#fafbfd' }}>
                  <div className="gf-between" style={{ marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>{d.label}</strong>
                    <span className={`gf-pill ${d.status === 'pass' ? 'ok' : d.status === 'warn' ? 'warn' : 'danger'}`}>
                      {d.score}/{d.maxScore}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#4b5563' }}>{d.finding}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="gf-grid-2" style={{ gap: 16, marginBottom: 16 }}>
            <div className="gf-card">
              <h3 style={{ marginTop: 0 }}>AI 检索/引用爬虫矩阵（影响实时引用）</h3>
              <div className="gf-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                {retrievalBots.map((b) => (
                  <span key={b.bot} className={`gf-pill ${b.allowed ? 'ok' : 'danger'}`}>
                    {b.bot}: {b.allowed ? '放行' : '被拦截(P0)'}
                  </span>
                ))}
              </div>
              <h4 style={{ margin: '14px 0 6px', fontSize: 13 }}>AI 训练控制爬虫（不影响实时搜索引用）</h4>
              <div className="gf-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                {trainingBots.map((b) => (
                  <span key={b.bot} className={`gf-pill ${b.allowed ? 'info' : 'warn'}`}>
                    {b.bot}: {b.allowed ? '放行' : '禁训练'}
                  </span>
                ))}
              </div>
            </div>

            <div className="gf-card">
              <h3 style={{ marginTop: 0 }}>多页抽检明细（{audit.pages?.length || 0} 页）</h3>
              <table className="gf-table">
                <thead>
                  <tr><th>页面</th><th>状态</th><th>词数</th><th>JS遮蔽</th><th>得分</th></tr>
                </thead>
                <tbody>
                  {(audit.pages || []).map((p) => (
                    <tr key={p.url}>
                      <td style={{ fontSize: 12 }}>{p.url.replace(/^https?:\/\/[^/]+/, '') || '/'}</td>
                      <td>{p.statusCode}</td>
                      <td>{p.plainWords}</td>
                      <td>{p.jsDependent ? <span className="gf-pill danger">风险</span> : <span className="gf-pill ok">直出</span>}</td>
                      <td><strong>{p.score}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="gf-card">
            <div className="gf-between">
              <div>
                <strong>按需发现资产：llms.txt 与 Organization JSON-LD</strong>
                <div className="gf-help">llms.txt 为可选辅助目录，非收录硬前提；确认后可写入本地站点工程。</div>
              </div>
              <div className="gf-row">
                <button type="button" className="gf-btn sm" onClick={() => setShowCode(!showCode)}>{showCode ? '收起代码' : '查看/编辑'}</button>
                <button type="button" className="gf-btn sm primary" disabled={!profile.siteKey || Boolean(busyAction)} onClick={() => onWriteLocalLlms(profile.siteKey, llmsTxt)}>
                  确认写入 {profile.siteKey || '(未绑站点)'}
                </button>
              </div>
            </div>
            {showCode && (
              <div className="gf-grid-2" style={{ gap: 12, marginTop: 12 }}>
                <textarea className="gf-code" value={llmsTxt} onChange={(e) => setLlmsTxt(e.target.value)} />
                <textarea className="gf-code" readOnly value={audit.jsonLd} />
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="gf-card gf-empty">点击上方「立即开始多页 AI 体检」扫描官网与已同步页面。</div>
      )}
    </div>
  );
}
