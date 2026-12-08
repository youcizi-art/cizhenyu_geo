/**
 * 站点九维 GEO/AIO 真实诊断分析器（纯函数模块）
 * 覆盖 9 大核心维度（全部基于真实 HTTP 响应与 HTML/协议解析，绝不使用模拟数据）：
 * 1. AI 访问性 (Access)    2. AIO 核心结构 (Core)     3. SEO 基础 (Basic)
 * 4. 结构化数据 (Schema+)  5. GEO 本地化 (Local)      6. 可抓取性 (Crawl)
 * 7. 内容可引用性 (Cite)   8. 社交与展示 (Social)     9. 性能与安全 (Perf)
 */
import {
  analyzePageLinks,
  decodeBasicEntities,
  extractJsonLd,
  getMetaContent,
  hasSchemaType,
  stripHtml,
} from './diagnosis-html-parser.mjs';
import { evaluateRobotsMatrix } from './site-auditor.mjs';

function item(key, label, status, value, tip, priority = 'P1') {
  const score = status === 'pass' ? 100 : status === 'warn' ? 55 : 0;
  return { key, label, status, value, score, tip, priority };
}

function buildCategory(key, name, enName, weight, items) {
  const score = items.length ? Math.round(items.reduce((s, x) => s + x.score, 0) / items.length) : 0;
  return {
    key,
    name,
    enName,
    weight,
    score,
    passCount: items.filter((x) => x.status === 'pass').length,
    warnCount: items.filter((x) => x.status === 'warn').length,
    failCount: items.filter((x) => x.status === 'fail').length,
    items,
  };
}

/**
 * 综合分析真实抓取到的站点探测包，输出完整九维诊断数据
 */
