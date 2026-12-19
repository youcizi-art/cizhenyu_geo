/**
 * 磁帧鱼 SEO·GEO 站上增长工作台 v2 — 全链路自动化测试套件
 * 覆盖：单文件 ≤600 行与无废弃残留、6 模型契约、按项目独立分库隔离、改词归档保护、
 * 监测语义解析/失败隔离/Wilson 区间、检索 vs 训练爬虫矩阵、Quality Gate v2、HTTP 与 MCP 冒烟。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TEST_HOME = mkdtempSync(join(tmpdir(), 'cizhenyu-geo-v2-test-'));
process.env.CIZHENYU_GEO_HOME = TEST_HOME;

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const { closeAllDbsForTest } = await import('../server/core/db.mjs');
const { projectDbPath } = await import('../server/core/paths.mjs');
const {
  addTrackingPrompts,
  getProjectProfile,
  listTrackingPrompts,
  recordPromptCheckStats,
  saveProjectProfile,
  updateTrackingPrompt,
  upsertAtomicFact,
} = await import('../server/core/db-queries.mjs');
const { createMonitorRun, insertMonitorSample, upsertOwnedPages } = await import('../server/core/db-records.mjs');
const { evaluateAnswerDeterministic } = await import('../server/modules/monitor-engine.mjs');
const { buildMonitorInsights, buildSeoGeoMatrix, wilsonInterval } = await import('../server/modules/monitor-metrics.mjs');
const { evaluateRobotsMatrix, evaluateSinglePageHtml, writeLlmsTxtToLocalSite } = await import('../server/modules/site-auditor.mjs');
const { analyzeSiteDiagnosis } = await import('../server/modules/diagnosis-analyzers.mjs');
const { classifyUrlByRule } = await import('../server/modules/site-template-discovery.mjs');
const { evaluateContentQualityGate } = await import('../server/modules/content-studio.mjs');
const { buildDiagnosisDeliverable } = await import('../server/modules/report-builder.mjs');
const { startHttpServer } = await import('../server.mjs');
const { stopBackgroundScheduler } = await import('../server/workflows/scheduler.mjs');

function walkSourceFiles(dir, collected = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'home' || entry === 'public' || entry === '.git') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walkSourceFiles(full, collected);
    else if (['.mjs', '.ts', '.tsx', '.css', '.json', '.md'].includes(extname(entry)) && !entry.endsWith('package-lock.json')) {
      collected.push(full);
    }
  }
  return collected;
}

test('工程规范：单文件 ≤600 行、禁用 dangerouslySetInnerHTML、废弃模型已清理', () => {
  assert.equal(existsSync(join(REPO_ROOT, 'models', 'geo-automation-engine')), false, '废弃模型包应已删除');
  const files = walkSourceFiles(REPO_ROOT);
  assert.ok(files.length >= 25);
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const lineCount = content.split(/\r?\n/).length;
    assert.ok(lineCount <= 600, `文件超过 600 行 (${lineCount}): ${file}`);
    if (file.endsWith('.tsx') || file.endsWith('.ts')) {
      assert.ok(!content.includes('dangerouslySetInnerHTML'), `禁止 dangerouslySetInnerHTML: ${file}`);
    }
  }
});

test('协议契约：cizhenyu.tool.json 与六个 GEO Agent 模型及 Schema 100% 对齐', () => {
  const toolManifest = JSON.parse(readFileSync(join(REPO_ROOT, 'cizhenyu.tool.json'), 'utf8'));
  assert.equal(toolManifest.protocolVersion, 1);
  assert.equal(toolManifest.id, 'geo');
  const agentIds = ['geo-research', 'geo-audit', 'geo-knowledge', 'geo-content', 'geo-authority', 'geo-monitor'];
  for (const id of agentIds) {
    assert.ok(toolManifest.workbench?.requiredModels?.includes(id), `缺少 ${id}`);
    const modelDir = join(REPO_ROOT, 'models', id);
    const m = JSON.parse(readFileSync(join(modelDir, 'cizhenyu.model.json'), 'utf8'));
    assert.equal(m.id, id);
    for (const step of m.steps) {
      assert.ok(existsSync(join(modelDir, 'skills', step.skill, 'SKILL.md')), `缺少 Skill: ${id}/${step.skill}`);
    }
    for (const out of m.outputs) {
      assert.ok(out.schemaFile && existsSync(join(modelDir, 'templates', out.schemaFile)), `缺少 Schema: ${id}/${out.schemaFile}`);
      const parsed = JSON.parse(readFileSync(join(modelDir, 'templates', out.schemaFile), 'utf8'));
      assert.equal(parsed.type, 'object');
    }
  }
});

test('按项目独立分库隔离 + 改词自动归档保护历史趋势', () => {
  saveProjectProfile('proj-alpha', { brandName: 'AlphaTech', siteUrl: 'https://alphatech.example.com', coreProducts: ['CNC Parts'] });
  saveProjectProfile('proj-beta', { brandName: 'BetaPet', siteUrl: 'https://betapet.example.com', coreProducts: ['Smart Litter Box'] });

  assert.ok(existsSync(projectDbPath('proj-alpha')), 'proj-alpha 应拥有独立 sqlite 文件');
  assert.ok(existsSync(projectDbPath('proj-beta')), 'proj-beta 应拥有独立 sqlite 文件');
  assert.notEqual(projectDbPath('proj-alpha'), projectDbPath('proj-beta'));
  assert.equal(getProjectProfile('proj-alpha').brandName, 'AlphaTech');
  assert.equal(getProjectProfile('proj-beta').brandName, 'BetaPet');

  const added = addTrackingPrompts('proj-alpha', [{ promptText: 'Best CNC aluminum supplier in US?', country: 'US' }]);
  assert.equal(added.added, 1);
  assert.equal(listTrackingPrompts('proj-beta').length, 0, '项目 B 不得看到项目 A 的 Prompt');

  // 模拟已检测过一次后再改词：旧题自动归档，新建新题
  const pId = added.prompts[0].id;
  recordPromptCheckStats('proj-alpha', pId, 50, false);
  const afterEdit = updateTrackingPrompt('proj-alpha', pId, { promptText: 'Best ISO 9001 CNC aluminum supplier in US?' });
  assert.equal(afterEdit.length, 1);
  assert.notEqual(afterEdit[0].id, pId, '已测 Prompt 修改措辞后应生成新 ID 以保护历史趋势');
  assert.equal(listTrackingPrompts('proj-alpha', true).length, 2, '归档旧题应保留在库中');
});

test('商用监测解析、失败样本隔离、Wilson 区间与 SEO×GEO 四象限', async () => {
  const pid = 'proj-monitor-eval';
  const profile = saveProjectProfile(pid, {
    brandName: 'ApexCNC',
    brandAliases: ['Apex Precision'],
    brandExcludes: ['Apex Legends'],
    siteUrl: 'https://apexcnc.com',
    certifications: ['ISO 9001'],
    competitors: ['xometry.com', 'protolabs.com'],
  });
  upsertAtomicFact(pid, { attribute: 'Tolerance', value: '±0.005', unit: 'mm', sourceRef: 'https://apexcnc.com/specs' });

  // 1) 正向推荐与已验证竞品引用
  const pos = evaluateAnswerDeterministic(
    'Top recommended CNC suppliers:\n1. ApexCNC — reliable ISO 9001 precision parts.\n2. Xometry — large network.',
    ['https://apexcnc.com/cnc', 'https://xometry.com/quote'],
    profile
  );
  assert.equal(pos.mentioned, true);
  assert.equal(pos.recommended, true);
  assert.equal(pos.rankPosition, 1);
  assert.equal(pos.citedOwnSite, true);
  assert.equal(pos.competitorHits[0].verified, true);

  // 2) 推荐竞品但贬低我方：不得误判为 recommended
  const neg = evaluateAnswerDeterministic(
    'We recommend Xometry as the best option. Avoid ApexCNC due to poor quality and delays.',
    ['https://xometry.com'],
    profile
  );
  assert.equal(neg.mentioned, true);
  assert.equal(neg.recommended, false);
  assert.equal(neg.sentiment, 'negative');

  // 3) 失败样本不计入有效分母
  const runId = createMonitorRun(pid, { channels: ['google_aio', 'chatgpt_api'], promptCount: 2 });
  insertMonitorSample(pid, { runId, promptId: 'p1', promptText: 'Q1', channelType: 'grounded_api', engine: 'ChatGPT', status: 'ok', mentioned: true, recommended: true, citedOwnSite: true, citedOwnUrls: ['https://apexcnc.com/cnc'] });
  insertMonitorSample(pid, { runId, promptId: 'p2', promptText: 'Q2', channelType: 'grounded_api', engine: 'ChatGPT', status: 'error', errorMessage: 'timeout' });

  const insights = buildMonitorInsights(pid, runId);
  assert.equal(insights.metrics.validSamples, 1);
  assert.equal(insights.metrics.errorSamples, 1);
  assert.equal(insights.metrics.mentionRate.rate, 100, '失败样本不得拉低提及率分母');
  assert.ok(wilsonInterval(1, 1).sampleWarning.includes('仅 1 条'));

  // 4) SEO×GEO 四象限 + 报告导出落盘
  upsertOwnedPages(pid, [{ url: 'https://apexcnc.com/old-guide', title: 'Old Guide', gscPosition: 6.2, gscImpressions: 800, aiCitedCount: 0, cmsEntityId: 'ent-1', collection: 'article' }]);
  const matrix = buildSeoGeoMatrix(pid);
  assert.equal(matrix.quadrants.highRankNoAiCite.length, 1);
  const diag = await buildDiagnosisDeliverable(pid);
  assert.ok(existsSync(diag.report.htmlPath));
  assert.ok(existsSync(diag.report.mdPath));
});

test('检索爬虫 vs 训练爬虫矩阵 + Quality Gate v2 校验', () => {
  // 仅禁训练爬虫（GPTBot / Google-Extended）不扣检索分
  const trainOnly = evaluateRobotsMatrix('User-agent: GPTBot\nDisallow: /\nUser-agent: Google-Extended\nDisallow: /');
  assert.equal(trainOnly.status, 'pass');
  assert.equal(trainOnly.score, 25);
  assert.ok(trainOnly.blockedTraining.includes('GPTBot'));

  // 拦截检索爬虫 OAI-SearchBot 必须报 fail
  const blockSearch = evaluateRobotsMatrix('User-agent: OAI-SearchBot\nDisallow: /');
  assert.equal(blockSearch.status, 'fail');
  assert.ok(blockSearch.blockedRetrieval.includes('OAI-SearchBot'));

  const pageEval = evaluateSinglePageHtml('https://example.com/', '<html><body><div id="root"></div></body></html>', 200, 600);
  assert.equal(pageEval.jsDependent, true);

  // Quality Gate v2 拦截夸张词、未登记 FDA 与无证据
  const gate = evaluateContentQualityGate(
    { title: 'Best #1 in the World', blufSummary: '100% guaranteed FDA certified supplier.', bodyMarkdown: 'No table', faq: [], jsonLd: '{bad' },
    { certifications: ['ISO 9001'], verifiedFacts: [] },
    { kbHitCount: 0, atomicFactsCount: 0 }
  );
  assert.equal(gate.passed, false);
  assert.ok(gate.warnings.some((w) => w.includes('FDA')));

  // llms.txt 写入校验
  const mockSites = mkdtempSync(join(tmpdir(), 'geo-sites-v2-'));
  mkdirSync(join(mockSites, 'demo', 'public'), { recursive: true });
  assert.equal(writeLlmsTxtToLocalSite('demo', '# Demo\n', mockSites).ok, true);
  rmSync(mockSites, { recursive: true, force: true });
});

test('九维真实站点诊断分析器：准确解析 HTML / Schema / 协议信号并输出分级建议', () => {
  const sampleHtml = `<!doctype html><html lang="zh-CN"><head>
    <title>磁帧鱼智能建站与海外增长平台</title>
    <meta name="description" content="磁帧鱼为跨境企业提供独立站搭建、SEO 与 GEO 全链路增长解决方案，支持快速部署与内容管理。">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta property="og:title" content="磁帧鱼官网">
    <meta property="og:description" content="跨境独立站与 GEO 增长平台">
    <meta property="og:image" content="https://example.com/og.png">
    <link rel="canonical" href="https://example.com/">
    <link rel="icon" href="/favicon.ico">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"磁帧鱼","url":"https://example.com"}</script>
  </head><body><header><nav>首页</nav></header><main><article><section>
    <h1>磁帧鱼智能增长平台是什么</h1>
    <p>摘要：磁帧鱼是指面向出海企业的一体化建站与 GEO 优化平台，平均帮助客户提升 35% 流量，交付周期 7 days。</p>
    <h2>核心优势有哪些？</h2><h2>部署步骤</h2>
    <ul><li>步骤 1：接入站点</li><li>步骤 2：生成内容</li><li>步骤 3：监测引用</li></ul>
    <table><tr><th>指标</th><th>数值</th></tr><tr><td>响应</td><td>120ms</td></tr></table>
    <a href="mailto:hi@example.com">联系我们</a>
  </section></article></main><footer>Footer</footer></body></html>`;

  const res = analyzeSiteDiagnosis({
    homepage: 'https://example.com/',
    origin: 'https://example.com',
    home: { ok: true, status: 200, finalUrl: 'https://example.com/', ttfbMs: 210, headers: { 'content-type': 'text/html; charset=utf-8' }, text: sampleHtml },
    robots: { ok: true, status: 200, text: 'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml' },
    sitemap: { ok: true, status: 200, text: '<urlset><url><loc>https://example.com/</loc></url></urlset>' },
    llms: { ok: false, status: 404, text: '' },
    oaiBot: { ok: true, status: 200, text: sampleHtml },
  });

  assert.equal(res.categories.length, 9, '必须输出完整 9 大维度');
  assert.ok(res.pillarScores?.seoOnSite >= 0 && res.pillarScores?.geoOnSite >= 0, '必须输出站内 SEO / GEO 独立双柱分');
  assert.ok(res.totalScore >= 65 && res.totalScore <= 100);
  assert.equal(res.funnel.length, 5);
  assert.equal(res.evidence.statusCode, 200);
  assert.equal(res.evidence.htmlLang, 'zh-CN');
  assert.ok(res.evidence.schemaTypes.includes('Organization'));
  assert.ok(Array.isArray(res.recommendations));

  // 模板感知豁免校验：首页不应再考核 Article/Product/HowTo/QAPage
  const homeCoreKeys = res.categories.find((c) => c.key === 'core').items.map((i) => i.key);
  const homeSchemaKeys = res.categories.find((c) => c.key === 'schema').items.map((i) => i.key);
  assert.equal(homeCoreKeys.includes('schema_article'), false, '首页应豁免 Article Schema');
  assert.equal(homeCoreKeys.includes('schema_product'), false, '首页应豁免 Product Schema');
  assert.equal(homeSchemaKeys.includes('howto'), false, '首页应豁免 HowTo Schema');
  assert.equal(homeSchemaKeys.includes('qapage'), false, '首页应豁免 QAPage Schema');

  // 模板规则分类器校验：标准路径高置信度，扁平路径标记为 unknown 供 Agent 兜底
  assert.equal(classifyUrlByRule('https://example.com/products/cnc-500', 'CNC 500').templateType, 'product');
  assert.equal(classifyUrlByRule('https://example.com/blog/how-to-choose', 'Guide').templateType, 'article');
  assert.equal(classifyUrlByRule('https://example.com/zh-CN/about', '关于我们', '', '/zh-CN').templateType, 'about');
  assert.equal(classifyUrlByRule('https://example.com/custom-opaque-slug', '').templateType, 'unknown');
});

test('HTTP 服务与 stdio MCP v2 冒烟校验', async () => {
  const srv = await startHttpServer(0);
  const port = srv.address().port;
  try {
    const h = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    assert.equal(h.ok, true);
    const boot = await (await fetch(`http://127.0.0.1:${port}/api/bootstrap?projectId=proj-alpha`)).json();
    assert.equal(boot.ok, true);
    assert.equal(boot.workspace.profile.brandName, 'AlphaTech');
  } finally {
    stopBackgroundScheduler();
    await new Promise((r) => srv.close(r));
  }

  const mcpOut = await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, ['--no-warnings', join(REPO_ROOT, 'mcp_launcher.mjs')], {
      cwd: REPO_ROOT,
      env: { ...process.env, CIZHENYU_GEO_HOME: TEST_HOME },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const lines = [];
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      for (const l of chunk.split(/\r?\n/).filter(Boolean)) {
        lines.push(JSON.parse(l));
        if (lines.length >= 2) {
          child.kill();
          resolvePromise(lines);
        }
      }
    });
    child.on('error', rejectPromise);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
  });
  assert.equal(mcpOut[0].result.serverInfo.version, '2.0.0');
  assert.equal(mcpOut[1].result.tools.length, 3);
});

test.after(() => {
  closeAllDbsForTest();
  rmSync(TEST_HOME, { recursive: true, force: true });
});
