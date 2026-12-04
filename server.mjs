#!/usr/bin/env node
/**
 * 磁帧鱼外贸 GEO 自动优化平台 — HTTP 服务端入口
 * 提供 REST API 与前端工作台静态资源托管（默认监听 127.0.0.1:20210）。
 * 运营项目一律来自 Deploy（磁帧鱼客户端）的真实项目，不再生成虚拟默认项目。
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { runSiteTechAudit, writeLlmsTxtToLocalSite } from './server/aeo-auditor.mjs';
import {
  cancelBizModelRun,
  fetchDeployProjects,
  getBridgeContextSafe,
  listBridgeToolsSafe,
  openCfAuthViaBridge,
  openCmsViaBridge,
  openCrmViaBridge,
} from './server/bridge-client.mjs';
import {
  ensureKeywordPool,
  extractKeywordSeedsFromPoolText,
  getKeywordPoolArtifact,
} from './server/project-artifacts.mjs';
import { listCmsCollectionsSafe, pushDraftToCms } from './server/cms-publisher.mjs';
import {
  crmKbCategoriesList,
  crmKbDocumentsList,
  crmKbDocumentsSave,
  crmKbSearch,
  crmKbSyncFromCms,
  resolveCrmSiteId,
} from './server/crm-kb-client.mjs';
import { buildAuthorityScoutPack } from './server/authority-scout.mjs';
import { buildDiagnosisPack } from './server/diagnosis-pack.mjs';
import { buildKnowledgeEntityPack } from './server/knowledge-entity.mjs';
import { generateGeoContentDraft, triggerGapStrategy, triggerPromptFanout } from './server/model-jobs.mjs';
import { upsertMonitorPanelArtifact } from './server/monitor-panel.mjs';
import { buildMonitorTrend, buildMonthlyMonitorReport } from './server/monitor-report.mjs';
import { buildResearchSeedArtifacts } from './server/research-seed.mjs';
import {
  getSeoSnapshot,
  importGscQueriesAsPrompts,
  refreshSeoSnapshot,
} from './server/seo-monitor.mjs';
import {
  addTrackingPrompts,
  deleteContentDraft,
  deleteTrackingPrompt,
  getLatestTechAudit,
  getProjectProfile,
  listContentDrafts,
  listModelJobs,
  listTrackingPrompts,
  listVisibilityResults,
  listVisibilityRuns,
  saveProjectProfile,
  updateModelJob,
  updateTrackingPrompt,
  upsertContentDraft,
} from './server/db.mjs';
import {
  ROOT,
  codeStamp,
  defaultPort,
  ensureHome,
  pidPath,
  portPath,
  resolveLlmProbeEndpoints,
} from './server/paths.mjs';
import { evaluateContentQualityGate } from './server/quality-gate.mjs';
import { startBackgroundScheduler, stopBackgroundScheduler } from './server/scheduler.mjs';
import {
  extractTruthFromWebsite,
  publishTruthToArtifactPool,
  syncTruthFromProjectArtifacts,
} from './server/truth-sync.mjs';
import { buildVisibilityInsights, executeVisibilityRun } from './server/visibility-runner.mjs';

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
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolvePromise, rejectPromise) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        rejectPromise(new Error('请求内容过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolvePromise({});
        return;
      }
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
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅允许在系统浏览器打开 http/https 链接');
  }
  const href = parsed.href;
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', href]]
      : process.platform === 'darwin'
        ? ['open', [href]]
        : ['xdg-open', [href]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

/**
 * 把 Deploy 项目结构转换为工作台使用的精简结构
 */
function mapDeployProject(p) {
  return {
    id: String(p.id),
    name: String(p.displayName || p.folderName || p.id),
    siteKey: String(p.siteKey || ''),
    siteUrl: String(p.siteOrigin || ''),
    cmsLinked: Boolean(p.cmsLinked),
  };
}

/**
 * Deploy 项目是站点信息的权威来源：项目名与站点标识始终同步，
 * 官网地址与品牌名仅在用户尚未填写时自动带入，避免覆盖人工修改。
 */
