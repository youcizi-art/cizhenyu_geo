#!/usr/bin/env node
/**
 * 磁帧鱼 SEO·GEO 站上增长工作台 — HTTP 服务端入口（v2 商用版）
 * 仅负责静态托管、参数解析与路由装配；所有项目数据按 home/projects/{projectId}/ 严格隔离。
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import {
  cancelBizModelRun,
  fetchDeployProjects,
  getBridgeContextSafe,
  listBridgeToolsSafe,
  openCfAuthViaBridge,
  openCmsViaBridge,
  openCrmViaBridge,
} from './server/core/bridge-client.mjs';
import {
  addTrackingPrompts,
  deleteAtomicFact,
  deleteBrandEntity,
  deleteTrackingPrompt,
  getProjectProfile,
  listAtomicFacts,
  listBrandEntities,
  listPromptTopics,
  listTrackingPrompts,
  saveProjectProfile,
  updateTrackingPrompt,
  upsertAtomicFact,
  upsertBrandEntity,
} from './server/core/db-queries.mjs';
import {
  deleteAeoTask,
  deleteAuthorityWorkOrder,
  deleteContentDraft,
  deleteDeliverableReport,
  getLatestTechAudit,
  getSeoSnapshot,
  listAeoTasks,
  listAuthorityWorkOrders,
  listCitationSources,
  listContentDrafts,
  listDeliverableReports,
  listModelJobs,
  listMonitorRuns,
  listMonitorSamples,
  listOwnedPages,
  overrideMonitorSample,
  updateModelJob,
  upsertAeoTask,
  upsertAuthorityWorkOrder,
  upsertContentDraft,
} from './server/core/db-records.mjs';
import {
  ROOT,
  codeStamp,
  defaultPort,
  ensureHome,
  pidPath,
  portPath,
  projectDir,
  resolveLlmProbeEndpoints,
} from './server/core/paths.mjs';
import {
  crmKbDocumentsList,
  crmKbDocumentsSave,
  crmKbSearch,
  crmKbSyncFromCms,
  listCmsCollectionsSafe,
  resolveCrmSiteId,
  syncCmsOwnedPages,
} from './server/integrations/cms-crm.mjs';
import { estimateMonitorCost } from './server/integrations/dfs-client.mjs';
import {
  ensureKeywordPool,
  extractKeywordSeedsFromPoolText,
  getKeywordPoolArtifact,
  publishTruthToArtifactPool,
  refreshSeoAndReferralSnapshot,
  syncTruthFromProjectArtifacts,
} from './server/integrations/search-crawl.mjs';
import { scoutAuthoritySources } from './server/modules/authority-hub.mjs';
import {
  evaluateContentQualityGate,
  generateDraftViaGateway,
  loadCmsPageForRefresh,
  publishDraftWithGate,
} from './server/modules/content-studio.mjs';
import { buildKnowledgeEntityPack } from './server/modules/entity-kb.mjs';
import { executeMonitorRun, exploreSinglePrompt } from './server/modules/monitor-engine.mjs';
import { buildMonitorInsights, buildMonitorTrend, buildSeoGeoMatrix } from './server/modules/monitor-metrics.mjs';
import {
  importGscQueriesToPrompts,
  mapPromptsToOwnedPages,
  publishResearchArtifacts,
  researchRealPrompts,
  upsertPromptTopic,
} from './server/modules/prompt-hub.mjs';
import { buildDiagnosisDeliverable, buildMonthlyDeliverable } from './server/modules/report-builder.mjs';
import { runDailyDiagnosis } from './server/modules/daily-diagnosis-engine.mjs';
import { importMissingCitationDomains, submitBingIndexNowBatch } from './server/modules/offsite-diagnosis-engine.mjs';
import { runSiteTechAudit, writeLlmsTxtToLocalSite } from './server/modules/site-auditor.mjs';
import { runLiveSiteDiagnosis } from './server/modules/site-diagnosis-engine.mjs';
import {
  launchGeoAuditAgentDiagnosis,
  launchGeoAuditGapPlan,
  launchGeoContentAgent,
  launchGeoResearchFanout,
} from './server/workflows/agent-runner.mjs';
import { startBackgroundScheduler, stopBackgroundScheduler } from './server/workflows/scheduler.mjs';

const PUBLIC_DIR = join(ROOT, 'public');
const STAMP = codeStamp();
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolvePromise, rejectPromise) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        rejectPromise(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolvePromise({});
      try {
        resolvePromise(JSON.parse(raw));
      } catch {
        rejectPromise(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', rejectPromise);
  });
}

function requireProjectId(body) {
  const id = String(body?.projectId || '').trim();
  if (!id) throw new Error('请先在顶部选择一个运营项目');
  return id;
}

function openExternalHttpUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || '').trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('仅允许打开 http/https 链接');
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', parsed.href]]
      : process.platform === 'darwin'
        ? ['open', [parsed.href]]
        : ['xdg-open', [parsed.href]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

function revealLocalFileInExplorer(filePath) {
  const target = resolve(String(filePath || '').trim());
  if (!target || !existsSync(target)) throw new Error('目标文件不存在，可能已被移动或删除');
  const [cmd, args] =
    process.platform === 'win32'
      ? ['explorer.exe', [`/select,${target}`]]
      : process.platform === 'darwin'
        ? ['open', ['-R', target]]
        : ['xdg-open', [dirname(target)]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
}

function pickWindowsSavePath(initialDir, defaultFileName, format) {
  return new Promise((resolvePromise, rejectPromise) => {
    const filter = format === 'md' ? 'Markdown 文档 (*.md)|*.md|所有文件 (*.*)|*.*' : 'HTML 网页报告 (*.html)|*.html|所有文件 (*.*)|*.*';
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dlg = New-Object System.Windows.Forms.SaveFileDialog',
      `$dlg.InitialDirectory = '${initialDir.replace(/'/g, "''")}'`,
      `$dlg.FileName = '${defaultFileName.replace(/'/g, "''")}'`,
      `$dlg.Filter = '${filter}'`,
      `$dlg.DefaultExt = '${format}'`,
      '$dlg.OverwritePrompt = $true',
      '$owner = New-Object System.Windows.Forms.Form',
      '$owner.TopMost = $true',
      'if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.FileName) }',
    ].join('; ');
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', psScript], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (d) => { out += d; });
    child.on('error', rejectPromise);
    child.on('close', () => resolvePromise(out.trim()));
  });
}

async function saveReportWithDialog(projectId, reportId, format = 'html') {
  const ext = format === 'md' ? 'md' : 'html';
  const rep = listDeliverableReports(projectId, 100).find((r) => r.id === reportId);
  const srcFile = ext === 'md' ? rep?.mdPath : rep?.htmlPath;
  if (!srcFile || !existsSync(srcFile)) throw new Error('未找到报告源文件，请重新生成诊断报告');

  const safeBase = String(rep?.title || `geo-report-${reportId.slice(0, 8)}`)
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  const fileName = `${safeBase || 'geo-report'}.${ext}`;
  const downloadsDir = join(homedir(), 'Downloads');
  mkdirSync(downloadsDir, { recursive: true });

  if (process.platform === 'win32') {
    const chosen = await pickWindowsSavePath(downloadsDir, fileName, ext);
    if (!chosen) return { saved: false, cancelled: true, filePath: '' };
    copyFileSync(srcFile, chosen);
    return { saved: true, cancelled: false, filePath: chosen };
  }

  const dest = join(downloadsDir, fileName);
  copyFileSync(srcFile, dest);
  return { saved: true, cancelled: false, filePath: dest };
}

function mapDeployProject(p) {
  return {
    id: String(p.id),
    name: String(p.displayName || p.folderName || p.id),
    siteKey: String(p.siteKey || ''),
    siteUrl: String(p.siteOrigin || ''),
    cmsLinked: Boolean(p.cmsLinked),
  };
}

function syncProfileWithDeployProject(project) {
  const profile = getProjectProfile(project.id);
  const patch = {};
  if (profile.projectName !== project.name) patch.projectName = project.name;
  if (project.siteKey && profile.siteKey !== project.siteKey) patch.siteKey = project.siteKey;
  if (!profile.siteUrl && project.siteUrl) patch.siteUrl = project.siteUrl;
  if (!profile.brandName && project.name && project.id !== 'default') patch.brandName = project.name;
  if (Object.keys(patch).length) saveProjectProfile(project.id, patch);
}

export function buildWorkspaceSnapshot(projectId) {
  const runs = listMonitorRuns(projectId, 15);
  const latestRunId = runs[0]?.id || '';
  return {
    projectId,
    profile: getProjectProfile(projectId),
    entities: listBrandEntities(projectId),
    atomicFacts: listAtomicFacts(projectId),
    topics: listPromptTopics(projectId),
    prompts: listTrackingPrompts(projectId),
    ownedPages: listOwnedPages(projectId),
    runs,
    latestSamples: latestRunId ? listMonitorSamples(projectId, latestRunId, 200) : [],
    insights: buildMonitorInsights(projectId, latestRunId),
    monitorTrend: buildMonitorTrend(projectId),
    seoGeoMatrix: buildSeoGeoMatrix(projectId),
    citationSources: listCitationSources(projectId),
    workOrders: listAuthorityWorkOrders(projectId),
    latestAudit: getLatestTechAudit(projectId),
    drafts: listContentDrafts(projectId),
    jobs: listModelJobs(projectId, 12),
    seo: getSeoSnapshot(projectId),
    reports: listDeliverableReports(projectId, 12),
    aeoTasks: listAeoTasks(projectId, 100),
  };
}

async function handleBootstrap(res, urlObj) {
  const requestedId = String(urlObj.searchParams.get('projectId') || '').trim();
  const [deploy, bridgeTools, context] = await Promise.all([
    fetchDeployProjects(),
    listBridgeToolsSafe(),
    getBridgeContextSafe(requestedId),
  ]);
  const projects = (Array.isArray(deploy.projects) ? deploy.projects : []).map(mapDeployProject);
  const current =
    projects.find((p) => p.id === requestedId) ||
    (requestedId ? null : projects.find((p) => p.id !== 'default') || projects[0]) ||
    null;
  if (current) syncProfileWithDeployProject(current);

  const projectId = current?.id || requestedId;
  const workspace = projectId ? buildWorkspaceSnapshot(projectId) : null;
  const cmsCollections =
    workspace?.profile.siteKey && deploy.connected
      ? await listCmsCollectionsSafe(workspace.profile.siteKey)
      : ['article', 'b2b_article', 'product', 'faq'];

  let keywordPool = { found: false, preview: '', lineCount: 0, artifactId: '' };
  if (projectId && (deploy.connected || context.ok)) {
    try {
      const kp = await getKeywordPoolArtifact(projectId);
      keywordPool = { found: Boolean(kp.found), preview: kp.preview || '', lineCount: kp.lineCount || 0, artifactId: kp.artifact?.artifactId || '' };
    } catch {
      // 桥抖动不阻断
    }
  }
  const connected = deploy.connected || context.ok;
  return sendJson(res, 200, {
    ok: true,
    bridge: { connected, error: connected ? '' : deploy.error || context.message || '', toolIds: bridgeTools.map((t) => String(t?.id || '')).filter(Boolean) },
    context: { cms: context.cms, crm: context.crm, cf: context.cf, sitesDir: context.sitesDir, workRoot: context.workRoot, systemRoot: context.systemRoot, capabilities: context.capabilities, bizModels: context.bizModels, project: context.project },
    keywordPool,
    projects,
    probeEndpoints: resolveLlmProbeEndpoints().map((e) => ({ source: e.source, engineLabel: e.engineLabel, model: e.model, grounded: e.grounded })),
    cmsCollections,
    workspace,
  });
}

const POST_ROUTES = {
  '/api/open-url': async (body) => { openExternalHttpUrl(body.url); return {}; },
  '/api/context/open-cms': async (body) => openCmsViaBridge({ origin: body.origin }),
  '/api/context/open-crm': async (body) => openCrmViaBridge({ origin: body.origin, loginUrl: body.loginUrl }),
  '/api/context/open-cf-auth': async (body) => openCfAuthViaBridge(String(body.reason || '')),

  // 品牌资料、实体与原子事实
  '/api/profile/save': async (body) => ({ profile: saveProjectProfile(requireProjectId(body), body.profile || {}) }),
  '/api/profile/sync-artifacts': async (body) => syncTruthFromProjectArtifacts(requireProjectId(body)),
  '/api/profile/publish-artifact': async (body) => publishTruthToArtifactPool(requireProjectId(body)),
  '/api/entities/upsert': async (body) => ({ entities: upsertBrandEntity(requireProjectId(body), body.entity || body) }),
  '/api/entities/delete': async (body) => { deleteBrandEntity(requireProjectId(body), body.id); return {}; },
  '/api/facts/upsert': async (body) => ({ atomicFacts: upsertAtomicFact(requireProjectId(body), body.fact || body) }),
  '/api/facts/delete': async (body) => { deleteAtomicFact(requireProjectId(body), body.id); return {}; },
  '/api/knowledge/entity-pack': async (body) => buildKnowledgeEntityPack(requireProjectId(body)),

  // 问题研究、专题、Explorer 与页面映射
  '/api/topics/upsert': async (body) => upsertPromptTopic(requireProjectId(body), body.topic || body),
  '/api/prompts/add': async (body) => addTrackingPrompts(requireProjectId(body), Array.isArray(body.items) ? body.items : [body]),
  '/api/prompts/update': async (body) => ({ prompts: updateTrackingPrompt(requireProjectId(body), String(body.id || ''), body.patch || {}) }),
  '/api/prompts/delete': async (body) => { deleteTrackingPrompt(requireProjectId(body), String(body.id || '')); return {}; },
  '/api/prompts/research': async (body) => researchRealPrompts(requireProjectId(body), body),
  '/api/prompts/explore': async (body) => exploreSinglePrompt(requireProjectId(body), body),
  '/api/prompts/map-pages': async (body) => mapPromptsToOwnedPages(requireProjectId(body), body),
  '/api/prompts/fanout': async (body) => launchGeoResearchFanout(requireProjectId(body), body),
  '/api/research/publish-artifacts': async (body) => publishResearchArtifacts(requireProjectId(body)),

  // AI 搜索监测（费用预估 + 执行 + 人工改判 + 原始快照）
  '/api/monitor/estimate': async (body) => {
    const pid = requireProjectId(body);
    const active = listTrackingPrompts(pid).filter((p) => p.enabled);
    const count = Array.isArray(body.promptIds) && body.promptIds.length ? body.promptIds.length : Math.min(active.length, Number(body.maxPrompts || 30));
    return estimateMonitorCost({ promptCount: count, channels: body.channels, repeats: body.repeats, checkBalance: body.checkBalance !== false });
  },
  '/api/monitor/run': async (body) => {
    const pid = requireProjectId(body);
    const run = await executeMonitorRun(pid, body);
    return { run, workspace: buildWorkspaceSnapshot(pid) };
  },
  '/api/monitor/override': async (body) => ({
    sample: overrideMonitorSample(requireProjectId(body), body.sampleId, body.override || {}),
  }),
  '/api/monitor/sample-raw': async (body) => {
    const pid = requireProjectId(body);
    const rel = String(body.snapshotPath || '').replace(/^\/+/, '');
    if (!rel || rel.includes('..')) throw new Error('非法快照路径');
    const base = resolve(projectDir(pid));
    const target = resolve(base, rel);
    if (!target.startsWith(base) || !existsSync(target)) throw new Error('未找到原始快照文件');
    return { raw: JSON.parse(readFileSync(target, 'utf8')) };
  },

  // 站点技术体检与 CMS 页面同步
  '/api/cms/sync-pages': async (body) => syncCmsOwnedPages(requireProjectId(body)),
  '/api/audit/run': async (body) => ({ audit: await runSiteTechAudit(requireProjectId(body), String(body.siteUrl || '')) }),
  '/api/audit/write-llms': async (body) => {
    if (body.confirm !== true) throw new Error('写入网站文件前必须 confirm: true');
    return writeLlmsTxtToLocalSite(body.siteKey, body.llmsTxt);
  },

  // 内容工厂（新建 + 旧页改造 + 质检 + 发布）
  '/api/drafts/generate': async (body) => {
    const pid = requireProjectId(body);
    return body.preferBizModel ? launchGeoContentAgent(pid, body) : generateDraftViaGateway(pid, body);
  },
  '/api/drafts/load-refresh': async (body) => ({ draft: await loadCmsPageForRefresh(requireProjectId(body), body) }),
  '/api/drafts/save': async (body) => {
    const pid = requireProjectId(body);
    const draftInput = body.draft || {};
    const profile = getProjectProfile(pid);
    const gateReport = evaluateContentQualityGate(draftInput, profile, {
      kbHitCount: draftInput.gateReport?.kbHitCount,
      kbEvidencePreview: draftInput.gateReport?.kbEvidencePreview,
      kbError: draftInput.gateReport?.kbError,
      atomicFactsCount: listAtomicFacts(pid).length,
      ownedPages: listOwnedPages(pid),
    });
    return { draft: upsertContentDraft(pid, { ...draftInput, gateScore: gateReport.score, gateReport }) };
  },
  '/api/drafts/delete': async (body) => { deleteContentDraft(requireProjectId(body), String(body.id || '')); return {}; },
  '/api/drafts/publish-cms': async (body) => publishDraftWithGate(requireProjectId(body), String(body.draftId || ''), body),

  // 外部权威与工单
  '/api/authority/scout': async (body) => scoutAuthoritySources(requireProjectId(body), body),
  '/api/authority/order/upsert': async (body) => ({ workOrders: upsertAuthorityWorkOrder(requireProjectId(body), body.order || body) }),
  '/api/authority/order/delete': async (body) => { deleteAuthorityWorkOrder(requireProjectId(body), String(body.id || '')); return {}; },

  // AEO 评测任务
  '/api/aeo/tasks/list': async (body) => ({ tasks: listAeoTasks(requireProjectId(body), Number(body.limit) || 100) }),
  '/api/aeo/tasks/upsert': async (body) => {
    const projectId = requireProjectId(body);
    const task = upsertAeoTask(projectId, body.task || body);
    const competitors = Array.isArray(task.competitors) ? task.competitors : [];
    if (competitors.length) {
      const profile = getProjectProfile(projectId);
      const merged = new Set((profile.competitors || []).map((x) => String(x || '').trim()).filter(Boolean));
      for (const c of competitors) {
        if (c.name) merged.add(c.name);
        if (c.url) {
          try {
            const raw = /^https?:\/\//i.test(c.url) ? c.url : `https://${c.url}`;
            const host = new URL(raw).hostname.replace(/^www\./i, '');
            if (host) merged.add(host);
          } catch {
            merged.add(c.url);
          }
        }
      }
      saveProjectProfile(projectId, { competitors: [...merged].slice(0, 50) });
    }
    return { task, tasks: listAeoTasks(projectId, 100), profile: getProjectProfile(projectId) };
  },
  '/api/aeo/tasks/delete': async (body) => {
    deleteAeoTask(requireProjectId(body), String(body.id || ''));
    return { tasks: listAeoTasks(requireProjectId(body), 100) };
  },

  // CRM 知识库
  '/api/kb/search': async (body) => {
    const pid = requireProjectId(body);
    return crmKbSearch(String(body.siteId || resolveCrmSiteId(getProjectProfile(pid))), String(body.query || ''), body);
  },
  '/api/kb/documents/list': async (body) => {
    const pid = requireProjectId(body);
    return crmKbDocumentsList(String(body.siteId || resolveCrmSiteId(getProjectProfile(pid))), body);
  },
  '/api/kb/documents/save': async (body) => {
    const pid = requireProjectId(body);
    return crmKbDocumentsSave(String(body.siteId || resolveCrmSiteId(getProjectProfile(pid))), body.document || body, body.confirm === true);
  },
  '/api/kb/sync-from-cms': async (body) => {
    const pid = requireProjectId(body);
    return crmKbSyncFromCms(String(body.siteId || resolveCrmSiteId(getProjectProfile(pid))), body.confirm === true);
  },

  // SEO、报告与任务
  '/api/seo/refresh': async (body) => ({ seo: await refreshSeoAndReferralSnapshot(requireProjectId(body), body) }),
  '/api/seo/import-gsc-prompts': async (body) => importGscQueriesToPrompts(requireProjectId(body), body),
  '/api/diagnosis/run': async (body) =>
    runLiveSiteDiagnosis(requireProjectId(body), String(body.url || ''), undefined, {
      mode: body.mode === 'site' ? 'site' : 'single', forceAgent: Boolean(body.forceAgent),
      includeOffsite: body.includeOffsite !== false, includePaidDfs: Boolean(body.includePaidDfs), maxPages: body.maxPages,
    }),
  '/api/diagnosis/bing-submit': async (body) => submitBingIndexNowBatch(body),
  '/api/diagnosis/import-authority': async (body) => importMissingCitationDomains(requireProjectId(body), body.domains),
  '/api/diagnosis/daily/run': async (body) =>
    runDailyDiagnosis(requireProjectId(body), { siteUrl: body.url || body.siteUrl || '', days: body.days, includePaidDfs: Boolean(body.includePaidDfs) }),
  '/api/diagnosis/pack': async (body) => buildDiagnosisDeliverable(requireProjectId(body)),
  '/api/diagnosis/agent-run': async (body) =>
    launchGeoAuditAgentDiagnosis(requireProjectId(body), {
      url: body.url || body.siteUrl || '',
      kind: body.kind === 'daily' ? 'daily' : 'site',
      mode: body.mode === 'site' ? 'site' : 'single',
      days: Number(body.days) === 28 ? 28 : 7,
      includePaidDfs: Boolean(body.includePaidDfs),
      runId: body.runId || '',
    }),
  '/api/reports/save-as': async (body) => saveReportWithDialog(requireProjectId(body), String(body.id || ''), body.format === 'md' ? 'md' : 'html'),
  '/api/reports/reveal': async (body) => { revealLocalFileInExplorer(String(body.filePath || '')); return {}; },
  '/api/reports/delete': async (body) => deleteDeliverableReport(requireProjectId(body), String(body.id || '')),
  '/api/monitor/monthly-report': async (body) => buildMonthlyDeliverable(requireProjectId(body)),
  '/api/gap/plan': async (body) => launchGeoAuditGapPlan(requireProjectId(body), body),
  '/api/artifacts/keyword-pool': async (body) => {
    const kp = await getKeywordPoolArtifact(requireProjectId(body));
    return { found: kp.found, preview: kp.preview || '', lineCount: kp.lineCount || 0, seeds: extractKeywordSeedsFromPoolText(kp.content || '') };
  },
  '/api/artifacts/ensure-keyword-pool': async (body) => ensureKeywordPool(requireProjectId(body), { forceRefresh: Boolean(body.forceRefresh) }),
  '/api/jobs/cancel': async (body) => {
    const pid = requireProjectId(body);
    if (body.bizRunId) await cancelBizModelRun(String(body.bizRunId));
    if (body.jobId) updateModelJob(pid, String(body.jobId), { status: 'cancelled', message: '已手动取消' });
    return {};
  },
};

async function handleApi(req, res, urlObj) {
  const method = req.method || 'GET';
  if (method === 'GET' && urlObj.pathname === '/api/bootstrap') return handleBootstrap(res, urlObj);
  if (method === 'GET' && urlObj.pathname === '/api/projects') {
    const deploy = await fetchDeployProjects();
    return sendJson(res, 200, { ok: true, connected: deploy.connected, error: deploy.error || '', projects: (deploy.projects || []).map(mapDeployProject) });
  }
  if (method === 'GET' && urlObj.pathname === '/api/diagnosis/daily/stream') {
    const pid = String(urlObj.searchParams.get('projectId') || '').trim();
    const targetUrl = String(urlObj.searchParams.get('url') || '').trim();
    const days = Number(urlObj.searchParams.get('days')) === 28 ? 28 : 7;
    const includePaidDfs = urlObj.searchParams.get('includePaidDfs') === '1' || urlObj.searchParams.get('includePaidDfs') === 'true';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    const sendEvent = (event, data) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    if (!pid) {
      sendEvent('diag_error', { error: '请先在左侧选择一个运营项目' });
      return res.end();
    }
    try {
      const result = await runDailyDiagnosis(pid, { siteUrl: targetUrl, days, includePaidDfs }, (step) => sendEvent('step', step));
      sendEvent('done', result);
    } catch (err) {
      sendEvent('diag_error', { error: String(err?.message || err) });
    }
    return res.end();
  }
  if (method === 'GET' && urlObj.pathname === '/api/diagnosis/stream') {
    const pid = String(urlObj.searchParams.get('projectId') || '').trim();
    const targetUrl = String(urlObj.searchParams.get('url') || '').trim();
    const mode = urlObj.searchParams.get('mode') === 'site' ? 'site' : 'single';
    const forceAgent = urlObj.searchParams.get('forceAgent') === '1' || urlObj.searchParams.get('forceAgent') === 'true';
    const includePaidDfs = urlObj.searchParams.get('includePaidDfs') === '1' || urlObj.searchParams.get('includePaidDfs') === 'true';
    const includeOffsite = urlObj.searchParams.get('includeOffsite') !== '0';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    const sendEvent = (event, data) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    if (!pid) {
      sendEvent('diag_error', { error: '请先在左侧选择一个运营项目' });
      return res.end();
    }
    try {
      const result = await runLiveSiteDiagnosis(pid, targetUrl, (step) => sendEvent('step', step), { mode, forceAgent, includePaidDfs, includeOffsite });
      sendEvent('done', result);
    } catch (err) {
      sendEvent('diag_error', { error: String(err?.message || err) });
    }
    return res.end();
  }
  if (method === 'GET' && urlObj.pathname === '/api/reports/export') {
    const pid = String(urlObj.searchParams.get('projectId') || '').trim();
    const id = String(urlObj.searchParams.get('id') || '').trim();
    const format = urlObj.searchParams.get('format') === 'md' ? 'md' : 'html';
    const rep = listDeliverableReports(pid, 100).find((r) => r.id === id);
    const file = format === 'md' ? rep?.mdPath : rep?.htmlPath;
    if (!file || !existsSync(file)) return sendJson(res, 404, { ok: false, error: '未找到报告文件，请重新生成诊断报告' });
    const rawBase = String(rep?.title || `geo-report-${id.slice(0, 8)}`)
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const filename = `${rawBase || 'geo-report'}.${format}`;
    res.writeHead(200, {
      'Content-Type': format === 'md' ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8',
      'Content-Disposition': `attachment; filename="geo-report.${format}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
    });
    return res.end(readFileSync(file));
  }
  const handler = method === 'POST' ? POST_ROUTES[urlObj.pathname] : undefined;
  if (!handler) return sendJson(res, 404, { ok: false, error: `未知接口: ${method} ${urlObj.pathname}` });
  const body = await readJsonBody(req);
  const result = await handler(body);
  return sendJson(res, 200, { ok: true, ...result });
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const safeTarget = resolve(PUBLIC_DIR, normalize(rel));
  if (!safeTarget.startsWith(resolve(PUBLIC_DIR))) return sendJson(res, 403, { ok: false, error: 'Forbidden' });
  let filePath = safeTarget;
  if (!existsSync(filePath) || !statSync(filePath).isFile()) filePath = join(PUBLIC_DIR, 'index.html');
  if (!existsSync(filePath)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<!doctype html><html><body><h2>GEO 工作台界面尚未构建</h2></body></html>');
  }
  const ext = extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' });
  res.end(readFileSync(filePath));
}

export function startHttpServer(port = defaultPort()) {
  ensureHome();
  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      if (urlObj.pathname === '/health') return sendJson(res, 200, { ok: true, service: 'cizhenyu-geo', pid: process.pid, port, stamp: STAMP });
      if (urlObj.pathname.startsWith('/api/')) return await handleApi(req, res, urlObj);
      serveStatic(res, urlObj.pathname);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err?.message || err) });
    }
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(port, '127.0.0.1', () => {
      if (port) {
        writeFileSync(pidPath(), String(process.pid), 'utf8');
        writeFileSync(portPath(), String(port), 'utf8');
      }
      startBackgroundScheduler();
      resolvePromise(server);
    });
  });
}

if (process.argv[1]?.endsWith('server.mjs')) {
  startHttpServer().then((srv) => {
    const shutdown = () => { stopBackgroundScheduler(); srv.close(() => process.exit(0)); };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  });
}
