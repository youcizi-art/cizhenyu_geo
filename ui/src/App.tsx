import { useState } from 'react';
import { geoApi } from './api/geoApi';
import { AuthorityPage } from './components/AuthorityPage';
import { BrandSettingsPage } from './components/BrandSettingsPage';
import { ContentPage } from './components/ContentPage';
import { DiagnosisPage } from './components/DiagnosisPage';
import { KnowledgePage } from './components/KnowledgePage';
import { OverviewPage } from './components/OverviewPage';
import { QuestionsPage } from './components/QuestionsPage';
import { SidebarNav } from './components/SidebarNav';
import { SiteCheckPage } from './components/SiteCheckPage';
import { TrackingPage } from './components/TrackingPage';
import { useGeoWorkspace } from './hooks/useGeoWorkspace';
import type { CitationOpportunity, TabKey } from './types/geo';

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [presetQuery, setPresetQuery] = useState<{ promptId?: string; targetQuery: string; contentType?: string } | null>(null);
  const ws = useGeoWorkspace();

  const handleWriteOpportunity = (opp: CitationOpportunity) => {
    setPresetQuery({ promptId: opp.promptId, targetQuery: opp.promptText, contentType: opp.recommendedContentType });
    setActiveTab('content');
  };

  if (ws.loading && !ws.data) {
    return <div className="gf-empty" style={{ paddingTop: 140 }}>正在加载 SEO·GEO 站上增长工作台…</div>;
  }
  if (!ws.data) {
    return <div className="gf-empty" style={{ paddingTop: 140 }}>无法连接本地工作台服务，请确认工具已启动。</div>;
  }

  const { workspace, projects, bridge, cmsCollections, keywordPool } = ws.data;
  const pid = workspace?.projectId || ws.selectedProjectId;
  const runningJobs = workspace?.jobs.filter((j) => j.status === 'running') || [];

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
        {runningJobs.length > 0 && (
          <header className="gf-topbar">
            <div className="gf-row">
              {runningJobs.map((job) => (
                <span key={job.id} className="gf-pill warn">
                  进行中：{job.message}
                  <button type="button" className="gf-btn sm" style={{ marginLeft: 6 }} onClick={() => void ws.runAction('cancel', () => geoApi.cancelJob(pid, job.id, job.bizRunId), '已取消任务')}>
                    取消
                  </button>
                </span>
              ))}
            </div>
          </header>
        )}

        <main className="gf-content">
          {!workspace ? (
            <div className="gf-card" style={{ maxWidth: 520, margin: '48px auto', textAlign: 'center', padding: 32 }}>
              <h2 style={{ marginTop: 0 }}>{bridge.connected ? '当前还没有运营项目' : '请先打开磁帧鱼客户端'}</h2>
              <p className="gf-help">{bridge.error || '请先在磁帧鱼客户端选择运营项目后打开工作台。'}</p>
              <button type="button" className="gf-btn primary" onClick={() => void ws.reload()}>重新连接</button>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewPage
                  workspace={workspace}
                  keywordPool={keywordPool}
                  busyAction={ws.busyAction}
                  onNavigate={setActiveTab}
                  onRefresh={() => void ws.reload(pid)}
                  onRefreshSeo={() => void ws.runAction('seo', () => geoApi.refreshSeo(pid), 'SEO/GSC 快照已刷新')}
                  onSyncCmsPages={() => void ws.runAction('cmsSync', () => geoApi.syncCmsPages(pid), '已同步 CMS 现网页面资产')}
                  onEnsureKeywordPool={(force) => void ws.runAction('kwPool', () => geoApi.ensureKeywordPool(pid, force), '已触发关键词池编排')}
                  onBuildDiagnosis={() => void ws.runAction('diagnosisPack', () => geoApi.buildDiagnosisPack(pid), '诊断报告包已生成')}
                  onWriteOpportunity={handleWriteOpportunity}
                  onRefreshCmsPage={(logical, entityId, q) =>
                    void ws.runAction('loadRefresh', () => geoApi.loadCmsPageForRefresh(pid, { logical, entityId, targetQuery: q }), '已拉取现网页面进入改造').then(() => setActiveTab('content'))
                  }
                />
              )}

              {activeTab === 'diagnosis' && (
                <DiagnosisPage
                  workspace={workspace}
                  busyAction={ws.busyAction}
                  onSaveProfile={(patch) => void ws.runAction('profile', () => geoApi.saveProfile(pid, patch), '品牌对象已保存')}
                  onRunAudit={(url) => void ws.runAction('techAudit', () => geoApi.runTechAudit(pid, url), '多页技术审计完成')}
                  onRunQuickMonitor={() => void ws.runAction('monitorRun', () => geoApi.runMonitor(pid, { channels: ['google_aio', 'chatgpt_api', 'perplexity_api'], repeats: 1 }), '初轮多通道监测已完成')}
                  onBuildDiagnosisPack={() => void ws.runAction('diagnosisPack', () => geoApi.buildDiagnosisPack(pid), '诊断四件套已生成并归档')}
                  onRunGapPlan={() => void ws.runAction('gapPlan', () => geoApi.runGapPlan(pid), '已拉起 geo-audit 差距分析')}
                  onNavigate={setActiveTab}
                />
              )}

              {activeTab === 'prompts' && (
                <QuestionsPage
                  projectId={pid}
                  profile={workspace.profile}
                  topics={workspace.topics}
                  prompts={workspace.prompts}
                  busyAction={ws.busyAction}
                  onUpsertTopic={(name) => void ws.runAction('topic', () => geoApi.upsertTopic(pid, { name }), '专题已创建')}
                  onAddPrompts={(items) => void ws.runAction('addPrompt', () => geoApi.addPrompts(pid, items), '已加入追踪题库')}
                  onUpdatePrompt={(id, patch) => void ws.runAction('updPrompt', () => geoApi.updatePrompt(pid, id, patch))}
                  onDeletePrompt={(id) => void ws.runAction('delPrompt', () => geoApi.deletePrompt(pid, id), '已删除问题')}
                  onMapPages={() => void ws.runAction('mapPages', () => geoApi.mapPromptPages(pid, true), '已完成 CMS 现网页面映射')}
                  onImportGsc={() => void ws.runAction('gscImport', () => geoApi.importGscPrompts(pid), '已导入 GSC 查询词')}
                  onFanoutAgent={() => void ws.runAction('fanout', () => geoApi.fanoutPrompts(pid, workspace.profile.targetCountries), '已拉起 geo-research 多角色裂变')}
                  onPublishResearch={() => void ws.runAction('pubRes', () => geoApi.publishResearchArtifacts(pid), '研究工件已同步至项目池')}
                  onNotify={ws.notify}
                />
              )}

              {activeTab === 'knowledge' && (
                <KnowledgePage
                  projectId={pid}
                  profile={workspace.profile}
                  entities={workspace.entities}
                  atomicFacts={workspace.atomicFacts}
                  busyAction={ws.busyAction}
                  onUpsertFact={(fact) => void ws.runAction('fact', () => geoApi.upsertFact(pid, fact), '原子事实卡已保存')}
                  onDeleteFact={(id) => void ws.runAction('delFact', () => geoApi.deleteFact(pid, id), '已删除事实')}
                  onUpsertEntity={(ent) => void ws.runAction('ent', () => geoApi.upsertEntity(pid, ent), '实体已保存')}
                  onDeleteEntity={(id) => void ws.runAction('delEnt', () => geoApi.deleteEntity(pid, id), '已删除实体')}
                  onBuildEntityPack={() => ws.runAction('knowledgeEntity', () => geoApi.buildKnowledgePack(pid), '跨源一致性检查完成')}
                  onSyncFromCms={() => void ws.runAction('kbSync', () => geoApi.kbSyncFromCms(pid), '已从 CMS 同步至 CRM 知识库')}
                  onNotify={ws.notify}
                />
              )}

              {activeTab === 'tech' && (
                <SiteCheckPage
                  profile={workspace.profile}
                  audit={workspace.latestAudit}
                  busyAction={ws.busyAction}
                  onRunAudit={(url) => void ws.runAction('techAudit', () => geoApi.runTechAudit(pid, url), '多页 AI 体检完成')}
                  onWriteLocalLlms={(siteKey, txt) => void ws.runAction('writeLlms', () => geoApi.writeLocalLlms(siteKey, txt), '已写入本地 llms.txt')}
                />
              )}

              {activeTab === 'content' && (
                <ContentPage
                  profile={workspace.profile}
                  drafts={workspace.drafts}
                  ownedPages={workspace.ownedPages}
                  cmsCollections={cmsCollections}
                  presetQuery={presetQuery}
                  busyAction={ws.busyAction}
                  onGenerateDraft={(params) => void ws.runAction('generateDraft', () => geoApi.generateDraft(pid, params), '已触发内容生成')}
                  onLoadRefreshPage={(logical, entityId, q) => void ws.runAction('loadRefresh', () => geoApi.loadCmsPageForRefresh(pid, { logical, entityId, targetQuery: q }), '已拉取现网页面')}
                  onSaveDraft={(draft) => void ws.runAction('saveDraft', () => geoApi.saveDraft(pid, draft), '草稿已保存并重检')}
                  onDeleteDraft={(id) => void ws.runAction('delDraft', () => geoApi.deleteDraft(pid, id), '已删除草稿')}
                  onPublishCms={(params) => void ws.runAction('publishCms', () => geoApi.publishDraftCms(pid, params), '已推送到 CMS')}
                />
              )}

              {activeTab === 'authority' && (
                <AuthorityPage
                  workspace={workspace}
                  busyAction={ws.busyAction}
                  onScoutAuthority={() => void ws.runAction('authorityScout', () => geoApi.scoutAuthority(pid), '已完成外部信源聚合与提及扫描')}
                  onUpsertOrder={(order) => void ws.runAction('order', () => geoApi.upsertWorkOrder(pid, order), '工单已保存')}
                  onDeleteOrder={(id) => void ws.runAction('delOrder', () => geoApi.deleteWorkOrder(pid, id), '工单已删除')}
                  onOpenUrl={(url) => void geoApi.openUrl(url)}
                />
              )}

              {activeTab === 'monitor' && (
                <TrackingPage
                  projectId={pid}
                  runs={workspace.runs}
                  samples={workspace.latestSamples}
                  insights={workspace.insights}
                  monitorTrend={workspace.monitorTrend}
                  busyAction={ws.busyAction}
                  onRunMonitor={(params) => void ws.runAction('monitorRun', () => geoApi.runMonitor(pid, params), '多通道 AI 监测完成')}
                  onOverrideSample={(sampleId, ov) => void ws.runAction('override', () => geoApi.overrideSample(pid, sampleId, ov), '人工改判已生效')}
                  onBuildMonthlyReport={() => void ws.runAction('monthlyReport', () => geoApi.buildMonthlyReport(pid), '月度运营报告已生成')}
                  onWriteForOpportunity={handleWriteOpportunity}
                  onOpenUrl={(url) => void geoApi.openUrl(url)}
                  onNotify={ws.notify}
                />
              )}

              {activeTab === 'brand' && (
                <BrandSettingsPage
                  profile={workspace.profile}
                  bridgeConnected={bridge.connected}
                  busyAction={ws.busyAction}
                  onSaveProfile={(patch) => void ws.runAction('profile', () => geoApi.saveProfile(pid, patch), '品牌基准资料已保存')}
                  onSyncArtifacts={() => void ws.runAction('syncArt', () => geoApi.syncArtifacts(pid), '已从工件池同步资料')}
                  onPublishTruth={() => void ws.runAction('pubTruth', () => geoApi.publishTruthArtifact(pid), '已同步至项目工件池')}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