export function analyzeSiteDiagnosis(probe) {
  const html = String(probe.home?.text || '');
  const headers = probe.home?.headers || {};
  const statusCode = Number(probe.home?.status || 0);
  const finalUrl = String(probe.home?.finalUrl || probe.homepage || '');
  const ttfbMs = Number(probe.home?.ttfbMs || 0);
  const contentType = String(headers['content-type'] || '');
  const xRobotsTag = String(headers['x-robots-tag'] || '');
  const lastModifiedHeader = String(headers['last-modified'] || '');

  const plainText = stripHtml(html);
  const cjkChars = (plainText.match(/[\u4e00-\u9fff]/g) || []).length;
  const latinWords = (plainText.replace(/[\u4e00-\u9fff]/g, ' ').match(/[a-zA-Z0-9]+/g) || []).length;
  const effectiveWords = cjkChars + latinWords;

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titleText = titleMatch ? decodeBasicEntities(stripHtml(titleMatch[1])) : '';
  const metaDesc = getMetaContent(html, 'name', 'description');
  const metaRobots = getMetaContent(html, 'name', 'robots');
  const viewport = getMetaContent(html, 'name', 'viewport');
  const themeColor = getMetaContent(html, 'name', 'theme-color');
  const ogTitle = getMetaContent(html, 'property', 'og:title');
  const ogDesc = getMetaContent(html, 'property', 'og:description');
  const ogImage = getMetaContent(html, 'property', 'og:image');
  const ogType = getMetaContent(html, 'property', 'og:type');
  const articleModified = getMetaContent(html, 'property', 'article:modified_time') || getMetaContent(html, 'name', 'last-modified');
  const twitterCard = getMetaContent(html, 'name', 'twitter:card');
  const twitterImage = getMetaContent(html, 'name', 'twitter:image');

  const ld = extractJsonLd(html);
  const robotsText = probe.robots?.ok ? String(probe.robots.text || '') : '';
  const robotsEval = evaluateRobotsMatrix(robotsText);
  const hasRobots = Boolean(probe.robots?.ok && robotsText.trim().length > 0);
  const hasSitemapInRobots = /sitemap\s*:/i.test(robotsText);
  const hasSitemapXml = Boolean(probe.sitemap?.ok && /<(?:urlset|sitemapindex)\b/i.test(String(probe.sitemap.text || '')));
  const hasLlms = Boolean(probe.llms?.ok && String(probe.llms.text || '').trim().length > 30);
  const wafBlocked =
    probe.oaiBot?.status === 403 ||
    probe.oaiBot?.status === 429 ||
    /cf-challenge|turnstile|attention required|just a moment/i.test(String(probe.oaiBot?.text || ''));

  const blockedRetrieval = robotsEval.blockedRetrieval;
  const blockedTraining = robotsEval.blockedTraining;

  // 1. AI 访问性 (Access)
  const accessItems = [
    item('robots_txt', 'Robots.txt 访问规则', hasRobots ? 'pass' : 'fail', hasRobots ? '已配置' : '缺失', '在网站根目录添加 robots.txt，明确告诉搜索引擎和 AI 爬虫哪些页面可以抓取。', 'P0'),
    item(
      'retrieval_bots',
      'AI 检索爬虫放行',
      blockedRetrieval.length === 0 ? 'pass' : 'fail',
      blockedRetrieval.length === 0 ? '全部允许' : `拦截 ${blockedRetrieval.length} 个`,
      blockedRetrieval.length ? `robots.txt 拦截了 ${blockedRetrieval.join('、')}，将直接导致对应 AI 无法引用你的官网。` : '主流 AI 搜索与引用爬虫均可正常访问。',
      'P0'
    ),
    item(
      'waf_oai',
      '防火墙 / CDN 放行实测',
      wafBlocked ? 'fail' : probe.oaiBot?.ok ? 'pass' : 'warn',
      wafBlocked ? `拦截 (${probe.oaiBot?.status || '挑战页'})` : probe.oaiBot?.ok ? `放行 (${probe.oaiBot.status})` : `异常 (${probe.oaiBot?.status || '超时'})`,
      wafBlocked
        ? '模拟 ChatGPT 检索爬虫访问时被防火墙拦截，请在 CDN/WAF 中放行主流 AI 搜索爬虫。'
        : probe.oaiBot?.ok
          ? '实测模拟 AI 检索爬虫访问首页顺畅，未触发拦截页。'
          : '模拟 AI 检索爬虫请求响应异常或超时，建议检查服务器响应速度或防火墙限速策略。',
      'P0'
    ),
    item(
      'training_bots',
      '模型爬虫策略 (GPTBot/ClaudeBot)',
      blockedTraining.length === 0 ? 'pass' : 'warn',
      blockedTraining.length === 0 ? '允许' : `限制 ${blockedTraining.join('/')}`,
      '限制训练爬虫不影响实时搜索引用，但开放有助于模型长期记忆你的品牌。',
      'P2'
    ),
    item(
      'sitemap',
      'XML 站点地图 (Sitemap)',
      hasSitemapXml ? 'pass' : hasSitemapInRobots ? 'warn' : 'fail',
      hasSitemapXml ? '正常可用' : hasSitemapInRobots ? '仅在 robots 声明' : '未检测到',
      '提供可访问的 /sitemap.xml 并在 robots.txt 中声明，帮助搜索引擎和 AI 快速发现全站核心页面。',
      'P0'
    ),
    item(
      'llms_txt',
      'AI 导航摘要 (llms.txt)',
      hasLlms ? 'pass' : 'warn',
      hasLlms ? '已配置' : '未配置（可选）',
      '在根目录补充 llms.txt 列出核心产品与权威页面，方便 AI 快速理解站点重点。',
      'P2'
    ),
    item(
      'x_robots',
      'X-Robots-Tag 响应头',
      /noindex|none/i.test(xRobotsTag) ? 'fail' : 'pass',
      xRobotsTag || '无拦截指令',
      /noindex|none/i.test(xRobotsTag) ? 'HTTP 响应头包含 noindex，会直接阻止搜索引擎与 AI 收录页面。' : '响应头未设置屏蔽索引的指令。',
      'P0'
    ),
  ];

  // 2. AIO 核心结构 (Core)
  const semanticTags = ['<main', '<article', '<section', '<header', '<footer', '<nav'].filter((t) => new RegExp(t, 'i').test(html));
  const tableCount = (html.match(/<table\b/gi) || []).length;
  const listCount = (html.match(/<(?:ul|ol)\b/gi) || []).length;
  const hasOgCore = Boolean(ogTitle && (ogDesc || ogType));
  const hasUpdatedSignal = Boolean(ld.hasDateModified || articleModified || lastModifiedHeader || /<time\b[^>]*datetime=/i.test(html));

  const coreItems = [
    item('schema_faq', 'FAQ 问答标记', hasSchemaType(ld.types, ['FAQPage']) ? 'pass' : 'warn', hasSchemaType(ld.types, ['FAQPage']) ? '已配置' : '缺失', '在常见采购/使用问题区域补充 FAQPage 结构化标记，能大幅提升被 AI 直接摘录回答的概率。', 'P1'),
    item('schema_article', '文章内容标记 (Article)', hasSchemaType(ld.types, ['Article', 'BlogPosting', 'NewsArticle']) ? 'pass' : 'warn', hasSchemaType(ld.types, ['Article', 'BlogPosting', 'NewsArticle']) ? '已配置' : '缺失', '为博客、指南与行业文章添加 Article 结构化标记，让 AI 识别作者、主题与发布时间。', 'P1'),
    item('schema_product', '产品标记 (Product)', hasSchemaType(ld.types, ['Product']) ? 'pass' : 'warn', hasSchemaType(ld.types, ['Product']) ? '已配置' : '缺失', '在产品页面添加 Product 结构化标记，明确型号、参数、品牌与报价信息。', 'P1'),
    item('semantic_html', '语义化页面结构', semanticTags.length >= 4 ? 'pass' : semanticTags.length >= 2 ? 'warn' : 'fail', `命中 ${semanticTags.length}/6 类标签`, '合理使用 main、article、section、header、footer 标签区分正文与导航，减少 AI 提取噪音。', 'P1'),
    item('data_table', '对比/参数表格', tableCount > 0 ? 'pass' : 'warn', tableCount > 0 ? `${tableCount} 个表格` : '无', '用清晰表格展示产品参数、规格或方案对比，AI 更容易精准抽取事实数据。', 'P1'),
    item('structured_list', '结构化要点列表', listCount >= 3 ? 'pass' : listCount > 0 ? 'warn' : 'fail', `${listCount} 组列表`, '多用有序/无序列表呈现核心卖点、步骤与清单，提升内容可读性与引用率。', 'P1'),
    item('open_graph', 'Open Graph 摘要卡片', hasOgCore ? 'pass' : 'fail', hasOgCore ? '完整' : '缺失', '完善 og:title、og:description 等摘要信息，确保分享和 AI 摘要展示准确。', 'P1'),
    item('freshness', '内容更新时间信号', hasUpdatedSignal ? 'pass' : 'warn', hasUpdatedSignal ? '已声明' : '缺失', '在页面和结构化数据中标明最新更新日期，AI 更偏好引用时效性明确的内容。', 'P2'),
  ];

  // 3. SEO 基础 (Basic)
  const h1Matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)];
  const h1Text = h1Matches[0] ? decodeBasicEntities(stripHtml(h1Matches[0][1])) : '';
  const h2Count = (html.match(/<h2\b/gi) || []).length;
  const h3Count = (html.match(/<h3\b/gi) || []).length;
  const hasCanonical = /<link[^>]+rel=["']canonical["'][^>]*>/i.test(html);
  const hasFavicon = /<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/i.test(html);
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const imgsWithAlt = imgTags.filter((tag) => /\balt=["'][^"']+["']/i.test(tag)).length;
  const altRatio = imgTags.length ? Math.round((imgsWithAlt / imgTags.length) * 100) : 100;

  const basicItems = [
    item('title_len', '页面标题 (Title)', titleText.length >= 10 && titleText.length <= 70 ? 'pass' : titleText ? 'warn' : 'fail', titleText ? `${titleText.length} 字符` : '缺失', '标题建议控制在 15–65 个字符内，清晰包含品牌名与核心业务，避免过短或堆砌。', 'P0'),
    item('meta_desc', '页面摘要 (Description)', metaDesc.length >= 40 && metaDesc.length <= 180 ? 'pass' : metaDesc ? 'warn' : 'fail', metaDesc ? `${metaDesc.length} 字符` : '缺失', '补充 60–160 字符的精准描述，一句话说清企业提供什么产品或服务。', 'P1'),
    item('h1_tag', '主标题 (H1)', h1Matches.length === 1 ? 'pass' : h1Matches.length > 1 ? 'warn' : 'fail', `${h1Matches.length} 个`, '每个页面应有且仅有 1 个 H1 主标题，明确当前页面的核心主题。', 'P0'),
    item('h2_h3', '小标题层级 (H2/H3)', h2Count >= 2 ? 'pass' : h2Count + h3Count > 0 ? 'warn' : 'fail', `H2:${h2Count} / H3:${h3Count}`, '使用清晰的 H2/H3 小标题拆分段落，让用户和 AI 一眼看懂页面结构。', 'P1'),
    item('viewport', '移动端适配 (Viewport)', viewport ? 'pass' : 'fail', viewport ? '已适配' : '缺失', '缺少 viewport 声明会影响移动端排版和搜索引擎的移动优先评分。', 'P0'),
    item('canonical', '规范网址 (Canonical)', hasCanonical ? 'pass' : 'warn', hasCanonical ? '已配置' : '缺失', '添加 canonical 规范链接，防止带参数网址造成内容重复分散权重。', 'P1'),
    item('img_alt', '图片文字说明 (Alt)', altRatio >= 85 ? 'pass' : altRatio >= 50 ? 'warn' : 'fail', imgTags.length ? `${altRatio}% (${imgsWithAlt}/${imgTags.length})` : '无图片', '为产品图和示意图补充准确的 alt 说明文字，帮助搜索引擎理解图片内容。', 'P2'),
    item('favicon', '站点图标 (Favicon)', hasFavicon ? 'pass' : 'warn', hasFavicon ? '已配置' : '缺失', '配置清晰的网站图标，提升在浏览器标签页与 AI 引用卡片中的品牌辨识度。', 'P2'),
  ];

  // 4. 结构化数据进阶 (Schema+)
  const schemaItems = [
    item('org_person', '企业/品牌实体 (Organization)', hasSchemaType(ld.types, ['Organization', 'Corporation', 'LocalBusiness', 'Person']) ? 'pass' : 'fail', hasSchemaType(ld.types, ['Organization', 'Corporation', 'LocalBusiness', 'Person']) ? '已配置' : '缺失', '补充 Organization 标记并关联官网、Logo 与社媒主页，帮助 AI 确认你的官方品牌身份。', 'P0'),
    item('website_schema', '站点实体 (WebSite)', hasSchemaType(ld.types, ['WebSite']) ? 'pass' : 'warn', hasSchemaType(ld.types, ['WebSite']) ? '已配置' : '缺失', '在首页补充 WebSite 结构化标记，声明站点名称与官方域名。', 'P1'),
    item('search_action', '站内搜索标记 (SearchAction)', ld.hasSearchAction ? 'pass' : 'warn', ld.hasSearchAction ? '已配置' : '缺失', '在 WebSite 标记中补充 SearchAction，便于搜索引擎理解站内检索能力。', 'P2'),
    item('breadcrumb', '面包屑导航 (BreadcrumbList)', hasSchemaType(ld.types, ['BreadcrumbList']) ? 'pass' : 'warn', hasSchemaType(ld.types, ['BreadcrumbList']) ? '已配置' : '缺失', '添加 BreadcrumbList 标记，让 AI 清楚页面在全站栏目中的层级位置。', 'P2'),
    item('howto', '操作指南标记 (HowTo)', hasSchemaType(ld.types, ['HowTo']) ? 'pass' : 'warn', hasSchemaType(ld.types, ['HowTo']) ? '已配置' : '缺失', '在安装、选型或使用教程类页面补充 HowTo 标记，利于步骤类问题直接引用。', 'P2'),
    item('qapage', '问答社区标记 (QAPage)', hasSchemaType(ld.types, ['QAPage']) ? 'pass' : 'warn', hasSchemaType(ld.types, ['QAPage']) ? '已配置' : '缺失', '若站点包含客户问答或帮助中心，可补充 QAPage 标记提升问答命中率。', 'P2'),
  ];

  // 5. GEO 本地化与实体信任 (Local)
  const htmlLangMatch = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
  const htmlLang = htmlLangMatch ? htmlLangMatch[1].trim() : '';
  const hreflangCount = (html.match(/<link[^>]+hreflang=["'][^"']+["']/gi) || []).length;
  const hasLocalSchema = hasSchemaType(ld.types, ['LocalBusiness', 'Store', 'Factory', 'Organization']) && ld.hasPostalAddress;
  const hasTel = /href=["']tel:/i.test(html);
  const hasMailto = /href=["']mailto:/i.test(html);
  const hasMap = /google\.com\/maps|maps\.googleapis|amap\.com|map\.baidu|openstreetmap/i.test(html);
  const hasNapText =
    /(?:address|地址|总部|location|tel|phone|电话|contact|联系我们)/i.test(plainText) && (hasTel || hasMailto || ld.hasPostalAddress);

  const localItems = [
    item('html_lang', '页面语言声明 (HTML Lang)', htmlLang ? 'pass' : 'fail', htmlLang || '缺失', '在 <html> 标签明确声明语言代码（如 zh-CN 或 en），避免 AI 误判目标市场语种。', 'P0'),
    item('hreflang', '多语言/地区标注 (Hreflang)', hreflangCount > 0 ? 'pass' : 'warn', hreflangCount > 0 ? `${hreflangCount} 组` : '未配置', '面向多国家/多语种客户时，配置 hreflang 防止不同语种页面互相抢流量。', 'P2'),
    item('local_schema', '企业地址标记 (Local/Address)', hasLocalSchema ? 'pass' : 'warn', hasLocalSchema ? '已配置' : '缺失', '在企业结构化数据中补充国家、城市与办公地址，增强实体真实性。', 'P1'),
    item('tel_link', '联系电话入口 (tel:)', hasTel ? 'pass' : 'warn', hasTel ? '已提供' : '无', '在页脚或联系区提供可点击的电话链接，增强客户与 AI 对真实企业的信任度。', 'P2'),
    item('mailto_link', '官方邮箱入口 (mailto:)', hasMailto ? 'pass' : 'warn', hasMailto ? '已提供' : '无', '展示企业域名官方邮箱，有助于建立可验证的品牌联系渠道。', 'P2'),
    item('map_embed', '地理位置 / 地图信息', hasMap ? 'pass' : 'warn', hasMap ? '已嵌入' : '无', '若有线下展厅、工厂或门店，嵌入地图可进一步强化本地实体信号。', 'P2'),
    item('nap_info', '实体联系信息 (NAP)', hasNapText ? 'pass' : 'warn', hasNapText ? '较完整' : '偏弱', '保持全站名称、地址、电话/邮箱（NAP）一致，提升 AI 实体可信度。', 'P1'),
  ];

  // 6. 可抓取性与渲染 (Crawl)
  const isHttpOk = statusCode >= 200 && statusCode < 300;
  const isHtmlType = /text\/html/i.test(contentType);
  const hasNoindex = /noindex/i.test(metaRobots) || /noindex/i.test(xRobotsTag);
  const looksSpaEmpty = isHttpOk && effectiveWords < 80 && /id=["'](?:root|app|__next|__nuxt)["']/i.test(html);
  const looksSoft404 = isHttpOk && /page not found|404 not found|页面不存在|找不到页面/i.test(titleText + ' ' + h1Text);
  const redirectedHost = (() => {
    try {
      return new URL(finalUrl).hostname !== new URL(probe.homepage).hostname;
    } catch {
      return false;
    }
  })();

  const crawlItems = [
    item('http_status', 'HTTP 访问状态码', isHttpOk ? 'pass' : 'fail', statusCode ? `HTTP ${statusCode}` : '无法连接', '确保核心页面稳定返回 HTTP 200，避免 4xx/5xx 导致抓取中断。', 'P0'),
    item('final_url', '最终落点网址', redirectedHost ? 'warn' : 'pass', redirectedHost ? `跳转至 ${finalUrl}` : '直达无跨站跳转', '避免不必要的多次重定向或跨域名跳转，确保 AI 引用链接与官网一致。', 'P1'),
    item('content_type', '网页内容类型', isHtmlType ? 'pass' : 'fail', contentType.split(';')[0] || '未知', '正文页面应返回 text/html 类型，否则爬虫无法正常解析页面内容。', 'P0'),
    item('meta_robots', 'Meta Robots 索引指令', hasNoindex ? 'fail' : 'pass', metaRobots || '默认允许索引', '检查页面是否误加了 noindex / nofollow，防止核心页面被搜索引擎排除。', 'P0'),
    item('js_render', '首屏 HTML 正文直出', looksSpaEmpty ? 'fail' : effectiveWords >= 150 ? 'pass' : 'warn', looksSpaEmpty ? `疑似纯 JS 渲染 (${effectiveWords} 词)` : `原始正文 ${effectiveWords} 词`, looksSpaEmpty ? '原始 HTML 正文极少，很多 AI 爬虫不执行复杂前端 JS，建议改用服务端渲染或静态直出。' : '核心正文直接在 HTML 中输出，AI 爬虫无需执行复杂脚本即可完整读取。', 'P0'),
    item('soft_404', '软 404 异常检测', looksSoft404 ? 'fail' : 'pass', looksSoft404 ? '疑似软 404' : '正常', '避免页面返回 200 状态码但正文显示“找不到页面”。', 'P1'),
  ];

  // 7. 内容可引用性 (Cite)
  const hasSummarySection = /(?:摘要|结论|核心要点|总结|概览|summary|key takeaways|tl;dr|overview)/i.test(plainText);
  const hasDefinitionPattern = /(?:是什么|是指|定义为|\bis a\b|\bis an\b|\brefers to\b|\bmeans\b)/i.test(plainText);
  const hasStepPattern = /(?:步骤|第一步|流程|方法|step\s*1|how to|guide)/i.test(plainText);
  const hasFaqTextPattern = /(?:常见问题|faq|q\s*[:：]|问\s*[:：]|？|\?)/i.test(plainText) && (html.match(/<h[23][^>]*>[^<]*[?？][^<]*<\/h[23]>/gi) || []).length > 0;
  const numericFactCount = (
    plainText.match(/(?:[$¥€£]\s*\d[\d,.]*|\b\d+(?:\.\d+)?\s*(?:%|年|小时|天|万|亿|元|美元|款|项|mm|cm|kg|kw|ms|s|pcs|days|hours|years|ISO|CE|UL|MOQ)\b)/gi) || []
  ).length;

  const citeItems = [
    item('bluf_summary', '开头结论 / 要点摘要', hasSummarySection ? 'pass' : 'warn', hasSummarySection ? '已具备' : '较弱', '在页面顶部用 2–3 句话直接给出核心结论或产品定位，方便 AI 第一时间摘录。', 'P1'),
    item('definition_style', '清晰定义句式', hasDefinitionPattern ? 'pass' : 'warn', hasDefinitionPattern ? '已识别' : '缺失', '使用“XX 是什么、适合谁、解决什么问题”的清晰陈述句，降低 AI 理解门槛。', 'P1'),
    item('step_content', '步骤 / 指南化表达', hasStepPattern ? 'pass' : 'warn', hasStepPattern ? '已识别' : '缺失', '将采购流程、使用方法或方案选型写成清晰的步骤，更易命中操作类提问。', 'P2'),
    item('faq_pattern', '问答式小标题 (FAQ)', hasFaqTextPattern ? 'pass' : 'warn', hasFaqTextPattern ? '已识别' : '缺失', '用客户真实会问的问题作为 H2/H3 小标题，并在下方紧跟简明答案。', 'P1'),
    item('quantified_facts', '量化数据与参数密度', numericFactCount >= 4 ? 'pass' : numericFactCount >= 1 ? 'warn' : 'fail', `检测到 ${numericFactCount} 处量化指标`, '多用具体数字、周期、规格、认证标准替代“行业领先”等空泛形容词，AI 更愿意引用事实。', 'P1'),
    item('content_depth', '正文信息丰度', effectiveWords >= 400 ? 'pass' : effectiveWords >= 150 ? 'warn' : 'fail', `约 ${effectiveWords} 词/字`, '核心落地页建议保留充足的专业介绍与事实内容（建议 400 词以上），避免只有几张图片。', 'P1'),
  ];

  // 8. 社交与展示 (Social)
  const hasAppleIcon = /<link[^>]+rel=["']apple-touch-icon["']/i.test(html);
  const socialItems = [
    item('og_image', '分享封面图 (og:image)', ogImage ? 'pass' : 'warn', ogImage ? '已配置' : '缺失', '配置清晰的品牌/产品分享封面图，提升链接在社交与 AI 卡片中的点击率。', 'P2'),
    item('og_desc', '分享摘要 (og:description)', ogDesc ? 'pass' : 'warn', ogDesc ? '已配置' : '缺失', '补充 og:description 摘要文案，控制外部平台抓取展示的介绍内容。', 'P2'),
    item('twitter_card', 'Twitter 卡片类型', twitterCard ? 'pass' : 'warn', twitterCard || '缺失', '添加 twitter:card（推荐 summary_large_image），优化海外社媒传播展示。', 'P2'),
    item('twitter_image', 'Twitter 封面图', twitterImage || ogImage ? 'pass' : 'warn', twitterImage ? '已配置' : ogImage ? '复用 og:image' : '缺失', '配置独立的 twitter:image 或复用高质量 og:image。', 'P2'),
    item('theme_color', '浏览器主题色', themeColor ? 'pass' : 'warn', themeColor || '缺失', '设置 theme-color 保持移动端浏览器顶栏与品牌色一致。', 'P2'),
    item('app_icon', '移动端桌面图标', hasAppleIcon || hasFavicon ? 'pass' : 'warn', hasAppleIcon ? '已配置' : hasFavicon ? '仅基础图标' : '缺失', '补充 apple-touch-icon 图标，提升移动设备收藏体验。', 'P2'),
  ];

  // 9. 性能与安全 (Perf)
  const isHttps = /^https:\/\//i.test(finalUrl || probe.homepage);
  const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
  const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const headHtml = headMatch ? headMatch[1] : '';
  const blockingScripts = (headHtml.match(/<script\b[^>]+src=["'][^"']+["'][^>]*>/gi) || []).filter(
    (s) => !/\b(?:async|defer)\b/i.test(s) && !/type=["']module["']/i.test(s)
  ).length;
  const hasPreconnect = /<link[^>]+rel=["'](?:preconnect|dns-prefetch)["']/i.test(html);
  const hasPreload = /<link[^>]+rel=["']preload["']/i.test(html);
  const hasMixedContent = isHttps && /(?:src|href)=["']http:\/\/(?!www\.w3\.org)/i.test(html);

  const perfItems = [
    item('https', 'HTTPS 安全加密', isHttps ? 'pass' : 'fail', isHttps ? '已启用 HTTPS' : '未加密 HTTP', '全站强制使用 HTTPS 是搜索引擎和 AI 信任的基本门槛。', 'P0'),
    item('ttfb', '服务器响应速度 (TTFB)', ttfbMs > 0 && ttfbMs <= 800 ? 'pass' : ttfbMs <= 1800 ? 'warn' : 'fail', ttfbMs ? `${ttfbMs} ms` : '未知', '服务器首字节响应建议控制在 800ms 以内，过慢会导致 AI 实时抓取超时放弃。', 'P1'),
    item('script_count', '页面脚本数量', scriptTags.length <= 15 ? 'pass' : scriptTags.length <= 30 ? 'warn' : 'fail', `${scriptTags.length} 个脚本`, '精简冗余第三方脚本，减少页面加载开销。', 'P2'),
    item('blocking_scripts', '阻塞渲染脚本', blockingScripts === 0 ? 'pass' : blockingScripts <= 2 ? 'warn' : 'fail', `${blockingScripts} 个`, '为头部外部脚本添加 defer 或 async，避免拖慢页面首屏打开速度。', 'P1'),
    item('preconnect', '关键域名预连接 (Preconnect)', hasPreconnect ? 'pass' : 'warn', hasPreconnect ? '已配置' : '无', '为字体、CDN 等外部静态域名添加 preconnect 加速握手。', 'P2'),
    item('preload', '关键资源预加载 (Preload)', hasPreload ? 'pass' : 'warn', hasPreload ? '已配置' : '无', '对首屏关键字体或主图使用 preload 提升打开体验。', 'P2'),
    item('mixed_content', '安全混合内容检查', !hasMixedContent ? 'pass' : 'fail', hasMixedContent ? '发现 HTTP 资源' : '无混合内容', 'HTTPS 页面中不要引用不安全的 http:// 图片或脚本链接。', 'P0'),
  ];

  const categories = [
    buildCategory('access', 'AI 访问性', 'Access', 15, accessItems),
    buildCategory('core', 'AIO 核心结构', 'Core', 15, coreItems),
    buildCategory('basic', 'SEO 基础', 'Basic', 12, basicItems),
    buildCategory('schema', '结构化数据', 'Schema+', 12, schemaItems),
    buildCategory('local', 'GEO 本地化', 'Local', 8, localItems),
    buildCategory('crawl', '可抓取性', 'Crawl', 12, crawlItems),
    buildCategory('cite', '内容可引用性', 'Cite', 12, citeItems),
    buildCategory('social', '社交与展示', 'Social', 6, socialItems),
    buildCategory('perf', '性能与安全', 'Perf', 8, perfItems),
  ];

  const totalWeight = categories.reduce((s, c) => s + c.weight, 0);
  const totalScore = Math.round(categories.reduce((s, c) => s + c.score * c.weight, 0) / Math.max(1, totalWeight));

  const grade =
    totalScore >= 85
      ? { code: 'A', label: '优秀', tone: 'ok', verdict: '网站已具备很强的 AI 搜索抓取与引用基础，建议持续扩充高质量专题内容与外部权威提及。' }
      : totalScore >= 70
        ? { code: 'B', label: '良好', tone: 'info', verdict: '网站整体基础不错，补齐关键结构化数据与可引用内容后，AI 推荐与引用率将明显提升。' }
        : totalScore >= 50
          ? { code: 'C', label: '待提升', tone: 'warn', verdict: '网站存在多项影响 AI 理解与引用的短板，建议优先按下方“紧急处理”清单逐项修复。' }
          : { code: 'D', label: '亟需优化', tone: 'danger', verdict: '网站在抓取访问、结构化标记或正文可读性上存在明显阻碍，极易被 AI 搜索忽视，请优先修复核心阻塞项。' };

  const catMap = Object.fromEntries(categories.map((c) => [c.key, c.score]));
  const funnel = [
    { key: 'reach', label: '抓取可达', score: Math.round((catMap.access + catMap.crawl) / 2), desc: 'AI 爬虫能否顺利进来并读到正文' },
    { key: 'entity', label: '实体理解', score: Math.round((catMap.schema + catMap.local) / 2), desc: 'AI 能否准确认出你是谁、在哪、卖什么' },
    { key: 'answer', label: '答案表达', score: Math.round((catMap.core + catMap.cite) / 2), desc: '内容是否结构清晰、有数据、好摘录' },
    { key: 'trust', label: '体验与信任', score: Math.round((catMap.basic + catMap.perf + catMap.social) / 3), desc: '安全、速度、基础规范与品牌展示' },
    { key: 'ready', label: 'AI 引用就绪', score: totalScore, desc: '综合被 ChatGPT/Perplexity/Google AI 引用的准备度' },
  ];

  const sortedCats = [...categories].sort((a, b) => b.score - a.score);
  const strengths = sortedCats
    .filter((c) => c.score >= 65)
    .slice(0, 3)
    .map((c) => `${c.name}表现较好（${c.score} 分），${c.passCount}/${c.items.length} 项检测达标`);

  const gaps = [...categories]
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((c) => `${c.name}得分偏低（${c.score} 分），有 ${c.failCount + c.warnCount} 项待改进`);

  const linkStats = analyzePageLinks(html, finalUrl || probe.homepage);
  const readingMinutes = Math.max(1, Math.round(effectiveWords / 350));

  const risks = categories
    .flatMap((c) =>
      c.items
        .filter((i) => i.status !== 'pass')
        .map((i) => ({
          key: `${c.key}_${i.key}`,
          category: c.name,
          name: i.label,
          score: i.score,
          value: i.value,
          level: i.status === 'fail' ? 'high' : 'medium',
          topIssue: i.tip,
        }))
    )
    .sort((a, b) => a.score - b.score)
    .slice(0, 6);

  const recommendedSchemaCatalog = [
    { type: 'Organization', desc: '声明企业或品牌官方身份、Logo 与官网关系' },
    { type: 'WebSite', desc: '声明网站实体与站内搜索入口' },
    { type: 'FAQPage', desc: '将常见问答结构化，显著提升 AI 答案直采率' },
    { type: 'Article', desc: '标注行业指南与文章作者、主题及更新时间' },
    { type: 'Product', desc: '标注核心产品型号、参数、价格与品牌归属' },
    { type: 'BreadcrumbList', desc: '向搜索引擎清晰表达站内层级路径' },
  ];
  const missingSchemas = recommendedSchemaCatalog.filter((s) => !hasSchemaType(ld.types, [s.type]));
  const metaMissing = [
    !titleText && 'Title',
    !metaDesc && 'Meta Description',
    !ogTitle && 'og:title',
    !ogDesc && 'og:description',
    !ogImage && 'og:image',
    !twitterCard && 'twitter:card',
  ].filter(Boolean);

  const linkTrustScore = Math.min(
    100,
    Math.round(
      (linkStats.internalLinks >= 5 ? 35 : linkStats.internalLinks * 6) +
        (linkStats.externalLinks >= 2 ? 25 : linkStats.externalLinks * 10) +
        (linkStats.authorityLinks >= 1 ? 20 : 0) +
        (linkStats.socialLinks >= 1 ? 20 : 0)
    )
  );

  const coreMetrics = [
    {
      key: 'schema_integrity',
      label: 'Schema.org 标签完整性',
      score: Math.round((catMap.schema * 0.6 + catMap.core * 0.4)),
      detail: ld.types.length
        ? `已识别 ${ld.types.length} 类标记${missingSchemas.length ? `，建议补充 ${missingSchemas.slice(0, 2).map((s) => s.type).join(' / ')}` : '，覆盖完整'}`
        : '尚未检测到 JSON-LD 结构化标记',
    },
    {
      key: 'content_structure',
      label: '内容结构化程度',
      score: Math.round((catMap.core * 0.5 + catMap.cite * 0.5)),
      detail: `检测到 ${h1Matches.length} 个 H1、${h2Count} 个 H2，正文约 ${effectiveWords} 字（阅读 ${readingMinutes} 分钟）`,
    },
    {
      key: 'meta_og',
      label: 'Meta / Open Graph 标签',
      score: Math.round((catMap.basic * 0.6 + catMap.social * 0.4)),
      detail: metaMissing.length ? `待补充 ${metaMissing.slice(0, 3).join('、')} 等字段` : '标题、摘要与社交预览元信息完整',
    },
    {
      key: 'authority_links',
      label: '站内外链接与权威信号',
      score: linkTrustScore,
      detail: `内链 ${linkStats.internalLinks} 个 · 外链 ${linkStats.externalLinks} 个 · 权威源 ${linkStats.authorityLinks} 个 · 社交源 ${linkStats.socialLinks} 个`,
    },
  ];

  const priorityOrder = { P0: 0, P1: 1, P2: 2 };
  const statusOrder = { fail: 0, warn: 1, pass: 2 };
  const recommendations = categories
    .flatMap((c) =>
      c.items
        .filter((i) => i.status !== 'pass')
        .map((i) => ({
          priority: i.status === 'fail' && i.priority === 'P0' ? 'P0' : i.status === 'fail' ? 'P1' : i.priority,
          category: c.name,
          categoryKey: c.key,
          itemKey: i.key,
          title: `${i.label}（当前：${i.value}）`,
          action: i.tip,
          status: i.status,
        }))
    )
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || statusOrder[a.status] - statusOrder[b.status])
    .slice(0, 15);

  const p0Items = recommendations.filter((r) => r.priority === 'P0');
  const p1Items = recommendations.filter((r) => r.priority === 'P1');
  const roadmap = [
    {
      phase: 'P0',
      title: p0Items.length ? '紧急阻断项修复' : '结构化实体补齐',
      summary: p0Items.length
        ? `优先处理 ${p0Items.slice(0, 2).map((r) => r.category).join('、')} 中的核心阻塞项，确保爬虫顺利抓取与解析。`
        : `补充 ${missingSchemas.slice(0, 2).map((s) => s.type).join(' + ') || '核心 Schema'} 标记，让 AI 更准确理解品牌与页面实体。`,
      target: '达成标准：AI 访问性与可抓取性稳定在 90 分以上',
    },
    {
      phase: 'P1',
      title: '高价值内容与摘要改造',
      summary: p1Items.length
        ? `针对 ${p1Items.slice(0, 2).map((r) => r.title.split('（')[0]).join('、')} 进行整改，强化首屏结论、量化参数与对比表格。`
        : '围绕核心商业词扩充问答型指南、对比表与真实参数案例。',
      target: '达成标准：AIO 核心结构与内容可引用性达到 85 分以上',
    },
    {
      phase: 'P2',
      title: '外部背书与体验加固',
      summary: '完善分享封面图、权威来源引用、站内专题互链与服务器首字节速度，持续拉高 AI 引用信任度。',
      target: '达成标准：综合 GEO 评分稳定在 85+ 优秀区间',
    },
  ];

  const priorityAction = recommendations[0]
    ? `优先处理「${recommendations[0].category}」：${recommendations[0].action}`
    : '各项基础检测已达标，建议前往「AI 效果监测」持续追踪真实提问引用率。';

  return {
    totalScore,
    grade,
    priorityAction,
    strengths: strengths.length ? strengths : ['网站已可连通访问，建议优先补齐下方核心优化项以快速提分。'],
    gaps,
    coreMetrics,
    funnel,
    risks,
    schemaAudit: {
      detected: ld.types,
      missing: missingSchemas,
    },
    roadmap,
    categories,
    recommendations,
    botMatrix: robotsEval.botMatrix,
    evidence: {
      targetUrl: probe.homepage,
      finalUrl,
      statusCode,
      ttfbMs,
      htmlSizeKb: Number((Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)),
      effectiveWords,
      readingMinutes,
      h1Count: h1Matches.length,
      h2Count,
      title: titleText,
      description: metaDesc,
      h1: h1Text,
      htmlLang,
      schemaTypes: ld.types,
      missingSchemaCount: missingSchemas.length,
      metaMissing,
      robotsFound: hasRobots,
      sitemapFound: hasSitemapXml,
      llmsFound: hasLlms,
      ogImage,
      imgCount: imgTags.length,
      tableCount,
      listCount,
      ...linkStats,
    },
  };
}
