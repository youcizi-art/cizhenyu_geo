/**
 * 按项目消费 Deploy 通用编排；领域输入装配留在本工作台。
 * 真源在项目工件池，本地不做第二套词库仓。
 */
import {
  approveBizModelRun,
  ensureArtifact,
  getBizModelRunStatus,
  getLatestArtifact,
} from './bridge-client.mjs';
import { createModelJob, getProjectProfile, updateModelJob } from './db.mjs';

export const KEYWORD_POOL_TAG = 'keyword-pool';
export const KEYWORD_MODEL_ID = 'm3-keyword-pool-construction';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeArtifactPayload(res) {
  const content =
    typeof res?.content === 'string'
      ? res.content
      : res?.parsedJson
        ? JSON.stringify(res.parsedJson, null, 2)
        : '';
  const lines = String(content || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    found: Boolean(res?.found || res?.mode === 'artifact'),
    artifact: res?.artifact || null,
    content,
    preview: lines.slice(0, 12).join('\n'),
    lineCount: lines.length,
  };
}

/**
 * 读取项目最新 keyword-pool 工件（只读，不触发模型）。
 */
export async function getKeywordPoolArtifact(projectId) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');

  const res = await getLatestArtifact(pid, KEYWORD_POOL_TAG);
  if (!res?.found) {
    return { found: false, artifact: null, content: null, preview: '', lineCount: 0 };
  }
  return normalizeArtifactPayload(res);
}

function buildM3InputValues(profile) {
  const siteUrl = String(profile.siteUrl || '').trim();
  const countries = Array.isArray(profile.targetCountries) ? profile.targetCountries : [];
  const products = Array.isArray(profile.coreProducts) ? profile.coreProducts : [];
  const competitors = Array.isArray(profile.competitors) ? profile.competitors : [];
  const locationLang = countries.length
    ? countries.map((c) => `${c} (en)`).join(', ')
    : 'United States (en)';
  return {
    existingSiteUrl: siteUrl,
    targetLocationAndLang: locationLang,
    seedProductsAndTopics: products.length
      ? products.join('\n')
      : [profile.industry, profile.brandName].filter(Boolean).join('\n'),
    competitorDomains: competitors.join('\n'),
  };
}

async function waitBizRunFinished(projectId, modelId, runId, timeoutMs = 12 * 60 * 1000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const st = await getBizModelRunStatus(runId, projectId, modelId);
    const status = String(st?.run?.meta?.status || st?.status || '').toLowerCase();
    if (['succeeded', 'success', 'completed', 'done', 'approved'].includes(status)) {
      return st;
    }
    if (['failed', 'error', 'cancelled', 'canceled'].includes(status)) {
      const msg =
        st?.run?.meta?.errorMessage ||
        st?.message ||
        `业务模型运行失败（${status || 'unknown'}）`;
      throw new Error(msg);
    }
    // awaiting_approval：自动尝试 approve 以写入工件池
    if (['awaiting_approval', 'waiting_approval', 'needs_approval'].includes(status)) {
      try {
        await approveBizModelRun(projectId, modelId, runId);
      } catch {
        // 若模型不需要审批或已审批，忽略
      }
    }
    await sleep(2500);
  }
  throw new Error('等待关键词池建设超时，请稍后在业务模型页查看运行状态');
}

/**
 * 确保项目有 keyword-pool：有则返回；无则经 Deploy 通用 ensure 代跑模型。
 * @param {object} options
 * @param {boolean} [options.forceRefresh=false] 强制重跑模型
 * @param {boolean} [options.async=true] true 时立即返回 job，后台轮询
 */
export async function ensureKeywordPool(projectId, options = {}) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('请先选择运营项目');

  const forceRefresh = Boolean(options.forceRefresh);
  const asyncMode = options.async !== false;
  const profile = getProjectProfile(pid);

  const ensured = await ensureArtifact({
    projectId: pid,
    tag: KEYWORD_POOL_TAG,
    modelId: KEYWORD_MODEL_ID,
    forceRefresh,
    inputValues: buildM3InputValues(profile),
    selectedTools: ['dataforseo'],
  });

  if (ensured?.mode === 'artifact' || ensured?.found) {
    return { mode: 'artifact', ...normalizeArtifactPayload(ensured) };
  }

  const runId = String(ensured?.runId || '').trim();
  const modelId = String(ensured?.modelId || KEYWORD_MODEL_ID).trim();
  if (!runId) throw new Error('未能启动关键词池业务模型');

  const job = createModelJob(
    pid,
    'keyword_pool',
    runId,
    '正在通过底层业务模型建设关键词池…',
    { modelId },
  );

  const finish = async () => {
    try {
      await waitBizRunFinished(pid, modelId, runId);
      try {
        await approveBizModelRun(pid, modelId, runId);
      } catch {
        // ignore
      }
      const art = await getKeywordPoolArtifact(pid);
      updateModelJob(job.id, {
        status: art.found ? 'succeeded' : 'failed',
        message: art.found
          ? `关键词库已就绪（${art.lineCount || 0} 行）`
          : '模型已结束但未找到 keyword-pool 工件，请到业务模型页确认输出',
        resultSummary: art.found ? { artifactId: art.artifact?.artifactId } : {},
      });
      return art;
    } catch (err) {
      updateModelJob(job.id, {
        status: 'failed',
        message: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  };

  if (asyncMode) {
    void finish().catch(() => {});
    return { mode: 'async_biz_model', job, runId, modelId };
  }

  const art = await finish();
  return { mode: 'sync_biz_model', job, runId, modelId, ...art };
}

/**
 * 从关键词池粗提取可用于提问裂变的种子词（CSV 首列或前若干行）。
 */
export function extractKeywordSeedsFromPoolText(raw, limit = 40) {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const start = /^keyword/i.test(lines[0].split(/[,，\t]/)[0] || '') ? 1 : 0;
  const seeds = [];
  for (const line of lines.slice(start)) {
    const cell = line.split(/[,，\t]/)[0]?.trim().replace(/^"|"$/g, '');
    if (cell && !seeds.includes(cell)) seeds.push(cell);
    if (seeds.length >= limit) break;
  }
  return seeds;
}