function syncProfileWithDeployProject(project) {
  const profile = getProjectProfile(project.id);
  const patch = {};
  if (profile.projectName !== project.name) patch.projectName = project.name;
  if (project.siteKey && profile.siteKey !== project.siteKey) patch.siteKey = project.siteKey;
  if (!profile.siteUrl && project.siteUrl) patch.siteUrl = project.siteUrl;
  if (!profile.brandName && project.name && project.id !== 'default') patch.brandName = project.name;
  if (Object.keys(patch).length) saveProjectProfile(project.id, patch);
}

function buildWorkspaceSnapshot(projectId) {
  const runs = listVisibilityRuns(projectId, 12);
  const latestRunId = runs[0]?.id || '';
  let monitorTrend = null;
  try {
    monitorTrend = buildMonitorTrend(projectId);
  } catch {
    monitorTrend = null;
  }
  return {
    projectId,
    profile: getProjectProfile(projectId),
    prompts: listTrackingPrompts(projectId),
    runs,
    latestResults: listVisibilityResults(projectId, latestRunId),
    insights: buildVisibilityInsights(projectId, latestRunId),
    latestAudit: getLatestTechAudit(projectId),
    drafts: listContentDrafts(projectId),
    jobs: listModelJobs(projectId, 10),
    seo: getSeoSnapshot(projectId),
    monitorTrend,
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

  // 优先使用 Deploy 传入的项目；否则默认选中第一个非 default 的真实项目
  const current =
    projects.find((p) => p.id === requestedId) ||
    (requestedId ? null : projects.find((p) => p.id !== 'default') || projects[0]) ||
    null;
  if (current) syncProfileWithDeployProject(current);

  // 客户端离线时仍允许按 URL 中的项目 ID 查看本地已有数据
  const projectId = current?.id || requestedId;
  const workspace = projectId ? buildWorkspaceSnapshot(projectId) : null;
  const cmsCollections = workspace?.profile.siteKey && deploy.connected
    ? await listCmsCollectionsSafe(workspace.profile.siteKey)
    : ['article', 'b2b_article', 'product', 'faq'];

  let keywordPool = { found: false, preview: '', lineCount: 0, artifactId: '' };
  if (projectId && (deploy.connected || context.ok)) {
    try {
      const kp = await getKeywordPoolArtifact(projectId);
      keywordPool = {
        found: Boolean(kp.found),
        preview: kp.preview || '',
        lineCount: kp.lineCount || 0,
        artifactId: kp.artifact?.artifactId || '',
      };
    } catch {
      // 桥抖动时不阻断 bootstrap
    }
  }

  // 项目列表与 context 任一成功即视为桥已接通（避免单接口抖动误报离线）
  const connected = deploy.connected || context.ok;

  return sendJson(res, 200, {
    ok: true,
    bridge: {
      connected,
      error: connected ? '' : deploy.error || context.message || '',
      toolIds: bridgeTools.map((t) => String(t?.id || '')).filter(Boolean),
    },
    context: {
      cms: context.cms,
      crm: context.crm,
      cf: context.cf,
      sitesDir: context.sitesDir,
      workRoot: context.workRoot,
      systemRoot: context.systemRoot,
      capabilities: context.capabilities,
      bizModels: context.bizModels,
      project: context.project,
    },
    keywordPool,
    projects,
    probeEndpoints: resolveLlmProbeEndpoints().map((e) => ({
      source: e.source,
      engineLabel: e.engineLabel,
      model: e.model,
    })),
    cmsCollections,
    workspace,
  });
}

/**
 * 业务接口路由表：每个接口只做参数解析与响应封装，业务逻辑在 server/ 模块中
 */
const POST_ROUTES = {
  '/api/open-url': async (body) => {
    openExternalHttpUrl(body.url);
    return {};
  },
  '/api/context/open-cms': async (body) => openCmsViaBridge({ origin: body.origin }),
  '/api/context/open-crm': async (body) =>
    openCrmViaBridge({ origin: body.origin, loginUrl: body.loginUrl }),
  '/api/context/open-cf-auth': async (body) =>
    openCfAuthViaBridge(String(body.reason || '')),
  '/api/profile/save': async (body) => ({
    profile: saveProjectProfile(requireProjectId(body), body.profile || {}),
  }),
  '/api/profile/sync-artifacts': async (body) => syncTruthFromProjectArtifacts(requireProjectId(body)),
  '/api/profile/extract-site': async (body) =>
    extractTruthFromWebsite(requireProjectId(body), String(body.siteUrl || '')),
  '/api/profile/publish-artifact': async (body) => publishTruthToArtifactPool(requireProjectId(body)),
  '/api/prompts/add': async (body) =>
    addTrackingPrompts(requireProjectId(body), Array.isArray(body.items) ? body.items : [body]),
  '/api/prompts/update': async (body) => ({
    prompts: updateTrackingPrompt(String(body.id || ''), body.patch || {}),
  }),
  '/api/prompts/delete': async (body) => {
    deleteTrackingPrompt(String(body.id || ''));
    return {};
  },
  '/api/prompts/fanout': async (body) => triggerPromptFanout(requireProjectId(body), body),
  '/api/visibility/run': async (body) => {
    const projectId = requireProjectId(body);
    const run = await executeVisibilityRun(projectId, body);
    try {
      await upsertMonitorPanelArtifact(projectId, run?.runId || '');
    } catch {
      // 工件写入失败不阻断监测主流程
    }
    return { workspace: buildWorkspaceSnapshot(projectId), runId: run?.runId || '' };
  },
  '/api/audit/run': async (body) => ({
    audit: await runSiteTechAudit(requireProjectId(body), String(body.siteUrl || '')),
  }),
  '/api/audit/write-llms': async (body) => {
    if (body.confirm !== true) throw new Error('写入网站文件前需要先确认');
    return writeLlmsTxtToLocalSite(body.siteKey, body.llmsTxt);
  },
  '/api/drafts/generate': async (body) => generateGeoContentDraft(requireProjectId(body), body),
  '/api/drafts/save': async (body) => {
    const draftInput = body.draft || {};
    const profile = getProjectProfile(requireProjectId(draftInput));
    const gateReport = evaluateContentQualityGate(draftInput, profile, {
      kbHitCount: draftInput.gateReport?.kbHitCount,
      kbEvidencePreview: draftInput.gateReport?.kbEvidencePreview,
      kbError: draftInput.gateReport?.kbError,
    });
    return { draft: upsertContentDraft({ ...draftInput, gateScore: gateReport.score, gateReport }) };
  },
  '/api/drafts/delete': async (body) => {
    deleteContentDraft(String(body.id || ''));
    return {};
  },
  '/api/drafts/publish-cms': async (body) => pushDraftToCms(String(body.draftId || ''), body),
  '/api/kb/search': async (body) => {
    const projectId = requireProjectId(body);
    const profile = getProjectProfile(projectId);
    const siteId = String(body.siteId || resolveCrmSiteId(profile) || '').trim();
    return crmKbSearch(siteId, String(body.query || ''), body);
  },
  '/api/kb/documents/list': async (body) => {
    const projectId = requireProjectId(body);
    const profile = getProjectProfile(projectId);
    const siteId = String(body.siteId || resolveCrmSiteId(profile) || '').trim();
    return crmKbDocumentsList(siteId, body);
  },
  '/api/kb/documents/save': async (body) => {
    if (body.confirm !== true) throw new Error('写入知识库必须 confirm: true');
    const projectId = requireProjectId(body);
    const profile = getProjectProfile(projectId);
    const siteId = String(body.siteId || resolveCrmSiteId(profile) || '').trim();
    return crmKbDocumentsSave(siteId, body.document || body, true);
  },
  '/api/kb/categories/list': async (body) => {
    const projectId = requireProjectId(body);
    const profile = getProjectProfile(projectId);
    const siteId = String(body.siteId || resolveCrmSiteId(profile) || '').trim();
    return crmKbCategoriesList(siteId);
  },
  '/api/kb/sync-from-cms': async (body) => {
    if (body.confirm !== true) throw new Error('从 CMS 同步知识库必须 confirm: true');
    const projectId = requireProjectId(body);
    const profile = getProjectProfile(projectId);
    const siteId = String(body.siteId || resolveCrmSiteId(profile) || '').trim();
    return crmKbSyncFromCms(siteId, true);
  },
  '/api/seo/refresh': async (body) => ({
    seo: await refreshSeoSnapshot(requireProjectId(body), body),
  }),
  '/api/seo/import-gsc-prompts': async (body) =>
    importGscQueriesAsPrompts(requireProjectId(body), body),
  '/api/gap/plan': async (body) => triggerGapStrategy(requireProjectId(body), body),
  '/api/diagnosis/pack': async (body) => buildDiagnosisPack(requireProjectId(body)),
  '/api/research/seed': async (body) => buildResearchSeedArtifacts(requireProjectId(body)),
  '/api/knowledge/entity-pack': async (body) => buildKnowledgeEntityPack(requireProjectId(body)),
  '/api/authority/scout': async (body) => buildAuthorityScoutPack(requireProjectId(body)),
  '/api/monitor/trend': async (body) => ({
    trend: buildMonitorTrend(requireProjectId(body)),
  }),
  '/api/monitor/monthly-report': async (body) => buildMonthlyMonitorReport(requireProjectId(body)),
  '/api/artifacts/keyword-pool': async (body) => {
    const projectId = requireProjectId(body);
    const kp = await getKeywordPoolArtifact(projectId);
    return {
      found: kp.found,
      preview: kp.preview || '',
      lineCount: kp.lineCount || 0,
      artifactId: kp.artifact?.artifactId || '',
      seeds: extractKeywordSeedsFromPoolText(kp.content || ''),
    };
  },
  '/api/artifacts/ensure-keyword-pool': async (body) =>
    ensureKeywordPool(requireProjectId(body), {
      forceRefresh: Boolean(body.forceRefresh),
      async: body.async !== false,
    }),
  '/api/jobs/cancel': async (body) => {
    if (body.bizRunId) await cancelBizModelRun(String(body.bizRunId));
    if (body.jobId) updateModelJob(String(body.jobId), { status: 'cancelled', message: '已手动取消' });
    return {};
  },
};

async function handleApi(req, res, urlObj) {
  const method = req.method || 'GET';
  if (method === 'GET' && urlObj.pathname === '/api/bootstrap') {
    return handleBootstrap(res, urlObj);
  }
  if (method === 'GET' && urlObj.pathname === '/api/projects') {
    try {
      const deploy = await fetchDeployProjects();
      const projects = (Array.isArray(deploy.projects) ? deploy.projects : []).map(mapDeployProject);
      return sendJson(res, 200, {
        ok: true,
        connected: deploy.connected,
        error: deploy.error || '',
        projects,
      });
    } catch (err) {
      return sendJson(res, 200, {
        ok: true,
        connected: false,
        projects: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (method === 'GET' && urlObj.pathname === '/api/context') {
    const projectId = String(urlObj.searchParams.get('projectId') || '').trim();
    const context = await getBridgeContextSafe(projectId);
    return sendJson(res, 200, { ok: true, context });
  }
  const handler = method === 'POST' ? POST_ROUTES[urlObj.pathname] : undefined;
  if (!handler) {
    return sendJson(res, 404, { ok: false, error: `未知接口: ${method} ${urlObj.pathname}` });
  }
  const body = await readJsonBody(req);
  const result = await handler(body);
  return sendJson(res, 200, { ok: true, ...result });
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const safeTarget = resolve(PUBLIC_DIR, normalize(rel));
  if (!safeTarget.startsWith(resolve(PUBLIC_DIR))) {
    sendJson(res, 403, { ok: false, error: 'Forbidden' });
    return;
  }
  let filePath = safeTarget;
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    filePath = join(PUBLIC_DIR, 'index.html');
  }
  if (!existsSync(filePath)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body><h2>GEO 工作台界面尚未构建</h2></body></html>');
    return;
  }
  const ext = extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  res.end(readFileSync(filePath));
}

export function startHttpServer(port = defaultPort()) {
  ensureHome();
  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      if (urlObj.pathname === '/health') {
        sendJson(res, 200, { ok: true, service: 'cizhenyu-geo', pid: process.pid, port, stamp: STAMP });
        return;
      }
      if (urlObj.pathname.startsWith('/api/')) {
        await handleApi(req, res, urlObj);
        return;
      }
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
    const shutdown = () => {
      stopBackgroundScheduler();
      srv.close(() => process.exit(0));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  });
}
