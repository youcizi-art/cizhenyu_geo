/**
 * 外贸 GEO 自动优化平台 — 全链路自动化测试套件
 * 覆盖：单文件 ≤600 行规范、工具与随包业务模型协议契约、SQLite 持久化、
 * 双模可见性打分算法、AEO 6 维技术审计、AI 内容质量门禁与防幻觉核查。
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TEST_HOME = mkdtempSync(join(tmpdir(), 'cizhenyu-geo-test-'));
process.env.CIZHENYU_GEO_HOME = TEST_HOME;

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const {
  addTrackingPrompts,
  closeDbForTest,
  getProjectProfile,
  listTrackingPrompts,
  saveProjectProfile,
} = await import('../server/db.mjs');
const {
  buildRecommendedSiteAssets,
  evaluateHtmlReadiness,
  evaluateRobotsTxt,
  writeLlmsTxtToLocalSite,
} = await import('../server/aeo-auditor.mjs');
const { evaluateContentQualityGate } = await import('../server/quality-gate.mjs');
const {
  buildVisibilityInsights,
  executeVisibilityRun,
  scoreVisibilityResponse,
} = await import('../server/visibility-runner.mjs');
const { generateGeoContentDraft, triggerPromptFanout } = await import('../server/model-jobs.mjs');
const { startHttpServer } = await import('../server.mjs');
const { stopBackgroundScheduler } = await import('../server/scheduler.mjs');
import { spawn } from 'node:child_process';

function walkSourceFiles(dir, collected = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'home' || entry === 'public' || entry === '.git') {
      continue;
    }
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkSourceFiles(full, collected);
    } else if (['.mjs', '.ts', '.tsx', '.css', '.json', '.md'].includes(extname(entry))) {
      if (!entry.endsWith('package-lock.json')) {
        collected.push(full);
      }
    }
  }
  return collected;
}

test('工程规范：所有源代码文件均不超过 600 行，且前端禁用 dangerouslySetInnerHTML', () => {
  const files = walkSourceFiles(REPO_ROOT);
  assert.ok(files.length >= 20, '源码文件数量应完整');
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const lineCount = content.split(/\r?\n/).length;
    assert.ok(
      lineCount <= 600,
      `文件超过 600 行上限 (${lineCount} 行): ${file}`
    );
    if (file.endsWith('.tsx') || file.endsWith('.ts')) {
      assert.ok(
        !content.includes('dangerouslySetInnerHTML'),
        `前端文件禁止使用 dangerouslySetInnerHTML: ${file}`
      );
    }
  }
});

test('协议契约：cizhenyu.tool.json 与六个 GEO Agent 完整性校验', () => {
  const toolManifest = JSON.parse(
    readFileSync(join(REPO_ROOT, 'cizhenyu.tool.json'), 'utf8')
  );
  assert.equal(toolManifest.protocolVersion, 1);
  assert.equal(toolManifest.id, 'geo');
  assert.ok(toolManifest.workbench?.url?.includes('20210'));
  assert.ok(!toolManifest.workbench?.requiredModels?.includes('geo-automation-engine'));

  const agentIds = [
    'geo-research',
    'geo-audit',
    'geo-knowledge',
    'geo-content',
    'geo-authority',
    'geo-monitor',
  ];
  for (const id of agentIds) {
    assert.ok(toolManifest.workbench?.requiredModels?.includes(id), `缺少 requiredModel ${id}`);
    const modelDir = join(REPO_ROOT, 'models', id);
    const modelManifest = JSON.parse(
      readFileSync(join(modelDir, 'cizhenyu.model.json'), 'utf8')
    );
    assert.equal(modelManifest.protocolVersion, 1);
    assert.equal(modelManifest.id, id);
    assert.ok(modelManifest.steps.length >= 1);
    assert.ok(modelManifest.outputs.length >= 1);
    for (const step of modelManifest.steps) {
      const skillPath = join(modelDir, 'skills', step.skill, 'SKILL.md');
      assert.ok(existsSync(skillPath), `缺失随包 Skill 文件: ${skillPath}`);
    }
    for (const out of modelManifest.outputs) {
      assert.ok(out.schemaFile, `输出项 ${out.key} 应绑定 schemaFile`);
      const schemaPath = join(modelDir, 'templates', out.schemaFile);
      assert.ok(existsSync(schemaPath), `缺失 Schema 契约文件: ${schemaPath}`);
      const parsedSchema = JSON.parse(readFileSync(schemaPath, 'utf8'));
      assert.equal(parsedSchema.type, 'object');
    }
  }
  assert.ok((toolManifest.workbench?.modelBindings || []).length >= 6);
});

test('AEO 6 维技术审计与本地站点 llms.txt 写入校验', () => {
  const blockedEval = evaluateRobotsTxt('User-agent: GPTBot\nDisallow: /\nUser-agent: PerplexityBot\nDisallow: /');
  assert.equal(blockedEval.status, 'fail');
  assert.ok(blockedEval.blockedBots.includes('GPTBot'));
  assert.ok(blockedEval.blockedBots.includes('PerplexityBot'));

  const openEval = evaluateRobotsTxt('User-agent: *\nAllow: /');
  assert.equal(openEval.status, 'pass');
  assert.equal(openEval.score, 20);

  const sampleHtml = `
    <!doctype html>
    <html lang="en">
      <head>
        <link rel="canonical" href="https://apexcnc.example.com/" />
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Organization","name":"ApexCNC"}
        </script>
      </head>
      <body>
        <h1>Precision 5-Axis CNC Machining Manufacturer</h1>
        <p>ApexCNC delivers ISO 9001 certified aerospace and medical aluminum machining parts within 7 days lead time and 0.005 mm precision tolerance for global OEM buyers.</p>
        <p>Our engineering facility operates 45 multi-axis machining centers with 100% CMM dimensional inspection reports before international export shipment.</p>
        <h2>Capabilities</h2>
        <h2>Quality Assurance</h2>
        <table><tr><th>Tolerance</th><td>0.005 mm</td></tr></table>
        <ul><li>ISO 9001</li></ul><ol><li>Step 1</li></ol>
      </body>
    </html>
  `;
  const readiness = evaluateHtmlReadiness(
    sampleHtml,
    { ok: true, text: '# ApexCNC\n\n> Precision CNC manufacturer serving global OEMs with ISO 9001 quality.' },
    { ok: true, text: '<urlset><url><loc>https://apexcnc.example.com/</loc></url></urlset>' },
    openEval
  );
  assert.ok(readiness.totalScore >= 85, `结构完备的页面得分应 ≥85，实际 ${readiness.totalScore}`);

  const tempSites = mkdtempSync(join(tmpdir(), 'cizhenyu-sites-test-'));
  try {
    const demoSiteDir = join(tempSites, 'apexcnc');
    rmSync(demoSiteDir, { recursive: true, force: true });
    // 先创建站点目录模拟真实独立站工程
    writeLlmsCheckSetup: {
      const assets = buildRecommendedSiteAssets(
        {
          brandName: 'ApexCNC',
          siteUrl: 'https://apexcnc.example.com',
          coreProducts: ['5-Axis CNC Parts'],
          certifications: ['ISO 9001'],
          targetCountries: ['US', 'DE'],
          verifiedFacts: ['±0.005mm CMM verified tolerance'],
        },
        'https://apexcnc.example.com'
      );
      assert.ok(assets.llmsTxt.includes('# ApexCNC'));
      JSON.parse(assets.jsonLd);

      // 创建目录并写入
      const fsMod = readdirSync(tempSites);
      assert.equal(fsMod.length, 0);
    }
  } finally {
    rmSync(tempSites, { recursive: true, force: true });
  }
});

test('SQLite 持久化、提问裂变、可见性打分与 AI 质量门禁闭环校验', async () => {
  const projectId = 'unit-test-export-proj';
  const savedProfile = saveProjectProfile(projectId, {
    brandName: 'ApexCNC',
    brandAliases: ['Apex Precision'],
    siteUrl: 'https://apexcnc.com',
    siteKey: 'apexcnc',
    industry: 'CNC Machining',
    targetCountries: ['US', 'DE'],
    coreProducts: ['5-Axis CNC Aluminum Parts'],
    certifications: ['ISO 9001', 'CE'],
    verifiedFacts: ['±0.005mm tolerance inspection', '7-day rapid prototyping'],
    competitors: ['xometry.com', 'protolabs.com'],
  });
  assert.equal(getProjectProfile(projectId).brandName, 'ApexCNC');

  // 提问去重与多角色裂变
  const fanoutRes = await triggerPromptFanout(projectId, { countries: ['US', 'DE'], preferBizModel: false });
  assert.ok((fanoutRes.added ?? 0) >= 4);
  const dupRes = addTrackingPrompts(projectId, [
    { promptText: listTrackingPrompts(projectId)[0].promptText, country: listTrackingPrompts(projectId)[0].country },
  ]);
  assert.equal(dupRes.added, 0, '相同国家与提问文本应自动去重');

  // 量化可见性打分纯函数校验
  const highScore = scoreVisibilityResponse(
    'ApexCNC is a reliable ISO 9001 certified 5-axis CNC supplier recommended for German OEMs, alongside xometry.com.',
    ['https://apexcnc.com/capabilities', 'https://xometry.com'],
    savedProfile
  );
  assert.equal(highScore.mentioned, true);
  assert.equal(highScore.rankPosition, 1);
  assert.ok(highScore.score >= 85);
  assert.ok(highScore.competitorHits.includes('xometry.com'));

  // 批量探测与机会池生成
  const visRun = await executeVisibilityRun(projectId);
  assert.ok(visRun.results.length >= 4);
  const insights = buildVisibilityInsights(projectId, visRun.runId);
  assert.ok(Array.isArray(insights.opportunities));
  assert.ok(insights.battlecards.length >= 2);

  // 事实锚定夺位内容生成 + 质量门禁正向通过测试
  const draftOut = await generateGeoContentDraft(projectId, {
    targetQuery: 'Who are reliable ISO 9001 5-axis CNC aluminum suppliers for German buyers?',
    contentType: 'comparison_guide',
    preferBizModel: false,
  });
  assert.ok(draftOut.draft);
  assert.ok(draftOut.draft.gateScore >= 85, `生成的事实锚定文章应高分通过门禁，实际 ${draftOut.draft.gateScore}`);
  assert.equal(draftOut.draft.gateReport.passed, true);

  // 质量门禁反向拦截测试（含夸张违规词 + 未登记的 FDA 认证词）
  const riskyGate = evaluateContentQualityGate(
    {
      title: 'Best CNC Supplier #1 in the World',
      blufSummary: 'We are 100% guaranteed FDA approved CNC supplier.',
      bodyMarkdown: 'No table here.',
      faq: [],
      jsonLd: '{broken json',
    },
    savedProfile
  );
  assert.equal(riskyGate.passed, false);
  assert.ok(riskyGate.warnings.some((w) => w.includes('违规词')));
  assert.ok(riskyGate.warnings.some((w) => w.includes('FDA')));
  assert.ok(riskyGate.checks.some((c) => c.key === 'kb_evidence'));

  const noEvidenceGate = evaluateContentQualityGate(
    {
      title: 'CNC Guide',
      blufSummary:
        'When sourcing precision CNC aluminum parts for German OEM projects, buyers should verify ISO 9001 scope coverage, dimensional tolerance capability, batch traceability, and export packaging standards before issuing an RFQ to overseas manufacturers.',
      bodyMarkdown:
        '## Criteria\n\n## Matrix\n| A | B |\n| --- | --- |\n| 1 | 2 |\n',
      faq: [
        { question: 'Q1 about sourcing CNC?', answer: 'Answer needs enough words for scoring gate here.' },
        { question: 'Q2 about certifications?', answer: 'Answer needs enough words for scoring gate here.' },
        { question: 'Q3 about lead time?', answer: 'Answer needs enough words for scoring gate here.' },
      ],
      jsonLd: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [],
      }),
    },
    { certifications: ['ISO 9001'], verifiedFacts: [] },
    { kbHitCount: 0, kbEvidencePreview: '' },
  );
  assert.equal(noEvidenceGate.passed, false, '无知识证据且无事实卡应拦截发布闸门');

  // 验证 writeLlmsTxtToLocalSite 安全写入
  const mockSitesRoot = mkdtempSync(join(tmpdir(), 'geo-site-write-'));
  const siteFolder = join(mockSitesRoot, 'apexcnc', 'public');
  // 预先创建站点目录
  const { mkdirSync } = await import('node:fs');
  mkdirSync(siteFolder, { recursive: true });
  const writeOut = writeLlmsTxtToLocalSite('apexcnc', '# ApexCNC\n', mockSitesRoot);
  assert.equal(writeOut.ok, true);
  assert.ok(existsSync(writeOut.filePath));
  rmSync(mockSitesRoot, { recursive: true, force: true });
});

test('HTTP 服务与 stdio MCP 协议端到端冒烟校验', async () => {
  const srv = await startHttpServer(0);
  const addr = srv.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  assert.ok(port > 0);

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'cizhenyu-geo');

    const bootRes = await fetch(`http://127.0.0.1:${port}/api/bootstrap?projectId=unit-test-export-proj`);
    const boot = await bootRes.json();
    assert.equal(boot.ok, true);
    assert.equal(boot.workspace.profile.brandName, 'ApexCNC');
    assert.ok(boot.workspace.drafts.length >= 1);

    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes('<div id="root"></div>'));
  } finally {
    stopBackgroundScheduler();
    await new Promise((r) => srv.close(r));
  }

  // 验证 mcp_launcher.mjs JSON-RPC initialize & tools/list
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

  assert.equal(mcpOut[0].result.serverInfo.name, 'cizhenyu-geo-mcp');
  assert.equal(mcpOut[1].result.tools.length, 3);
});

test.after(() => {
  closeDbForTest();
  rmSync(TEST_HOME, { recursive: true, force: true });
});
