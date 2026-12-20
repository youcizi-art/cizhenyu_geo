/**
 * AEO 诊断页（保留入口，能力重构中）。
 * 原「多页 AI 可读性审计」已并入「基础诊断」站内技术体检；
 * 本页下一期将评估品牌相关问题在各 AI 中的真实回答表现。
 */
export function SiteCheckPage() {
  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">AEO 诊断</h1>
          <p className="gf-page-desc">
            评估品牌相关问题在 ChatGPT、Perplexity、Gemini 等 AI 中的真实出现、推荐与引用表现（下一期）。
          </p>
        </div>
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>本期说明</h3>
        <p style={{ margin: '0 0 12px', color: 'var(--text-sub)', lineHeight: 1.65 }}>
          原 AEO 页中的站点抓取、robots / WAF、JS 可读性、Schema、sitemap / llms 等<strong>站内技术能力</strong>
          已统一并入「基础诊断」，请在基础诊断中执行站点体检。
        </p>
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.65 }}>
          本页将重构为：围绕品牌问题库，实测各 AI 通道的回答质量、品牌提及与官网引用——这与站内技术体检不同，属于答案侧可见度评估。
        </p>
      </div>

      <div className="gf-card">
        <h3 style={{ marginTop: 0 }}>下一期规划</h3>
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-sub)', fontSize: 13, lineHeight: 1.75 }}>
          <li>按品牌问题在多 AI 中的真实回答做抽样评估</li>
          <li>统计提及率、推荐率、官网引用与竞品对比</li>
          <li>输出可执行的答案侧优化建议</li>
          <li>SEO 外链、权重、关键词排名等站外权威能力同期规划，不在本页冒充已完成</li>
        </ul>
      </div>
    </div>
  );
}
