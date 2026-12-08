/**
 * 内嵌 Agent CLI 轻量调用器（优先级：dsh -> opencode -> 优雅降级）
 * 仅用于整站诊断中「结构模糊 / 扁平路径 / 用户手动开启复核」的页面模板归类，
 * 严禁编造 URL：返回结果会与本次真实抓取的候选 URL 集合交叉校验。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getBridgeContextSafe } from '../core/bridge-client.mjs';
import { ROOT } from '../core/paths.mjs';

const IS_WIN = process.platform === 'win32';

async function resolveAgentsRoots() {
  const roots = new Set();
  const envSys = String(process.env.CIZHENYU_SYSTEM_ROOT || '').trim();
  if (envSys) roots.add(join(resolve(envSys), 'agents'));
  // 安装在 {systemRoot}/scripts/geo 时，上两级即 systemRoot
  roots.add(resolve(ROOT, '..', '..', 'agents'));
  try {
    const ctx = await getBridgeContextSafe();
    if (ctx?.systemRoot) roots.add(join(resolve(ctx.systemRoot), 'agents'));
  } catch {
    // 桥离线时忽略
  }
  return [...roots].filter((d) => existsSync(d));
}

function findDshBinary(agentsRoots) {
  for (const root of agentsRoots) {
    const dir = join(root, 'dsh_agent');
    const home = join(dir, 'home');
    const candidates = IS_WIN
      ? [join(dir, 'node_modules', '.bin', 'dsh.cmd'), join(dir, 'node_modules', '.bin', 'dsh.exe')]
      : [join(dir, 'node_modules', '.bin', 'dsh')];
    for (const bin of candidates) {
      if (existsSync(bin)) return { engine: 'dsh', bin, env: { ...process.env, DSH_HOME: home } };
    }
  }
  return null;
}

function findOpencodeBinary(agentsRoots) {
  for (const root of agentsRoots) {
    const dir = join(root, 'opencode_agent');
    const xdgConfig = join(dir, 'home', 'config');
    const xdgCache = join(dir, 'home', 'cache');
    const candidates = IS_WIN
      ? [
          join(dir, 'node_modules', '.bin', 'opencode.cmd'),
          join(dir, 'bin', 'opencode.exe'),
          join(dir, 'opencode.exe'),
        ]
      : [join(dir, 'node_modules', '.bin', 'opencode'), join(dir, 'bin', 'opencode')];
    for (const bin of candidates) {
      if (existsSync(bin)) {
        return {
          engine: 'opencode',
          bin,
          env: { ...process.env, XDG_CONFIG_HOME: xdgConfig, XDG_CACHE_HOME: xdgCache },
        };
      }
    }
  }
  return null;
}

function runCliProcess(bin, args, env, timeoutMs = 35000) {
  return new Promise((resolvePromise) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    };

    const useShell = IS_WIN && /\.cmd$/i.test(bin);
    const child = spawn(bin, args, {
      env,
      shell: useShell,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish({ ok: false, code: -1, stdout, stderr, error: `执行超时（>${Math.round(timeoutMs / 1000)}s）` });
    }, timeoutMs);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d) => {
      if (stdout.length < 512 * 1024) stdout += d;
    });
    child.stderr?.on('data', (d) => {
      if (stderr.length < 128 * 1024) stderr += d;
    });
    child.on('error', (err) => finish({ ok: false, code: -1, stdout, stderr, error: String(err?.message || err) }));
    child.on('close', (code) => finish({ ok: code === 0, code, stdout, stderr, error: code === 0 ? '' : stderr.trim() || `退出码 ${code}` }));
  });
}

function extractTextFromCliStdout(engine, rawStdout) {
  const text = String(rawStdout || '').trim();
  if (!text) return '';
  if (engine === 'opencode') {
    // opencode --format json 输出多行 NDJSON，聚合其中的文本片段
    const pieces = [];
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const obj = JSON.parse(trimmed);
        if (typeof obj?.part?.text === 'string') pieces.push(obj.part.text);
        else if (typeof obj?.text === 'string') pieces.push(obj.text);
        else if (typeof obj?.content === 'string') pieces.push(obj.content);
      } catch {
        // 忽略非 JSON 行
      }
    }
    if (pieces.length) return pieces.join('\n');
  }
  return text;
}

function parseJsonObjectFromText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
}

function buildClassificationPrompt(siteSummary) {
  return [
    '你是专业 SEO/GEO 网站信息架构师。请根据以下真实抓取的网站导航与 URL 列表，识别该网站的业务类型以及各个页面模板的代表页。',
    '只允许从给定的 candidateUrls 中选择 URL，严禁编造任何未出现过的网址！',
    '可选 templateType 枚举：home, category, product, blog_index, article, about, faq_contact。',
    '请严格输出一个合法 JSON 对象（不要输出多余解释）：',
    '{"siteType":"简短中文类型如 B2B制造/SaaS官网/跨境电商/企业官网","templates":[{"templateType":"product","url":"必须来自候选列表","reason":"一句话判定理由"}]}',
    '',
    '真实站点摘要数据：',
    JSON.stringify(siteSummary),
  ].join('\n');
}

/**
 * 调用本机内嵌 Agent CLI（优先 dsh，其次 opencode）对站点模板进行复核与归类
 */
