/**
 * 模块 01：一站式真实站点 GEO/AIO 九维流式诊断引擎
 * 全程真实网络探测（首页 HTML + 响应头 + TTFB + robots.txt + sitemap.xml + llms.txt + OAI-SearchBot 放行实测），
 * 通过 onProgress 回调实时推送每个阶段的真实执行进度，供 SSE 流式动画消费。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { upsertProjectArtifact } from '../core/bridge-client.mjs';
import { getProjectProfile, saveProjectProfile } from '../core/db-queries.mjs';
import { saveDeliverableReport, saveTechAudit } from '../core/db-records.mjs';
import { projectReportsDir } from '../core/paths.mjs';
import { analyzeSiteDiagnosis } from './diagnosis-analyzers.mjs';
import { buildRecommendedSiteAssets, evaluateSinglePageHtml } from './site-auditor.mjs';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeTargetUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('请输入要诊断的网站网址（例如 https://example.com）');
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withProto);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('仅支持 http:// 或 https:// 网址');
  }
  return { origin: u.origin, homepage: u.href, hostname: u.hostname };
}

async function fetchRealResource(url, ua = 'Mozilla/5.0 (compatible; CizhenyuGEODiagnosis/2.0)', timeoutMs = 12000) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': ua,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    const ttfbMs = Math.round(performance.now() - started);
    const text = await res.text();
    const headers = {};
    res.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url || url,
      ttfbMs,
      headers,
      text,
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      ttfbMs: Math.round(performance.now() - started),
      headers: {},
      text: '',
      error: String(err?.name === 'AbortError' ? '请求超时' : err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function renderDiagnosisMarkdown(report) {
  const lines = [
    `# 站点 GEO / AIO 深度诊断报告`,
    ``,
    `- **诊断网址**：${report.evidence.finalUrl || report.targetUrl}`,
    `- **诊断时间**：${report.createdAt}`,
    `- **综合评分**：**${report.totalScore} / 100**（${report.grade.label}）`,
    `- **核心结论**：${report.grade.verdict}`,
    `- **最优先动作**：${report.priorityAction}`,
    ``,
    `## 一、九大维度得分总览`,
    ``,
    `| 维度 | 得分 | 通过 | 待优化 | 阻塞 |`,
    `| --- | ---: | ---: | ---: | ---: |`,
    ...report.categories.map((c) => `| ${c.name} (${c.enName}) | ${c.score} | ${c.passCount} | ${c.warnCount} | ${c.failCount} |`),
    ``,
    `## 二、优先优化建议清单`,
    ``,
    ...report.recommendations.map((r, idx) => `${idx + 1}. **[${r.priority}] ${r.category} · ${r.title}** — ${r.action}`),
    ``,
    `## 三、详细检测证据`,
    ``,
    `- HTTP 状态码：${report.evidence.statusCode || '无法连接'}`,
    `- 服务器响应速度 (TTFB)：${report.evidence.ttfbMs} ms`,
    `- 页面标题：${report.evidence.title || '无'}`,
    `- 原始 HTML 正文体量：${report.evidence.effectiveWords} 词/字（${report.evidence.htmlSizeKb} KB）`,
    `- 已识别 Schema 类型：${report.evidence.schemaTypes.join(', ') || '无'}`,
    ``,
  ];
  return lines.join('\n');
}

function renderDiagnosisHtml(report) {
  const catCards = report.categories
    .map(
      (c) => `
      <div class="cat">
        <div class="cat-head"><strong>${escapeHtml(c.name)} (${escapeHtml(c.enName)})</strong><span class="badge">${c.score} 分</span></div>
        ${c.items
          .map(
            (i) => `<div class="row"><span>${escapeHtml(i.label)}</span><span class="st ${escapeHtml(i.status)}">${escapeHtml(i.value)}</span></div>`
          )
          .join('')}
      </div>`
    )
    .join('');

  const recRows = report.recommendations
    .map(
      (r) =>
        `<li><strong>[${escapeHtml(r.priority)}] ${escapeHtml(r.category)} · ${escapeHtml(r.title)}</strong><div>${escapeHtml(r.action)}</div></li>`
    )
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>GEO 诊断报告 - ${escapeHtml(report.targetUrl)}</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;max-width:1040px;margin:28px auto;padding:0 20px;color:#0f172a;line-height:1.6}
.hero{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:22px 24px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;gap:20px}
.score{font-size:44px;font-weight:800;color:#2563eb;line-height:1}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.cat{border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px}.cat-head{display:flex;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:8px;margin-bottom:8px}
.row{display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-bottom:1px dashed #f1f5f9}.badge{font-weight:700;color:#2563eb}
.st{padding:1px 8px;border-radius:999px;font-size:12px}.st.pass{background:#ecfdf5;color:#059669}.st.warn{background:#fffbeb;color:#d97706}.st.fail{background:#fef2f2;color:#dc2626}
ul{padding-left:20px}li{margin-bottom:10px}@media print{.grid{grid-template-columns:1fr 1fr}}
</style></head><body>
<div class="hero">
  <div>
    <h1 style="margin:0 0 6px;font-size:22px">站点 GEO / AIO 深度诊断报告</h1>
    <div style="color:#475569;font-size:13px">${escapeHtml(report.evidence.finalUrl || report.targetUrl)} · 生成于 ${escapeHtml(report.createdAt)}</div>
    <p style="margin:10px 0 4px"><strong>结论：</strong>${escapeHtml(report.grade.verdict)}</p>
    <p style="margin:0;color:#1d4ed8"><strong>最优先动作：</strong>${escapeHtml(report.priorityAction)}</p>
  </div>
  <div style="text-align:center;min-width:110px">
    <div class="score">${report.totalScore}</div>
    <div style="font-size:13px;color:#475569">${escapeHtml(report.grade.label)}</div>
  </div>
</div>
<h2>一、九大维度检测明细</h2>
<div class="grid">${catCards}</div>
<h2>二、优先优化建议</h2>
<ul>${recRows || '<li>各项核心检测表现良好。</li>'}</ul>
</body></html>`;
}

/**
 * 执行一站式真实九维站点诊断，并通过 onProgress 实时向外发送扫描步骤
 */
