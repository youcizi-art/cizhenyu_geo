import { useState } from 'react';
import { ContentStudioView } from './components/ContentStudioView';
import { DashboardView } from './components/DashboardView';
import { TechAuditView } from './components/TechAuditView';
import { TopHeaderBar } from './components/TopHeaderBar';
import { TruthPromptsView } from './components/TruthPromptsView';
import { VisibilityTrackerView } from './components/VisibilityTrackerView';
import { useGeoWorkspace } from './hooks/useGeoWorkspace';
import type { CitationOpportunity, TabKey } from './types/geo';

const NAV_TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'dashboard', label: '📊 总览驾驶舱' },
  { key: 'truth', label: '🏛️ 企业事实与提问矩阵' },
  { key: 'visibility', label: '🔭 AI 可见性追踪与机会池' },
  { key: 'audit', label: '🛡️ 站点 AEO 技术审计 (llms.txt)' },
  { key: 'studio', label: '✍️ 夺位内容工坊与 CMS 直发' },
];

/**
 * 外贸 GEO 自动优化工作台根组件
 */
export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [presetQuery, setPresetQuery] = useState<{
    promptId?: string;
    targetQuery: string;
    contentType?: string;
  } | null>(null);

  const ws = useGeoWorkspace();

  const handleJumpToStudio = (opp: CitationOpportunity) => {
    setPresetQuery({
      promptId: opp.promptId,
      targetQuery: opp.promptText,
      contentType: opp.recommendedContentType,
    });
    setActiveTab('studio');
  };

  if (ws.loading && !ws.data) {
    return (
      <div className="geo-shell">
        <div className="geo-empty" style={{ paddingTop: 120 }}>
          正在加载外贸 GEO 自动优化工作台…
        </div>
      </div>
    );
  }

  if (!ws.data) {
    return (
      <div className="geo-shell">
        <div className="geo-empty" style={{ paddingTop: 120 }}>
          无法连接本地 GEO 后端服务，请确认服务已启动。
        </div>
      </div>
    );
  }

  const { workspace, projects, bridge, probeEndpoints, cmsCollections } = ws.data;
  const runningJobs = workspace.jobs.filter((j) => j.status === 'running');

  return (
    <div className="geo-shell">
      {ws.notice && <div className={`geo-toast ${ws.notice.type}`}>{ws.notice.text}</div>}

      <TopHeaderBar
        projects={projects}
        selectedProjectId={ws.selectedProjectId}
        bridgeConnected={bridge.connected}
        probeEndpoints={probeEndpoints}
        runningJobs={runningJobs}
        busyAction={ws.busyAction}
        onSwitchProject={ws.switchProject}
        onRefresh={() => void ws.reload(ws.selectedProjectId)}
        onCancelJob={(jobId, bizRunId) => void ws.cancelJob(jobId, bizRunId)}
      />

      <nav className="geo-nav">
        {NAV_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`geo-nav-btn ${activeTab === t.key ? 'active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="geo-main">
        {activeTab === 'dashboard' && (
          <DashboardView
            workspace={workspace}
            busyAction={ws.busyAction}
            onNavigate={setActiveTab}
            onRunVisibility={() => void ws.runVisibility()}
            onQuickCreateDraft={handleJumpToStudio}
          />
        )}

        {activeTab === 'truth' && (
          <TruthPromptsView
            profile={workspace.profile}
            prompts={workspace.prompts}
            bridgeConnected={bridge.connected}
            busyAction={ws.busyAction}
            onSaveProfile={(patch) => void ws.saveProfile(patch)}
            onSyncArtifacts={() => void ws.syncFromArtifacts()}
            onExtractSite={(url) => void ws.extractFromSite(url)}
            onPublishTruth={() => void ws.publishTruthToPool()}
            onAddPrompt={(item) => void ws.addPrompts([item])}
            onTogglePrompt={(id, patch) => void ws.togglePrompt(id, patch)}
            onDeletePrompt={(id) => void ws.removePrompt(id)}
            onFanoutPrompts={(countries, preferBiz) => void ws.fanoutPrompts(countries, preferBiz)}
          />
        )}

        {activeTab === 'visibility' && (
          <VisibilityTrackerView
            runs={workspace.runs}
            results={workspace.latestResults}
            insights={workspace.insights}
            busyAction={ws.busyAction}
            onRunVisibility={() => void ws.runVisibility()}
            onCreateDraftFromOpportunity={handleJumpToStudio}
            onOpenExternalUrl={(url) => void ws.openUrl(url)}
          />
        )}

        {activeTab === 'audit' && (
          <TechAuditView
            profile={workspace.profile}
            audit={workspace.latestAudit}
            busyAction={ws.busyAction}
            onRunAudit={(url) => void ws.runAudit(url)}
            onWriteLocalLlms={(siteKey, txt) => void ws.writeLocalLlms(siteKey, txt)}
          />
        )}

        {activeTab === 'studio' && (
          <ContentStudioView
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
      </main>
    </div>
  );
}
