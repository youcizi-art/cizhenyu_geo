import { useState } from 'react';
import { geoApi } from '../api/geoApi';
import type { DiagnosisPillarCard, OffsiteDiagnosisPayload, TabKey } from '../types/geo';

interface OffsiteDiagnosisSectionProps {
  projectId: string;
  siteKey?: string;
  pillars?: DiagnosisPillarCard[];
  offsite?: OffsiteDiagnosisPayload | null;
  recommendedAssets?: { llmsTxt: string; jsonLd: string };
  onNavigate: (tab: TabKey) => void;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

function pillarScoreColor(score: number | null, status: string): string {
  if (status === 'planned' || score === null) return '#64748b';
  if (score >= 80) return '#059669';
  if (score >= 60) return '#2563eb';
  return '#d97706';
}

function statusPill(status: string): { cls: string; text: string } {
  if (status === 'ok') return { cls: 'gf-pill ok', text: '实测' };
  if (status === 'partial') return { cls: 'gf-pill info', text: '免费档' };
  if (status === 'planned') return { cls: 'gf-pill neutral', text: '下一阶段' };
  return { cls: 'gf-pill neutral', text: '未探测' };
}

/**
 * 基础诊断四象限评分 + 有限站外技术探测 + 建议资产（llms / JSON-LD）
 */
export function OffsiteDiagnosisSection({
  projectId,
  siteKey,
  pillars,
  offsite,
  recommendedAssets,
  onNavigate,
  onNotify,
}: OffsiteDiagnosisSectionProps) {
  const [submittingBing, setSubmittingBing] = useState(false);
  const [importingAuth, setImportingAuth] = useState(false);
  const [showAssets, setShowAssets] = useState(false);
  const [writingLlms, setWritingLlms] = useState(false);

  const handleBingSubmit = async () => {
    const bi = offsite?.geoOffsiteTech?.bingIndex;
    if (!bi?.siteUrl || !bi.unindexedUrls.length || submittingBing) return;
    setSubmittingBing(true);
    try {
      const res = await geoApi.submitBingIndexNow(bi.siteUrl, bi.unindexedUrls);
      onNotify?.('ok', `已向 Bing IndexNow 推送 ${res.submittedCount} 个核心未收录页面`);
    } catch (err) {
      onNotify?.('err', String((err as Error)?.message || err));
    } finally {
      setSubmittingBing(false);
    }
  };

  const handleImportAuthority = async () => {
    const missing = offsite?.geoOffsiteTech?.citationGap?.missingDomains || [];
    if (!missing.length || importingAuth) return;
    setImportingAuth(true);
    try {
      const res = await geoApi.importAuthorityDomains(projectId, missing);
      onNotify?.('ok', `已导入 ${res.added} 个缺失的 AI 高频引用信源至渠道发布工单`);
    } catch (err) {
      onNotify?.('err', String((err as Error)?.message || err));
    } finally {
      setImportingAuth(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.('ok', `已复制 ${label} 到剪贴板`);
    } catch {
      onNotify?.('err', '复制失败，请手动选中复制');
    }
  };

  const handleWriteLlms = async () => {
    if (!siteKey || !recommendedAssets?.llmsTxt || writingLlms) return;
    setWritingLlms(true);
    try {
      const res = await geoApi.writeLocalLlms(siteKey, recommendedAssets.llmsTxt);
      onNotify?.('ok', `已写入 ${res.filePath}`);
    } catch (err) {
      onNotify?.('err', String((err as Error)?.message || err));
    } finally {
      setWritingLlms(false);
    }
  };

  const seo = offsite?.seoOffsite;
  const geo = offsite?.geoOffsiteTech;

  return (
    <>
      {pillars && pillars.length > 0 ? (
        <section className="dx-kpi-grid" aria-label="基础诊断方向评分">
          {pillars.map((p) => {
            const st = statusPill(p.status);
            return (
              <div key={p.key} className="dx-kpi-item">
                <div className="gf-between" style={{ marginBottom: 4 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>{p.label}</span>
                  <span className={st.cls}>{st.text}</span>
                </div>
                <div className="dx-kpi-val" style={{ color: pillarScoreColor(p.score, p.status) }}>
                  {p.score !== null ? p.score : '—'}
                  {p.score !== null ? <span style={{ fontSize: 13, fontWeight: 500, color: '#94a3b8' }}> / 100</span> : null}
                </div>
                <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.45 }}>{p.summary}</div>
              </div>
            );
          })}
        </section>
      ) : null}

      {offsite ? (
        <div className="dx-two-col">
          {/* SEO 站外：完整外链/权重/排名下一期；此处仅展示有限公开探测（若有） */}
          <section className="dx-card">
            <div className="dx-section-head">
              <div>
                <h3 className="dx-section-title">SEO 站外权威（下一期）</h3>
                <p className="dx-section-sub">
                  完整外链、权重与关键词排名将作为下一期能力。
                  {seo?.summary ? ` 当前有限探测：${seo.summary}` : ' 本期基础诊断以站内技术为主。'}
                </p>
              </div>
              <span className="gf-pill neutral">下一期</span>
            </div>

            {seo?.backlinks ? (
              <div className="dx-three-col" style={{ marginBottom: 12 }}>
                <div className="dx-sg-box">
                  <div style={{ fontSize: 12, color: '#64748b' }}>引用主域</div>
                  <strong style={{ fontSize: 20, color: '#0f172a' }}>{seo.backlinks.referringMainDomains}</strong>
                </div>
                <div className="dx-sg-box">
                  <div style={{ fontSize: 12, color: '#64748b' }}>反链总数 / DR</div>
                  <strong style={{ fontSize: 20, color: '#0f172a' }}>{seo.backlinks.backlinks}</strong>
                  <span style={{ fontSize: 12, color: '#64748b', marginLeft: 4 }}>R:{seo.backlinks.rank}</span>
                </div>
                <div className="dx-sg-box">
                  <div style={{ fontSize: 12, color: '#64748b' }}>死链反链</div>
                  <strong style={{ fontSize: 20, color: seo.backlinks.brokenBacklinks > 0 ? '#dc2626' : '#059669' }}>
                    {seo.backlinks.brokenBacklinks}
                  </strong>
                </div>
              </div>
            ) : null}

            {seo?.rankOverview ? (
              <div style={{ fontSize: 12.5, color: '#475569', marginBottom: 10 }}>
                自然词总量：<strong>{seo.rankOverview.organicCount}</strong> · Top10：<strong>{seo.rankOverview.top10}</strong> ·
                新上词：<strong style={{ color: '#059669' }}>+{seo.rankOverview.isNew}</strong> ·
                掉词：<strong style={{ color: '#dc2626' }}>-{seo.rankOverview.isLost}</strong>
              </div>
            ) : null}

            {seo?.competitorBench && seo.competitorBench.length > 0 ? (
              <table className="gf-table" style={{ marginBottom: 10 }}>
                <thead>
                  <tr><th>竞品域名</th><th>引用主域</th><th>反链数</th><th>Rank</th></tr>
                </thead>
                <tbody>
                  {seo.competitorBench.map((c) => (
                    <tr key={c.domain}>
                      <td>{c.domain}</td>
                      <td><strong>{c.referringMainDomains}</strong></td>
                      <td>{c.backlinks}</td>
                      <td>{c.rank}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}

            {seo?.webMentions ? (
              <div style={{ fontSize: 12.5, color: '#475569', marginBottom: 10 }}>
                公开外部提及（{seo.webMentions.engine}）：命中 <strong>{seo.webMentions.hitCount}</strong> 条，
                跨 <strong>{seo.webMentions.uniqueDomainsCount}</strong> 个独立域名
                {seo.webMentions.domains.length ? `（${seo.webMentions.domains.slice(0, 4).join('、')}）` : ''}
              </div>
            ) : null}

            {seo?.issues?.map((iss, i) => (
              <div key={i} style={{ fontSize: 12.5, color: iss.level === 'fail' ? '#b91c1c' : '#92400e', marginBottom: 6 }}>
                <strong>[{iss.level === 'fail' ? '紧急' : '关注'}]</strong> {iss.title} — {iss.action}
              </div>
            ))}
          </section>

          {/* 站外技术辅助：Bing 索引 / sameAs 等，非跨 AI 问答评估 */}
          <section className="dx-card">
            <div className="dx-section-head">
              <div>
                <h3 className="dx-section-title">站外技术辅助信号</h3>
                <p className="dx-section-sub">
                  {geo?.summary || '暂无 Bing 索引 / sameAs 等辅助信号'}
                  （跨 AI 真实问答表现见 AEO 诊断下一期）
                </p>
              </div>
              <span className={statusPill(geo?.status || 'unknown').cls}>{statusPill(geo?.status || 'unknown').text}</span>
            </div>

            {geo?.bingIndex ? (
              <div className="dx-sg-box" style={{ marginBottom: 10 }}>
                <div className="gf-between" style={{ marginBottom: 6 }}>
                  <strong style={{ fontSize: 13 }}>Bing 索引池（ChatGPT / Copilot 底座）</strong>
                  {geo.bingIndex.unindexedUrls.length > 0 ? (
                    <button type="button" className="gf-btn sm primary" disabled={submittingBing} onClick={() => void handleBingSubmit()}>
                      {submittingBing ? '推送中…' : `IndexNow 推送 ${geo.bingIndex.unindexedUrls.length} 页`}
                    </button>
                  ) : (
                    <span className="gf-pill ok">抽检页已全部收录</span>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: '#475569' }}>
                  总收录 {geo.bingIndex.indexedPages} 页 · 抓取报错 {geo.bingIndex.crawlErrors} · Sitemap {geo.bingIndex.sitemapCount} 个
                </div>
              </div>
            ) : null}

            {geo?.sameAsAudit && geo.sameAsAudit.length > 0 ? (
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: '#334155', marginBottom: 6 }}>sameAs 外部实体双向闭环</div>
                <div className="gf-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {geo.sameAsAudit.map((s) => (
                    <span key={s.url} className={`gf-pill ${s.reachable && s.reciprocal ? 'ok' : s.reachable ? 'warn' : 'danger'}`}>
                      {s.domain}: {s.reachable ? (s.reciprocal ? '可达+回链' : '可达') : `失效(${s.status || '超时'})`}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {geo?.thirdPartyCarriers && geo.thirdPartyCarriers.length > 0 ? (
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: '#334155', marginBottom: 6 }}>第三方 AI 偏爱载体足迹</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {geo.thirdPartyCarriers.map((c) => (
                    <div key={c.key} className="gf-between" style={{ fontSize: 12.5, color: '#475569' }}>
                      <span>{c.label}</span>
                      <span className={`gf-pill ${!c.ok ? 'neutral' : c.count > 0 ? 'ok' : 'warn'}`}>
                        {!c.ok ? '未测' : c.count > 0 ? `命中 ${c.count}` : '空白'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {geo?.citationGap ? (
              <div className="dx-sg-box" style={{ marginBottom: 10 }}>
                <div className="gf-between">
                  <span style={{ fontSize: 12.5 }}>
                    行业高频引用域覆盖：<strong>{geo.citationGap.coveredCount}/{geo.citationGap.totalTopDomains}</strong>（{geo.citationGap.coveragePct}%）
                  </span>
                  {geo.citationGap.missingDomains.length > 0 ? (
                    <button type="button" className="gf-btn sm" disabled={importingAuth} onClick={() => void handleImportAuthority()}>
                      {importingAuth ? '导入中…' : '导入渠道发布工单'}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {geo?.issues?.slice(0, 3).map((iss, i) => (
              <div key={i} style={{ fontSize: 12.5, color: iss.level === 'fail' ? '#b91c1c' : '#92400e', marginBottom: 4 }}>
                <strong>[{iss.level === 'fail' ? '紧急' : '关注'}]</strong> {iss.title}
              </div>
            ))}
            <div style={{ marginTop: 8 }}>
              <button type="button" className="gf-btn sm" onClick={() => onNavigate('media')}>
                前往「自媒体」跟进站外拓展 →
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {recommendedAssets ? (
        <section className="dx-card">
          <div className="gf-between">
            <div>
              <h3 className="dx-section-title" style={{ marginBottom: 4 }}>一键修复资产：个性化 llms.txt 与 Organization JSON-LD</h3>
              <p className="dx-section-sub">根据项目品牌档案自动生成，可直接复制部署至站点根目录或写入本地站点工程</p>
            </div>
            <div className="gf-row" style={{ gap: 8 }}>
              <button type="button" className="gf-btn sm" onClick={() => setShowAssets((v) => !v)}>
                {showAssets ? '收起代码' : '展开修复代码'}
              </button>
              <button type="button" className="gf-btn sm" onClick={() => void handleCopy(recommendedAssets.jsonLd, 'JSON-LD')}>
                复制 JSON-LD
              </button>
              {siteKey ? (
                <button type="button" className="gf-btn sm primary" disabled={writingLlms} onClick={() => void handleWriteLlms()}>
                  {writingLlms ? '写入中…' : `写入 ${siteKey}/llms.txt`}
                </button>
              ) : null}
            </div>
          </div>
          {showAssets ? (
            <div className="gf-grid-2" style={{ gap: 12, marginTop: 12 }}>
              <textarea className="gf-code" readOnly value={recommendedAssets.llmsTxt} />
              <textarea className="gf-code" readOnly value={recommendedAssets.jsonLd} />
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