export async function runLiveSiteDiagnosis(projectId, rawUrl = '', onProgress = () => {}) {
  const startedAt = performance.now();
  const profile = getProjectProfile(projectId);
  const { origin, homepage, hostname } = normalizeTargetUrl(rawUrl || profile.siteUrl);

  const emit = (stage, percent, message, detail = '', status = 'running') => {
    try {
      onProgress({
        stage,
        percent,
        message,
        detail,
        status,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
    } catch {
      // 忽略客户端断开导致的回调异常
    }
  };

  emit('connect', 8, `正在连接目标站点 ${hostname}`, homepage, 'running');

  // 1. 真实抓取首页 HTML + 响应头 + TTFB
  const home = await fetchRealResource(homepage);
  if (!home.ok && home.status === 0) {
    emit('fetch', 24, `无法连接目标站点 ${hostname}`, home.error || '网络超时或域名不可达', 'fail');
    throw new Error(`无法访问 ${homepage}：${home.error || '请检查网址是否正确或网络是否通畅'}`);
  }
  const htmlKb = Number((Buffer.byteLength(home.text || '', 'utf8') / 1024).toFixed(1));
  emit(
    'fetch',
    28,
    `已获取页面源码（HTTP ${home.status} · ${home.ttfbMs}ms）`,
    `HTML 大小 ${htmlKb} KB · 落点 ${home.finalUrl}`,
    home.ok ? 'done' : 'warn'
  );

  // 2. 并行真实探测四大关键协议与爬虫放行，每完成一项立即推送进度
  let probeCompleted = 0;
  const bumpProbe = (msg, detail, status) => {
    probeCompleted += 1;
    emit('crawl_files', 28 + probeCompleted * 9, msg, detail, status);
  };

  const [robots, sitemap, llms, oaiBot] = await Promise.all([
    fetchRealResource(`${origin}/robots.txt`, undefined, 8000).then((r) => {
      bumpProbe(
        r.ok ? '已解析 robots.txt 爬虫访问规则' : `未发现 robots.txt（HTTP ${r.status || '超时'}）`,
        `${origin}/robots.txt`,
        r.ok ? 'done' : 'warn'
      );
      return r;
    }),
    fetchRealResource(`${origin}/sitemap.xml`, undefined, 8000).then((r) => {
      const valid = r.ok && /<(?:urlset|sitemapindex)\b/i.test(r.text);
      bumpProbe(
        valid ? '已检测到有效 XML 站点地图 (sitemap.xml)' : '未检测到标准 sitemap.xml',
        `${origin}/sitemap.xml`,
        valid ? 'done' : 'warn'
      );
      return r;
    }),
    fetchRealResource(`${origin}/llms.txt`, undefined, 6000).then((r) => {
      const valid = r.ok && r.text.trim().length > 30;
      bumpProbe(
        valid ? '已检测到 AI 导航文件 llms.txt' : '未配置 llms.txt（可选加分项）',
        `${origin}/llms.txt`,
        valid ? 'done' : 'info'
      );
      return r;
    }),
    fetchRealResource(homepage, 'OAI-SearchBot/1.0 (+https://openai.com/searchbot)', 8000).then((r) => {
      const blocked = r.status === 403 || r.status === 429 || /cf-challenge|turnstile/i.test(r.text);
      bumpProbe(
        blocked ? `模拟 AI 检索爬虫触发防火墙拦截（HTTP ${r.status}）` : `模拟 AI 检索爬虫访问放行（HTTP ${r.status || 200}）`,
        'User-Agent: OAI-SearchBot/1.0',
        blocked ? 'fail' : 'done'
      );
      return r;
    }),
  ]);

  // 3. 执行九大维度真实解析
  emit('analyze', 72, '正在解析 AI 访问性、可抓取性与首屏正文结构…', '检测检索爬虫、WAF 放行与客户端 JS 依赖', 'running');
  const analysis = analyzeSiteDiagnosis({ homepage, origin, home, robots, sitemap, llms, oaiBot });

  emit(
    'analyze',
    82,
    `已识别 ${analysis.evidence.schemaTypes.length} 类 Schema 结构化标记与 ${analysis.evidence.effectiveWords} 词原始正文`,
    analysis.evidence.schemaTypes.length ? `类型：${analysis.evidence.schemaTypes.join(', ')}` : '页面尚未配置 JSON-LD 结构化数据',
    analysis.evidence.schemaTypes.length ? 'done' : 'warn'
  );

  emit(
    'analyze',
    90,
    '已完成九大维度评分、GEO 就绪漏斗与优化建议排序',
    `综合得分 ${analysis.totalScore} 分（${analysis.grade.label}），识别出 ${analysis.recommendations.length} 条可执行建议`,
    'done'
  );

  // 4. 持久化交付件 + 同步最新站点信息与技术审计记录
  const createdAt = new Date().toISOString();
  const reportPayload = {
    projectId,
    targetUrl: homepage,
    hostname,
    createdAt,
    durationMs: Math.round(performance.now() - startedAt),
    ...analysis,
  };

  if (!profile.siteUrl && homepage) {
    saveProjectProfile(projectId, { siteUrl: homepage });
  }

  const reportsDir = projectReportsDir(projectId);
  const stamp = createdAt.replace(/[:.]/g, '-');
  const htmlPath = join(reportsDir, `site-diagnosis-${stamp}.html`);
  const mdPath = join(reportsDir, `site-diagnosis-${stamp}.md`);
  writeFileSync(htmlPath, renderDiagnosisHtml(reportPayload), 'utf8');
  writeFileSync(mdPath, renderDiagnosisMarkdown(reportPayload), 'utf8');

  // 同步写入 tech_audits，保持总览页与技术可读性页数据联动
  const homeEval = evaluateSinglePageHtml(homepage, home.text, home.status, null);
  const assets = buildRecommendedSiteAssets(profile, origin);
  saveTechAudit(projectId, {
    siteUrl: homepage,
    totalScore: analysis.totalScore,
    dimensions: analysis.categories.map((c) => ({
      key: c.key,
      label: `${c.name} (${c.enName})`,
      score: c.score,
      maxScore: 100,
      status: c.score >= 75 ? 'pass' : c.score >= 50 ? 'warn' : 'fail',
      finding: `通过 ${c.passCount} 项 · 待优化 ${c.warnCount} 项 · 阻塞 ${c.failCount} 项`,
    })),
    pages: [homeEval],
    botMatrix: analysis.botMatrix,
    llmsTxt: assets.llmsTxt,
    jsonLd: assets.jsonLd,
  });

  let artifactMode = 'local_only';
  try {
    await upsertProjectArtifact({
      projectId,
      sourceId: 'geo-audit',
      sourceName: 'GEO 站点诊断',
      outputKey: 'site-diagnosis',
      label: `站点 GEO 九维诊断 (${hostname})`,
      fileName: 'site_diagnosis_report.json',
      format: 'json',
      tags: ['geo-diagnosis'],
      content: reportPayload,
    });
    artifactMode = 'artifact';
  } catch {
    // 客户端桥离线时不阻断本地诊断
  }

  const savedReport = saveDeliverableReport(projectId, {
    reportType: 'site_diagnosis',
    title: `${hostname} · 站点 GEO 深度诊断`,
    summary: `综合 ${analysis.totalScore} 分（${analysis.grade.label}）· ${analysis.recommendations.length} 条优化建议`,
    payload: reportPayload,
    htmlPath,
    mdPath,
    artifactMode,
  });

  emit('report', 100, '诊断报告已生成，正在呈现完整结果', `总耗时 ${reportPayload.durationMs} ms`, 'done');

  return {
    reportId: savedReport.id,
    report: reportPayload,
    savedReport,
  };
}