export async function classifySiteTemplatesWithAgentCli(siteSummary, validUrlSet) {
  const agentsRoots = await resolveAgentsRoots();
  const dsh = findDshBinary(agentsRoots);
  const opencode = findOpencodeBinary(agentsRoots);
  const prompt = buildClassificationPrompt(siteSummary);

  const attempts = [];
  if (dsh) {
    attempts.push({
      engine: 'dsh',
      run: () => runCliProcess(dsh.bin, ['-p', prompt], dsh.env, 35000),
    });
  }
  if (opencode) {
    attempts.push({
      engine: 'opencode',
      run: () => runCliProcess(opencode.bin, ['run', '--standalone', '--format', 'json', '--auto', prompt], opencode.env, 35000),
    });
  }

  if (attempts.length === 0) {
    return {
      ok: false,
      engine: 'none',
      siteType: '',
      templates: [],
      reason: '未检测到本机内嵌的 dsh 或 opencode CLI，已自动降级为规则引擎识别',
    };
  }

  const errors = [];
  for (const attempt of attempts) {
    const res = await attempt.run();
    if (!res.ok) {
      errors.push(`${attempt.engine}: ${res.error || '调用失败'}`);
      continue;
    }
    const mergedText = extractTextFromCliStdout(attempt.engine, res.stdout);
    const parsed = parseJsonObjectFromText(mergedText);
    if (!parsed || !Array.isArray(parsed.templates)) {
      errors.push(`${attempt.engine}: 返回内容未包含合法 JSON 模板清单`);
      continue;
    }
    const allowedTypes = new Set(['home', 'category', 'product', 'blog_index', 'article', 'about', 'faq_contact']);
    const verified = parsed.templates
      .filter((t) => t && allowedTypes.has(String(t.templateType)) && validUrlSet.has(String(t.url || '').trim()))
      .map((t) => ({
        templateType: String(t.templateType),
        url: String(t.url).trim(),
        reason: String(t.reason || `${attempt.engine} Agent 语义归类`),
      }));
    if (verified.length > 0) {
      return {
        ok: true,
        engine: attempt.engine,
        siteType: String(parsed.siteType || '').trim(),
        templates: verified,
        reason: `已由 ${attempt.engine} Agent 完成站点模板语义复核（确认 ${verified.length} 个代表页）`,
      };
    }
    errors.push(`${attempt.engine}: 未匹配到候选池内的有效代表页`);
  }

  return {
    ok: false,
    engine: 'none',
    siteType: '',
    templates: [],
    reason: `Agent CLI 复核未生效（${errors.join('；')}），已优雅降级为规则引擎识别`,
  };
}
