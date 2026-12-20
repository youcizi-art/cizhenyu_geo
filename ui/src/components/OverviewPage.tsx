import { geoApi } from '../api/geoApi';
import type { CitationOpportunity, TabKey, WorkspaceSnapshot } from '../types/geo';

interface OverviewPageProps {
  workspace: WorkspaceSnapshot;
  keywordPool?: { found: boolean; preview: string; lineCount: number } | null;
  busyAction: string;
  onNavigate: (tab: TabKey) => void;
  onRefresh: () => void;
  onRefreshSeo: () => void;
  onSyncCmsPages: () => void;
  onEnsureKeywordPool: (force: boolean) => void;
  onBuildDiagnosis: () => void;
  onWriteOpportunity: (opp: CitationOpportunity) => void;
  onRefreshCmsPage: (logical: string, entityId: string, query: string) => void;
}

export function OverviewPage({
  workspace,
  keywordPool,
  busyAction,
  onNavigate,
  onRefresh,
  onRefreshSeo,
  onSyncCmsPages,
  onEnsureKeywordPool,
  onBuildDiagnosis,
  onWriteOpportunity,
  onRefreshCmsPage,
}: OverviewPageProps) {
  const { profile, insights, monitorTrend, seoGeoMatrix, prompts, ownedPages, drafts, workOrders, latestAudit, reports } = workspace;
  const m = insights.metrics;
  const publishedCount = drafts.filter((d) => d.status === 'published').length;
  const liveOrders = workOrders.filter((w) => w.status === 'live' || w.status === 'verified_cited').length;
  const q = seoGeoMatrix.quadrants;

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">运营总览</h1>
          <p className="gf-page-desc">
            「{profile.brandName || profile.projectName || workspace.projectId}」· 独立项目库隔离 · SEO × GEO 一体化增长看板
          </p>
        </div>
        <div className="gf-row">
          <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onSyncCmsPages}>
            同步 CMS 页面 ({ownedPages.length})
          </button>
          <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onRefreshSeo}>
            刷新 GSC/SEO
          </button>
          <button type="button" className="gf-btn sm primary" disabled={Boolean(busyAction)} onClick={onBuildDiagnosis}>
            生成诊断报告
          </button>
          <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onRefresh}>
            ↻ 刷新
          </button>
        </div>
      </div>

      {/* 8 大核心指标 KPI 行 */}
      <div className="gf-kpi-row">
        <div className="gf-kpi-card" onClick={() => onNavigate('monitor')}>
          <div className="gf-kpi-top"><span>品牌提及率</span></div>
          <div className="gf-kpi-num">{m.mentionRate.rate != null ? `${m.mentionRate.rate}%` : '—'}</div>
          <div className="gf-kpi-foot">
            {m.validSamples > 0 ? `95% CI ${m.mentionRate.low}%–${m.mentionRate.high}% · 有效 ${m.validSamples}` : '尚未有效采样'}
          </div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('monitor')}>
          <div className="gf-kpi-top"><span>主动推荐率</span></div>
          <div className="gf-kpi-num">{m.recommendedRate.rate != null ? `${m.recommendedRate.rate}%` : '—'}</div>
          <div className="gf-kpi-foot">
            {monitorTrend.wow?.hasPrevious ? `较上轮 ${monitorTrend.wow.recommendedRateDelta >= 0 ? '+' : ''}${monitorTrend.wow.recommendedRateDelta} pt` : '不含失败样本'}
          </div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('monitor')}>
          <div className="gf-kpi-top"><span>官网答案引用率</span></div>
          <div className="gf-kpi-num">{m.citationRate.rate != null ? `${m.citationRate.rate}%` : '—'}</div>
          <div className="gf-kpi-foot">被引官网页 {m.citedOwnPageCount} 个</div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('prompts')}>
          <div className="gf-kpi-top"><span>Prompt 覆盖率</span></div>
          <div className="gf-kpi-num">{m.promptCoverage != null ? `${m.promptCoverage}%` : '—'}</div>
          <div className="gf-kpi-foot">题库共 {prompts.length} 条</div>
        </div>
        <div className="gf-kpi-card highlight" onClick={() => onNavigate('content')}>
          <div className="gf-kpi-top"><span>内容发布 / 改造</span></div>
          <div className="gf-kpi-num">{publishedCount}</div>
          <div className="gf-kpi-foot">草稿 {drafts.length} · 空白机会 {insights.opportunities.length}</div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('diagnosis')}>
          <div className="gf-kpi-top"><span>站内技术体检</span></div>
          <div className="gf-kpi-num">
            {(() => {
              const latestSite = (reports || []).find((r) => r.reportType === 'site_diagnosis');
              const score = latestSite && typeof (latestSite.payload as { totalScore?: number })?.totalScore === 'number'
                ? (latestSite.payload as { totalScore: number }).totalScore
                : latestAudit?.totalScore;
              return score != null ? score : '—';
            })()}
          </div>
          <div className="gf-kpi-foot">基础诊断 · 渠道工单上线 {liveOrders}/{workOrders.length}</div>
        </div>
      </div>

      {m.errorSamples > 0 && (
        <div className="gf-alert-banner" style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, color: '#92400e' }}>
            最近一轮监测存在 <strong>{m.errorSamples}</strong> 条通道失败样本（已单独隔离，未计入有效分母）。请前往「AI 监测」查看具体错误原因。
          </div>
          <button type="button" className="gf-btn sm amber" onClick={() => onNavigate('monitor')}>查看明细</button>
        </div>
      )}

      {/* SEO × GEO 同词四象限归因 */}
      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-between" style={{ marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 15 }}>SEO × GEO 联合四象限归因</strong>
            <div className="gf-help">将 GSC 自然排名、CMS 现网页面与 AI 监测引用交叉对齐，直接定位最快见效动作</div>
          </div>
          <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={() => onEnsureKeywordPool(false)}>
            {keywordPool?.found ? `词池已就绪 (${keywordPool.lineCount} 行)` : '获取 m3 关键词池'}
          </button>
        </div>
        <div className="gf-grid-2" style={{ gap: 12 }}>
          <div style={{ border: '1px solid #fed7aa', background: '#fffbeb', borderRadius: 10, padding: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#9a3412', marginBottom: 6 }}>
              1. 有 Google 排名但无 AI 引用（{q.highRankNoAiCite.length} 页 · 最快见效）
            </div>
            {q.highRankNoAiCite.length === 0 ? (
              <div className="gf-help">同步 CMS 页面并刷新 GSC 后，将自动筛选自然排前 15 且未被 AI 引用的高潜页。</div>
            ) : (
              q.highRankNoAiCite.slice(0, 4).map((p) => (
                <div key={p.url} className="gf-between" style={{ fontSize: 12, marginBottom: 6, gap: 8 }}>
                  <span style={{ flex: 1 }}>{p.title || p.url}（均排 {p.gscPosition}）</span>
                  {p.cmsEntityId ? (
                    <button
                      type="button"
                      className="gf-btn sm primary"
                      onClick={() => onRefreshCmsPage(p.collection || 'article', p.cmsEntityId, p.title || p.url)}
                    >
                      旧页 GEO 改造
                    </button>
                  ) : null}
                </div>
              ))
            )}
          </div>

          <div style={{ border: '1px solid #fecaca', background: '#fef2f2', borderRadius: 10, padding: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#991b1b', marginBottom: 6 }}>
              2. SEO & GEO 双盲区（{q.doubleBlindSpots.length} 题 · 需新建落地页）
            </div>
            {q.doubleBlindSpots.length === 0 ? (
              <div className="gf-help">完成监测后将列出既无映射页面又未被 AI 提及的高意图问题。</div>
            ) : (
              q.doubleBlindSpots.slice(0, 4).map((item) => (
                <div key={item.promptId} className="gf-between" style={{ fontSize: 12, marginBottom: 6, gap: 8 }}>
                  <span style={{ flex: 1 }}>{item.promptText.slice(0, 65)}</span>
                  <button
                    type="button"
                    className="gf-btn sm"
                    onClick={() =>
                      onWriteOpportunity({
                        promptId: item.promptId,
                        promptText: item.promptText,
                        country: 'US',
                        persona: 'procurement',
                        stage: 'comparison',
                        intentType: 'sourcing',
                        mappedPageUrl: '',
                        ownMentioned: false,
                        ownCited: false,
                        competitorHits: item.competitors,
                        sampleCitations: [],
                        urgency: 'high',
                        recommendedAction: 'create_new_page',
                        recommendedContentType: 'comparison_guide',
                      })
                    }
                  >
                    新建落地页
                  </button>
                </div>
              ))
            )}
          </div>

          <div style={{ border: '1px solid #bfdbfe', background: '#eff6ff', borderRadius: 10, padding: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#1e40af', marginBottom: 6 }}>
              3. AI 提及品牌但未引用官网（{q.aiMentionNoOwnCite.length} 题 · 补事实页）
            </div>
            <div className="gf-help">
              {q.aiMentionNoOwnCite.length ? q.aiMentionNoOwnCite.slice(0, 3).map((x) => x.promptText).join('；') : '暂无此类样本。'}
            </div>
          </div>

          <div style={{ border: '1px solid #bbf7d0', background: '#f0fdf4', borderRadius: 10, padding: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#166534', marginBottom: 6 }}>
              4. 已被 AI 引用保护页（{q.citedAndPerforming.length} 页 · 持续保鲜）
            </div>
            <div className="gf-help">
              {q.citedAndPerforming.length ? q.citedAndPerforming.slice(0, 3).map((x) => `${x.title || x.url} (被引 ${x.aiCitedCount} 次)`).join('；') : '暂无已被引用页面记录。'}
            </div>
          </div>
        </div>
      </div>

      {/* 最近交付报告 */}
      {reports.length > 0 && (
        <div className="gf-card">
          <strong style={{ fontSize: 14 }}>最近已生成的客户交付报告</strong>
          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            {reports.slice(0, 5).map((r) => (
              <div key={r.id} className="gf-between" style={{ fontSize: 13 }}>
                <div>
                  <strong>{r.title}</strong>
                  <span className="gf-help" style={{ marginLeft: 8 }}>{new Date(r.createdAt).toLocaleString()}</span>
                </div>
                <div className="gf-row">
                  <button
                    type="button"
                    className="gf-btn sm"
                    onClick={() =>
                      void geoApi.downloadReport(workspace.projectId, r.id, 'html', r.title).then((res) => {
                        if (res.saved && res.filePath) void geoApi.revealReportFile(res.filePath);
                      })
                    }
                  >
                    导出 HTML
                  </button>
                  <button
                    type="button"
                    className="gf-btn sm"
                    onClick={() =>
                      void geoApi.downloadReport(workspace.projectId, r.id, 'md', r.title).then((res) => {
                        if (res.saved && res.filePath) void geoApi.revealReportFile(res.filePath);
                      })
                    }
                  >
                    导出 MD
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
