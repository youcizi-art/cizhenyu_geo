import { useState } from 'react';
import { BrandSettingsPage } from './components/BrandSettingsPage';
import { ContentPage } from './components/ContentPage';
import { KnowledgePage } from './components/KnowledgePage';
import { OverviewPage } from './components/OverviewPage';
import { QuestionsPage } from './components/QuestionsPage';
import { SidebarNav } from './components/SidebarNav';
import { SiteCheckPage } from './components/SiteCheckPage';
import { TrackingPage } from './components/TrackingPage';
import { useGeoWorkspace } from './hooks/useGeoWorkspace';
import type { CitationOpportunity, TabKey } from './types/geo';

/**
 * SEO·GEO 站上增长工作台主框架。
 * 鉴权 / 项目切换由 Deploy 工作台壳窗顶栏负责，本页只展示桥状态摘要。
 */
export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [presetQuery, setPresetQuery] = useState<{
    promptId?: string;
    targetQuery: string;
    contentType?: string;
  } | null>(null);

  const ws = useGeoWorkspace();

  const handleWriteForOpportunity = (opp: CitationOpportunity) => {
    setPresetQuery({
      promptId: opp.promptId,
      targetQuery: opp.promptText,
      contentType: opp.recommendedContentType,
    });
    setActiveTab('content');
  };

  if (ws.loading && !ws.data) {
    return <div className="gf-empty" style={{ paddingTop: 140 }}>正在加载 SEO·GEO 工作台…</div>;
  }

  if (!ws.data) {
    return <div className="gf-empty" style={{ paddingTop: 140 }}>无法连接本地工作台服务，请确认工具已启动。</div>;
  }

  const { workspace, projects, bridge, probeEndpoints, cmsCollections, context, keywordPool } =
    ws.data;
  const runningJobs = workspace?.jobs.filter((j) => j.status === 'running') || [];
  const cmsOk = Boolean(context?.cms?.loggedIn);
  const crmOk = Boolean(context?.crm?.loggedIn);
  const cfOk = Boolean(context?.cf?.authorized);

  return (
    <div className="gf-layout">
      {ws.notice && <div className={`gf-toast ${ws.notice.type}`}>{ws.notice.text}</div>}

      <SidebarNav
        activeTab={activeTab}
        projects={projects}
        selectedProjectId={ws.selectedProjectId}
        bridgeConnected={bridge.connected}
        onSelectTab={setActiveTab}
        onSwitchProject={ws.switchProject}
      />

      <div className="gf-main-wrap">
        <header className="gf-topbar">
          <div className="gf-row">
            <span className={`gf-pill ${bridge.connected ? 'ok' : 'danger'}`}>
              {bridge.connected ? '已连接磁帧鱼客户端' : '未连接磁帧鱼客户端'}
            </span>
            <span className={`gf-pill ${cmsOk ? 'ok' : 'neutral'}`}>
              {cmsOk ? 'CMS 已登录' : 'CMS 未登录'}
            </span>
            <span className={`gf-pill ${crmOk ? 'ok' : 'neutral'}`}>
              {crmOk ? 'CRM 已登录' : 'CRM 未登录'}
            </span>
            <span className={`gf-pill ${cfOk ? 'ok' : 'neutral'}`}>
              {cfOk ? 'CF 已授权' : 'CF 未授权'}
            </span>
            <span className="gf-pill info">
              AI 检测通道：{probeEndpoints.length > 0 ? '已就绪' : '搜索模式'}
            </span>
          </div>

          <div className="gf-row">
            {runningJobs.map((job) => (
              <span key={job.id} className="gf-pill warn">
                进行中：{job.message}
                <button
                  type="button"
                  className="gf-btn sm"
                  style={{ marginLeft: 6, padding: '1px 6px' }}
                  onClick={() => void ws.cancelJob(job.id, job.bizRunId)}
                >
                  取消
                </button>
              </span>
            ))}
          </div>
        </header>

        <main className="gf-content">
          {!workspace ? (
            <div
              className="gf-card"
              style={{ maxWidth: 560, margin: '48px auto', textAlign: 'center', padding: 36 }}
            >
              <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>
                {bridge.connected ? '当前还没有运营项目' : '请先打开磁帧鱼客户端'}
              </h2>
              <p style={{ color: '#6b7280', fontSize: 13, marginBottom: 20 }}>
                {bridge.connected
                  ? '请先在磁帧鱼客户端顶部工具条选择运营项目，或到「站点与项目」中创建。'
                  : bridge.error ||
                    'SEO·GEO 工作台通过 Deploy 能力桥读取真实项目与 CMS/CRM/CF 状态，请确保磁帧鱼客户端正在运行。'}
              </p>
              <button type="button" className="gf-btn primary" onClick={() => void ws.reload()}>
                重新连接并读取项目
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewPage
                  workspace={workspace}
                  keywordPool={keywordPool}
                  busyAction={ws.busyAction}
                  onNavigate={setActiveTab}
                  onRefresh={() => void ws.reload(ws.selectedProjectId)}
                  onRunVisibility={() => void ws.runVisibility()}
                  onFanoutQuick={() => void ws.fanoutPrompts(workspace.profile.targetCountries, false)}
                  onWriteForOpportunity={handleWriteForOpportunity}
                  onRefreshSeo={() => void ws.refreshSeo()}
                  onImportGscPrompts={() => void ws.importGscPrompts()}
                  onEnsureKeywordPool={(force) => void ws.ensureKeywordPool(Boolean(force))}
                />
              )}

              {activeTab === 'questions' && (
                <QuestionsPage
                  profile={workspace.profile}
                  prompts={workspace.prompts}
                  busyAction={ws.busyAction}
                  onAddPrompt={(item) => void ws.addPrompts([item])}
                  onTogglePrompt={(id, patch) => void ws.togglePrompt(id, patch)}
                  onDeletePrompt={(id) => void ws.removePrompt(id)}
                  onFanoutPrompts={(countries, deep) => void ws.fanoutPrompts(countries, deep)}
                  onRunVisibility={() => void ws.runVisibility()}
                />
              )}

              {activeTab === 'tracking' && (
                <TrackingPage
                  runs={workspace.runs}
                  results={workspace.latestResults}
                  insights={workspace.insights}
                  busyAction={ws.busyAction}
                  onRunVisibility={() => void ws.runVisibility()}
                  onWriteForOpportunity={handleWriteForOpportunity}
                  onOpenExternalUrl={(url) => void ws.openUrl(url)}
                  onRunGapPlan={() => void ws.runGapPlan(false)}
                  gapPlan={ws.lastGapPlan}
                />
              )}

              {activeTab === 'content' && (
                <ContentPage
                  profile={workspace.profile}
                  drafts={workspace.drafts}
                  cmsCollections={cmsCollections}
                  presetQuery={presetQuery}
                  busyAction={ws.busyAction}
                  onGenerateDraft={(params) => void ws.generateDraft(params)}
                  onSaveDraft={(draft) => void ws.saveDraft(draft)}
                  onDeleteDraft={(id) => void ws.removeDraft(id)}
                  onPublishCms={(params) => void ws.publishDraftCms(params)}
                />
              )}

              {activeTab === 'knowledge' && (
                <KnowledgePage
                  profile={workspace.profile}
                  bridgeConnected={bridge.connected}
                  busyAction={ws.busyAction}
                  onSearch={(query) => ws.kbSearch(query)}
                  onList={(search) => ws.kbListDocuments(search)}
                  onSave={async (doc) => {
                    await ws.kbSaveDocument(doc);
                  }}
                  onSaveCrmSiteId={(crmSiteId) => void ws.saveProfile({ crmSiteId })}
                  onSyncFromCms={() => void ws.kbSyncFromCms()}
                />
              )}

              {activeTab === 'sitecheck' && (
                <SiteCheckPage
                  profile={workspace.profile}
                  audit={workspace.latestAudit}
                  busyAction={ws.busyAction}
                  onRunAudit={(url) => void ws.runAudit(url)}
                  onWriteLocalLlms={(siteKey, txt) => void ws.writeLocalLlms(siteKey, txt)}
                />
              )}

              {activeTab === 'brand' && (
                <BrandSettingsPage
                  profile={workspace.profile}
                  bridgeConnected={bridge.connected}
                  busyAction={ws.busyAction}
                  onSaveProfile={(patch) => void ws.saveProfile(patch)}
                  onSyncArtifacts={() => void ws.syncFromArtifacts()}
                  onExtractSite={(url) => void ws.extractFromSite(url)}
                  onPublishTruth={() => void ws.publishTruthToPool()}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
