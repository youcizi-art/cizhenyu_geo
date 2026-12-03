#!/usr/bin/env node
/**
 * 磁帧鱼外贸 GEO 自动优化平台 — HTTP 服务端入口
 * 提供 REST API 与前端工作台静态资源托管（默认监听 127.0.0.1:20210）。
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { runSiteTechAudit, writeLlmsTxtToLocalSite } from './server/aeo-auditor.mjs';
import {
  cancelBizModelRun,
  getContextSafe,
  listBridgeToolsSafe,
  listProjectsSafe,
} from './server/bridge-client.mjs';
import { listCmsCollectionsSafe, pushDraftToCms } from './server/cms-publisher.mjs';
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
import { generateGeoContentDraft, triggerPromptFanout } from './server/model-jobs.mjs';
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
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolvePromise, rejectPromise) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        rejectPromise(new Error('请求体超过 2MB 限制'));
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

function openExternalHttpUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || '').trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅允许在系统浏览器打开 http/https 链接');
  }
  const href = parsed.href;
  if (process.platform === 'win32') {
    const child = spawn('cmd', ['/c', 'start', '', href], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } else if (process.platform === 'darwin') {
    const child = spawn('open', [href], { detached: true, stdio: 'ignore' });
    child.unref();
  } else {
    const child = spawn('xdg-open', [href], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}

function buildWorkspaceSnapshot(projectId) {
  const profile = getProjectProfile(projectId);
  const prompts = listTrackingPrompts(projectId);
  const runs = listVisibilityRuns(projectId, 12);
  const latestResults = listVisibilityResults(projectId, runs[0]?.id || '');
  const insights = buildVisibilityInsights(projectId, runs[0]?.id || '');
  const latestAudit = getLatestTechAudit(projectId);
  const drafts = listContentDrafts(projectId);
  const jobs = listModelJobs(projectId, 10);

  return {
    projectId,
    profile,
    prompts,
    runs,
    latestResults,
    insights,
    latestAudit,
    drafts,
    jobs,
  };
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/bootstrap') {
    const [bridgeCtx, projects, bridgeTools] = await Promise.all([
      getContextSafe(),
      listProjectsSafe(),
      listBridgeToolsSafe(),
    ]);
    const requestedProjectId =
      urlObj.searchParams.get('projectId') ||
      bridgeCtx.context?.selectedProjectId ||
      projects[0]?.id ||
      'default-geo-project';

    // 若新项目尚未初始化名称，从 Deploy 项目列表补全显示名
    const matchedProj = projects.find((p) => p.id === requestedProjectId);
    let snapshot = buildWorkspaceSnapshot(requestedProjectId);
    if (matchedProj && !snapshot.profile.projectName) {
      saveProjectProfile(requestedProjectId, {
        projectName: matchedProj.name || requestedProjectId,
        siteKey: snapshot.profile.siteKey || matchedProj.siteKey || '',
        siteUrl: snapshot.profile.siteUrl || matchedProj.siteUrl || '',
      });
      snapshot = buildWorkspaceSnapshot(requestedProjectId);
    }

    const probeEndpoints = resolveLlmProbeEndpoints().map((e) => ({
      source: e.source,
      engineLabel: e.engineLabel,
      model: e.model,
    }));
    const cmsCollections = await listCmsCollectionsSafe(snapshot.profile.siteKey);

    return sendJson(res, 200, {
      ok: true,
      bridge: {
        connected: bridgeCtx.connected,
        error: bridgeCtx.error || '',
        tools: bridgeTools,
      },
      projects: projects.length
        ? projects
        : [{ id: 'default-geo-project', name: snapshot.profile.projectName || '默认外贸 GEO 项目' }],
      probeEndpoints,
      cmsCollections,
      workspace: snapshot,
    });
  }

  if (method === 'POST' && pathname === '/api/open-url') {
    const body = await readJsonBody(req);
    openExternalHttpUrl(body.url);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/profile/save') {
    const body = await readJsonBody(req);
    const projectId = String(body.projectId || 'default-geo-project');
    const profile = saveProjectProfile(projectId, body.profile || {});
    return sendJson(res, 200, { ok: true, profile });
  }

  if (method === 'POST' && pathname === '/api/profile/sync-artifacts') {
    const body = await readJsonBody(req);
    const out = await syncTruthFromProjectArtifacts(String(body.projectId || 'default-geo-project'));
    return sendJson(res, 200, { ok: true, ...out });
  }

  if (method === 'POST' && pathname === '/api/profile/extract-site') {
    const body = await readJsonBody(req);
    const out = await extractTruthFromWebsite(
      String(body.projectId || 'default-geo-project'),
      String(body.siteUrl || '')
    );
    return sendJson(res, 200, { ok: true, ...out });
  }

  if (method === 'POST' && pathname === '/api/profile/publish-artifact') {
    const body = await readJsonBody(req);
    const out = await publishTruthToArtifactPool(String(body.projectId || 'default-geo-project'));
    return sendJson(res, 200, { ok: true, ...out });
  }

  if (method === 'POST' && pathname === '/api/prompts/add') {
    const body = await readJsonBody(req);
    const out = addTrackingPrompts(
      String(body.projectId || 'default-geo-project'),
      Array.isArray(body.items) ? body.items : [body]
    );
    return sendJson(res, 200, { ok: true, ...out });
  }

  if (method === 'POST' && pathname === '/api/prompts/update') {
    const body = await readJsonBody(req);
    const prompts = updateTrackingPrompt(String(body.id || ''), body.patch || {});
    return sendJson(res, 200, { ok: true, prompts });
  }

  if (method === 'POST' && pathname === '/api/prompts/delete') {
    const body = await readJsonBody(req);
    deleteTrackingPrompt(String(body.id || ''));
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/prompts/fanout') {
    const body = await readJsonBody(req);
    const out = await triggerPromptFanout(String(body.projectId || 'default-geo-project'), body);
    return sendJson(res, 200, { ok: true, ...out });
  }

  if (method === 'POST' && pathname === '/api/visibility/run') {
    const body = await readJsonBody(req);
    const projectId = String(body.projectId || 'default-geo-project');
    await executeVisibilityRun(projectId, body);
    return sendJson(res, 200, { ok: true, workspace: buildWorkspaceSnapshot(projectId) });
  }

  if (method === 'POST' && pathname === '/api/audit/run') {
    const body = await readJsonBody(req);
    const audit = await runSiteTechAudit(
      String(body.projectId || 'default-geo-project'),
      String(body.siteUrl || '')
    );
    return sendJson(res, 200, { ok: true, audit });
  }

  if (method === 'POST' && pathname === '/api/audit/write-llms') {
    const body = await readJsonBody(req);
    if (body.confirm !== true) {
      throw new Error('写入本地站点文件需携带 confirm: true');
    }
    const ctx = await getContextSafe();
    const out = writeLlmsTxtToLocalSite(
      body.siteKey,
      body.llmsTxt,
      ctx.context?.sitesDir || ''
    );
    return sendJson(res, 200, out);
  }

  if (method === 'POST' && pathname === '/api/drafts/generate') {
    const body = await readJsonBody(req);
    const out = await generateGeoContentDraft(String(body.projectId || 'default-geo-project'), body);
    return sendJson(res, 200, { ok: true, ...out });
  }

  if (method === 'POST' && pathname === '/api/drafts/save') {
    const body = await readJsonBody(req);
    const draftInput = body.draft || {};
    const profile = getProjectProfile(String(draftInput.projectId || 'default-geo-project'));
    const gateReport = evaluateContentQualityGate(draftInput, profile);
    const saved = upsertContentDraft({
      ...draftInput,
      gateScore: gateReport.score,
      gateReport,
    });
    return sendJson(res, 200, { ok: true, draft: saved });
  }

  if (method === 'POST' && pathname === '/api/drafts/delete') {
    const body = await readJsonBody(req);
    deleteContentDraft(String(body.id || ''));
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/drafts/publish-cms') {
    const body = await readJsonBody(req);
    const out = await pushDraftToCms(String(body.draftId || ''), body);
    return sendJson(res, 200, out);
  }

  if (method === 'POST' && pathname === '/api/jobs/cancel') {
    const body = await readJsonBody(req);
    if (body.bizRunId) {
      await cancelBizModelRun(String(body.bizRunId));
    }
    if (body.jobId) {
      updateModelJob(String(body.jobId), { status: 'cancelled', message: '已由用户手动取消' });
    }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { ok: false, error: `未知接口: ${method} ${pathname}` });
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
    res.end('<!doctype html><html><body><h2>GEO Workbench UI Building...</h2></body></html>');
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
      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      if (urlObj.pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          service: 'cizhenyu-geo',
          pid: process.pid,
          port,
          stamp: STAMP,
        });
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
      writeFileSync(pidPath(), String(process.pid), 'utf8');
      writeFileSync(portPath(), String(port), 'utf8');
      startBackgroundScheduler();
      resolvePromise(server);
    });
  });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('server.mjs')) {
  startHttpServer().then((srv) => {
    const shutdown = () => {
      stopBackgroundScheduler();
      srv.close(() => process.exit(0));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  });
}
