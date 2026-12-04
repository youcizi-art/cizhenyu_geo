/**
 * 确定性 AI 内容质量门禁（Quality Gate）
 * 从 BLUF 结论前置、参数对比表、FAQ 覆盖、JSON-LD 合法性与外贸广告合规/防幻觉 5 个维度计算 0-100 质量得分。
 */

const FORBIDDEN_HYPE_PHRASES = [
  '100% guaranteed',
  '#1 in the world',
  'number one in the world',
  'zero defect forever',
  'cheapest in china',
  'best in the universe',
  'no risk at all',
];

const STRICT_CERT_KEYWORDS = [
  'FDA',
  'UL',
  'IATF 16949',
  'ISO 13485',
  'AS9100',
  'CE',
  'RoHS',
  'REACH',
];

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

/**
 * 对单篇 GEO 夺位内容草稿执行门禁打分，返回 { score, passed, checks, warnings }
 * options.kbHitCount / kbEvidencePreview：成文时注入的 CRM 知识证据元数据
 */
export function evaluateContentQualityGate(draft, profile = {}, options = {}) {
  const checks = [];
  const warnings = [];
  const kbHitCount = Number(
    options.kbHitCount ?? draft?.kbHitCount ?? draft?.gateReport?.kbHitCount ?? 0,
  );
  const kbEvidencePreview = String(
    options.kbEvidencePreview ??
      draft?.kbEvidencePreview ??
      draft?.gateReport?.kbEvidencePreview ??
      '',
  ).trim();
  const kbError = String(options.kbError ?? draft?.gateReport?.kbError ?? '').trim();
  const factCount = Array.isArray(profile?.verifiedFacts) ? profile.verifiedFacts.filter(Boolean).length : 0;

  // 1. BLUF 结论前置核查 (25 分)
  const blufWords = countWords(draft?.blufSummary);
  let blufScore = 0;
  if (blufWords >= 40 && blufWords <= 120) {
    blufScore = 25;
  } else if (blufWords >= 20) {
    blufScore = 15;
  }
  checks.push({
    key: 'bluf_summary',
    label: '首屏开门见山结论块（BLUF 40–120 词）',
    score: blufScore,
    maxScore: 25,
    passed: blufScore >= 20,
    detail: `当前摘要词数：${blufWords} 词。${blufScore === 25 ? '符合 AI 直接摘录最佳长度区间。' : '建议控制在 40–120 个英文单词，首句直接给出选型判断标准。'}`,
  });

  // 2. Markdown 结构化对比表核查 (20 分)
  const body = String(draft?.bodyMarkdown || '');
  const hasTable = /\|[^\n]+\|\r?\n\|[\s:-]+\|/.test(body);
  const h2Count = (body.match(/^##\s+/gm) || []).length;
  const structScore = (hasTable ? 14 : 0) + (h2Count >= 2 ? 6 : h2Count * 3);
  checks.push({
    key: 'markdown_table',
    label: '结构化参数/方案对比表与章节层级',
    score: structScore,
    maxScore: 20,
    passed: hasTable && h2Count >= 2,
    detail: `${hasTable ? '包含 Markdown 对比表格' : '缺少 Markdown 参数对比表（带 | --- | 表头）'}，包含 ${h2Count} 个二级章节标题。`,
  });

  // 3. 海外采购 FAQ 覆盖度 (20 分)
  const faqList = Array.isArray(draft?.faq)
    ? draft.faq.filter((item) => String(item?.question || '').trim() && countWords(item?.answer) >= 10)
    : [];
  const faqScore = faqList.length >= 3 ? 20 : faqList.length * 6;
  checks.push({
    key: 'faq_coverage',
    label: '高意图采购问答对（≥3 组有效 FAQ）',
    score: faqScore,
    maxScore: 20,
    passed: faqList.length >= 3,
    detail: `有效问答对数量：${faqList.length} 组。`,
  });

  // 4. JSON-LD 语法合法性 (15 分)
  let jsonLdScore = 0;
  let jsonLdDetail = '未提供 JSON-LD';
  const rawLd = String(draft?.jsonLd || '').trim();
  if (rawLd) {
    try {
      const parsed = JSON.parse(rawLd);
      if (parsed && typeof parsed === 'object' && parsed['@context']) {
        jsonLdScore = 15;
        jsonLdDetail = 'JSON-LD 语法合法且包含标准 @context。';
      } else {
        jsonLdScore = 8;
        jsonLdDetail = 'JSON 可解析，但缺少 "@context": "https://schema.org"。';
      }
    } catch (err) {
      jsonLdScore = 0;
      jsonLdDetail = `JSON-LD 语法错误：${String(err?.message || err)}`;
      warnings.push('JSON-LD 语法无法解析，发布前请修正或重新生成。');
    }
  }
  checks.push({
    key: 'json_ld',
    label: '内嵌 Schema JSON-LD 语法校验',
    score: jsonLdScore,
    maxScore: 15,
    passed: jsonLdScore === 15,
    detail: jsonLdDetail,
  });

  // 5. 外贸合规禁词与企业认证事实一致性核查 (20 分)
  const fullText = `${draft?.title || ''} ${draft?.blufSummary || ''} ${body}`.toLowerCase();
  const hitHype = FORBIDDEN_HYPE_PHRASES.filter((p) => fullText.includes(p));

  const ownedCertsUpper = (Array.isArray(profile?.certifications) ? profile.certifications : [])
    .map((c) => String(c).toUpperCase());
  const unverifiedCerts = [];
  for (const cert of STRICT_CERT_KEYWORDS) {
    const re = new RegExp(`\\b${cert.replace(/\s+/g, '\\s*')}\\b`, 'i');
    if (re.test(`${draft?.blufSummary || ''}\n${body}`)) {
      const isOwned = ownedCertsUpper.some((owned) => owned.includes(cert.toUpperCase()));
      if (!isOwned) unverifiedCerts.push(cert);
    }
  }

  let complianceScore = 20;
  if (hitHype.length > 0) {
    complianceScore -= 12;
    warnings.push(`检测到夸张违规词：${hitHype.join(', ')}，会降低 AI 引擎信任度并引发海外合规风险。`);
  }
  if (unverifiedCerts.length > 0) {
    complianceScore -= Math.min(8, unverifiedCerts.length * 4);
    warnings.push(
      `文中提及了尚未登记在「企业可信事实卡」中的认证词：${unverifiedCerts.join(', ')}，请核实是否为行业泛指，切勿冒用证书。`
    );
  }
  complianceScore = Math.max(0, complianceScore);

  checks.push({
    key: 'fact_compliance',
    label: '反幻觉认证核验与外贸广告合规检查',
    score: complianceScore,
    maxScore: 20,
    passed: hitHype.length === 0,
    detail:
      hitHype.length === 0 && unverifiedCerts.length === 0
        ? '未发现绝对化夸张违规词，所涉资质与企业事实档案一致。'
        : `违规夸大词 ${hitHype.length} 处；待人工复核认证词 ${unverifiedCerts.length} 处。`,
  });

  // 6. 知识证据注入核查（不计分，但参与发布闸门）
  const hasKbEvidence = kbHitCount > 0 && kbEvidencePreview.length > 0;
  const hasProfileFacts = factCount > 0;
  const evidenceOk = hasKbEvidence || hasProfileFacts;
  if (!hasKbEvidence) {
    warnings.push(
      kbError
        ? `CRM 知识检索失败：${kbError}；请先修复知识库连接或补充可核验事实。`
        : hasProfileFacts
          ? '未命中 CRM 知识切片，已回退企业事实卡；建议补齐知识库后再发布。'
          : '缺少 CRM 知识证据与企业事实卡，发布闸门将拦截。',
    );
  }
  checks.push({
    key: 'kb_evidence',
    label: '知识库证据注入（成文真源）',
    score: 0,
    maxScore: 0,
    passed: evidenceOk,
    detail: hasKbEvidence
      ? `已注入 ${kbHitCount} 条 CRM 知识证据。`
      : hasProfileFacts
        ? `CRM 未命中；使用 ${factCount} 条企业事实卡作为证据底线。`
        : '无 CRM 证据且无企业事实卡，禁止发布。',
  });

  const score = checks.reduce((sum, item) => sum + item.score, 0);
  return {
    score,
    passed: score >= 70 && hitHype.length === 0 && evidenceOk,
    checks,
    warnings,
    kbHitCount,
    kbEvidencePreview: kbEvidencePreview.slice(0, 400),
    kbError,
  };
}
