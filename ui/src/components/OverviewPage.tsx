import type { CitationOpportunity, KeywordPoolSummary, TabKey, WorkspaceSnapshot } from '../types/geo';

interface OverviewPageProps {
  workspace: WorkspaceSnapshot;
  keywordPool?: KeywordPoolSummary | null;
  busyAction: string;
  onNavigate: (tab: TabKey) => void;
  onRefresh: () => void;
  onRunVisibility: () => void;
  onFanoutQuick: () => void;
  onWriteForOpportunity: (opp: CitationOpportunity) => void;
  onRefreshSeo: () => void;
  onImportGscPrompts: () => void;
  onEnsureKeywordPool: (forceRefresh?: boolean) => void;
}

const SUB_TABS: Array<{ key: TabKey; dot: string; label: string }> = [
  { key: 'overview', dot: '#2563eb', label: '数据总览' },
  { key: 'tracking', dot: '#7c3aed', label: 'AI 可见性' },
  { key: 'content', dot: '#059669', label: '内容任务' },
  { key: 'questions', dot: '#0891b2', label: '客户问题' },
  { key: 'knowledge', dot: '#0f766e', label: '知识库' },
  { key: 'sitecheck', dot: '#d97706', label: '网站体检' },
  { key: 'brand', dot: '#64748b', label: '连接与资料' },
];

/**
 * 数据中心总览页（参照 GEOFlow：5 张 KPI 卡 + 智能下一步引导横幅 + 2x2 专题卡片）
 */
export function OverviewPage({
  workspace,
  keywordPool,
  busyAction,
  onNavigate,
  onRefresh,
  onRunVisibility,
  onFanoutQuick,
  onWriteForOpportunity,
  onRefreshSeo,
  onImportGscPrompts,
  onEnsureKeywordPool,
}: OverviewPageProps) {
  const { profile, prompts, runs, drafts, latestAudit, insights, seo } = workspace;
  const latestRun = runs[0];
  const mentionRate = latestRun ? latestRun.mentionRate : 0;
  const publishedCount = drafts.filter((d) => d.status === 'published').length;
  const readyToPublishCount = drafts.filter((d) => d.status !== 'published' && d.gateScore >= 70).length;
  const oppCount = insights.opportunities.length;
  const auditScore = latestAudit ? latestAudit.totalScore : 0;
  const passedChecks = latestAudit ? latestAudit.dimensions.filter((d) => d.status === 'pass').length : 0;
  const failedChecks = latestAudit ? latestAudit.dimensions.filter((d) => d.status !== 'pass').length : 0;
  const hasKeywordPool = Boolean(keywordPool?.found);

  // 根据当前项目实际进度，自动算出唯一最关键的下一步引导（零学习成本）
  let guideTitle = '一切运转良好，可以定期复查 AI 推荐排名';
  let guideDesc = '建议每隔 3–7 天重新检测一次客户问题，观察发布文章后的推荐率提升。';
  let guideBtnLabel = '立即检测';
  let guideAction = onRunVisibility;

  if (!profile.brandName || !profile.siteUrl) {
    guideTitle = '第一步：先完善您的品牌与产品资料';
    guideDesc = '填好公司名、官网和主营产品后，AI 才能帮您想出客户常问问题并撰写不胡编乱造的文章。';
    guideBtnLabel = '去填资料 →';
    guideAction = () => onNavigate('brand');
  } else if (!hasKeywordPool) {
    guideTitle = '第二步：先为当前项目准备关键词库';
    guideDesc =
      '将代跑底层「关键词池建设」业务模型（或读取已有工件）。有词库后，提问裂变与内容计划更不容易跑偏。';
    guideBtnLabel = busyAction === 'keywordPool' ? '正在获取…' : '获取关键词库 →';
    guideAction = () => onEnsureKeywordPool(false);
  } else if (prompts.length === 0) {
    guideTitle = '第三步：还没有添加海外客户常问的问题';
    guideDesc = '可基于项目关键词库，按采购、工程师、批发商视角一键生成常问问题。';
    guideBtnLabel = busyAction === 'fanout' ? '正在生成…' : '一键生成问题 →';
    guideAction = onFanoutQuick;
  } else if (!latestRun) {
    guideTitle = '第四步：查一查 AI 现在有没有推荐您';
    guideDesc = `已准备好 ${prompts.length} 个客户问题，点击右侧按钮立即检测 AI 回答里是否出现您的品牌。`;
    guideBtnLabel = busyAction === 'visibilityRun' ? '正在检测…' : '立即检测 →';
    guideAction = onRunVisibility;
  } else if (oppCount > 0 && drafts.length === 0) {
    guideTitle = `发现 ${oppCount} 个客户问题目前没推荐您（或被同行占了位置）`;
    guideDesc = '针对这些问题直接生成专业英文文章发到官网，能最快提升被 AI 推荐的概率。';
    guideBtnLabel = '一键写首篇文章 →';
    guideAction = () => onWriteForOpportunity(insights.opportunities[0]);
  } else if (readyToPublishCount > 0) {
    guideTitle = `有 ${readyToPublishCount} 篇文章已通过发布前质检，等待发布到官网`;
    guideDesc = '确认内容无误后一键推送到官网后台，系统会在 7 天后自动帮您复查推荐效果。';
    guideBtnLabel = '去发布 →';
    guideAction = () => onNavigate('content');
  }

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">SEO·GEO 总览</h1>
          <p className="gf-page-desc">
            「{profile.projectName || profile.brandName || '当前项目'}」站上增长：AI 可见性、内容发布与网站体检同台运营；一篇内容同时服务 SEO 与 GEO。
          </p>
        </div>
        <button type="button" className="gf-btn" onClick={onRefresh} disabled={Boolean(busyAction)}>
          ↻ 刷新
        </button>
      </div>

      <div className="gf-subtabs">
        {SUB_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`gf-subtab ${t.key === 'overview' ? 'active' : ''}`}
            onClick={() => onNavigate(t.key)}
          >
            <span className="gf-dot" style={{ background: t.dot }} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* 5 张清爽 KPI 指标卡 */}
      <div className="gf-kpi-row">
        <div className="gf-kpi-card" onClick={() => onNavigate('tracking')}>
          <div className="gf-kpi-top">
            <span>AI 品牌推荐率</span>
            <span style={{ color: '#7c3aed' }}>✦</span>
          </div>
          <div className="gf-kpi-num">{latestRun ? `${mentionRate}%` : '0%'}</div>
          <div className="gf-kpi-foot">{latestRun ? `最新一轮检测` : '尚未检测'}</div>
        </div>

        <div className="gf-kpi-card" onClick={() => onNavigate('content')}>
          <div className="gf-kpi-top">
            <span>已发布文章</span>
            <span style={{ color: '#059669' }}>➤</span>
          </div>
          <div className="gf-kpi-num">{publishedCount}</div>
          <div className="gf-kpi-foot">共 {drafts.length} 篇内容</div>
        </div>

        <div className="gf-kpi-card" onClick={() => onNavigate('questions')}>
          <div className="gf-kpi-top">
            <span>监测客户问题</span>
            <span style={{ color: '#2563eb', fontWeight: 600 }}>问</span>
          </div>
          <div className="gf-kpi-num">{prompts.length}</div>
          <div className="gf-kpi-foot">覆盖 {profile.targetCountries.length || 1} 个国家</div>
        </div>

        <div className="gf-kpi-card highlight" onClick={() => onNavigate('tracking')}>
          <div className="gf-kpi-top">
            <span>待抢占空白问题</span>
            <span style={{ color: '#059669' }}>✓</span>
          </div>
          <div className="gf-kpi-num">{oppCount}</div>
          <div className="gf-kpi-foot">同行有曝光但我方缺席</div>
        </div>

        <div className="gf-kpi-card" onClick={() => onNavigate('sitecheck')}>
          <div className="gf-kpi-top">
            <span>网站体检得分</span>
            <span style={{ color: '#d97706' }}>🛡️</span>
          </div>
          <div className="gf-kpi-num">{latestAudit ? auditScore : '--'}</div>
          <div className="gf-kpi-foot">{latestAudit ? '满分 100 分' : '尚未体检'}</div>
        </div>
      </div>

      {/* 智能下一步引导横幅 */}
      <div className="gf-alert-banner">
        <div className="gf-alert-left">
          <div className="gf-alert-icon">🔔</div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14, color: '#92400e' }}>{guideTitle}</div>
            <div style={{ fontSize: 13, color: '#b45309', marginTop: 2 }}>{guideDesc}</div>
          </div>
        </div>
        <button
          type="button"
          className="gf-btn amber"
          disabled={Boolean(busyAction)}
          onClick={guideAction}
        >
          {guideBtnLabel}
        </button>
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>项目关键词库（业务模型工件）</div>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#6b7280' }}>
              {hasKeywordPool
                ? `已从项目工件池读取 keyword-pool（约 ${keywordPool?.lineCount || 0} 行）`
                : '尚未就绪：可在本工作台代跑 m3「关键词池建设」，产出写入当前运营项目'}
            </p>
          </div>
          <div className="gf-row">
            <button
              type="button"
              className="gf-btn sm primary"
              disabled={Boolean(busyAction)}
              onClick={() => onEnsureKeywordPool(false)}
            >
              {busyAction === 'keywordPool' ? '处理中…' : hasKeywordPool ? '刷新状态' : '获取关键词库'}
            </button>
            {hasKeywordPool ? (
              <button
                type="button"
                className="gf-btn sm"
                disabled={Boolean(busyAction)}
                onClick={() => onEnsureKeywordPool(true)}
              >
                重新建设
              </button>
            ) : null}
          </div>
        </div>
        {hasKeywordPool && keywordPool?.preview ? (
          <pre
            style={{
              margin: 0,
              padding: 12,
              borderRadius: 8,
              background: '#f8fafc',
              fontSize: 12,
              color: '#475569',
              maxHeight: 140,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {keywordPool.preview}
          </pre>
        ) : null}
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>SEO 监测（GSC + 词量）</div>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#6b7280' }}>
              属性：{seo?.gscProperty || profile.gscProperty || '未配置（将按官网推 sc-domain）'}
              {seo?.fetchedAt ? ` · 更新于 ${seo.fetchedAt.slice(0, 19).replace('T', ' ')}` : ''}
            </p>
          </div>
          <div className="gf-row">
            <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onRefreshSeo}>
              刷新 SEO
            </button>
            <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onImportGscPrompts}>
              导入 GSC 词→问题库
            </button>
          </div>
        </div>
        {seo?.errors?.length ? (
          <p style={{ color: '#b45309', fontSize: 12, marginBottom: 10 }}>{seo.errors.join('；')}</p>
        ) : null}
        <div className="gf-topic-metrics" style={{ marginBottom: 12 }}>
          <div>
            <div className="gf-metric-label">GSC 查询词</div>
            <div className="gf-metric-val">{seo?.queries?.length || 0}</div>
          </div>
          <div>
            <div className="gf-metric-label">落地页</div>
            <div className="gf-metric-val">{seo?.pages?.length || 0}</div>
          </div>
          <div>
            <div className="gf-metric-label">词量样本</div>
            <div className="gf-metric-val">{seo?.volumes?.length || 0}</div>
          </div>
        </div>
        {(seo?.queries || []).length > 0 && (
          <table className="gf-table" style={{ width: '100%', fontSize: 12 }}>
            <thead>
              <tr>
                <th align="left">查询词</th>
                <th align="right">点击</th>
                <th align="right">展现</th>
                <th align="right">排名</th>
              </tr>
            </thead>
            <tbody>
              {(seo?.queries || []).slice(0, 8).map((q) => (
                <tr key={q.query}>
                  <td>{q.query}</td>
                  <td align="right">{q.clicks}</td>
                  <td align="right">{q.impressions}</td>
                  <td align="right">{q.position ? q.position.toFixed(1) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!seo?.fetchedAt && (
          <p style={{ color: '#6b7280', fontSize: 13, margin: 0 }}>
            点击「刷新 SEO」拉取 GSC Top 查询/页面，并对监测问题 + GSC 词做 DataForSEO 词量对照。需 Deploy 已配置 GSC 与 dataforseo。
          </p>
        )}
      </div>

      <div className="gf-topic-grid">
        <div className="gf-card">
          <div className="gf-topic-head">
            <div className="gf-topic-title-wrap">
              <div className="gf-circle-icon" style={{ background: '#2563eb' }}>📝</div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>内容运营</div>
                <div style={{ fontSize: 12, color: '#9ca3af' }}>针对客户问题撰写专业文章并发布到官网</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{publishedCount}</div>
              <div style={{ fontSize: 12, color: '#9ca3af' }}>已发布文章</div>
            </div>
          </div>
          <div className="gf-topic-metrics">
            <div>
              <div className="gf-metric-label">草稿待审校</div>
              <div className="gf-metric-val">{drafts.length - publishedCount}</div>
            </div>
            <div>
              <div className="gf-metric-label">已通过质检</div>
              <div className="gf-metric-val">{drafts.filter((d) => d.gateScore >= 70).length}</div>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <button type="button" className="gf-btn sm" onClick={() => onNavigate('content')}>
              查看内容 →
            </button>
          </div>
        </div>

        <div className="gf-card">
          <div className="gf-topic-head">
            <div className="gf-topic-title-wrap">
              <div className="gf-circle-icon" style={{ background: '#7c3aed' }}>🎯</div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>AI 推荐表现</div>
                <div style={{ fontSize: 12, color: '#9ca3af' }}>监测海外买家问 AI 时是否推荐您的品牌</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{latestRun ? `${mentionRate}%` : '0%'}</div>
              <div style={{ fontSize: 12, color: '#9ca3af' }}>品牌推荐率</div>
            </div>
          </div>
          <div className="gf-topic-metrics">
            <div>
              <div className="gf-metric-label">综合推荐得分</div>
              <div className="gf-metric-val">{latestRun ? `${latestRun.avgScore} 分` : '--'}</div>
            </div>
            <div>
              <div className="gf-metric-label">待抢占机会</div>
              <div className="gf-metric-val">{oppCount}</div>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <button type="button" className="gf-btn sm" onClick={() => onNavigate('tracking')}>
              查看分析 →
            </button>
          </div>
        </div>

        <div className="gf-card">
          <div className="gf-topic-head">
            <div className="gf-topic-title-wrap">
              <div className="gf-circle-icon" style={{ background: '#0891b2' }}>🛡️</div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>网站 AI 体检</div>
                <div style={{ fontSize: 12, color: '#9ca3af' }}>检查官网是否方便 AI 抓取与理解您的产品</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{latestAudit ? auditScore : '--'}</div>
              <div style={{ fontSize: 12, color: '#9ca3af' }}>健康总分</div>
            </div>
          </div>
          <div className="gf-topic-metrics">
            <div>
              <div className="gf-metric-label">正常通过项</div>
              <div className="gf-metric-val">{passedChecks}</div>
            </div>
            <div>
              <div className="gf-metric-label">建议优化项</div>
              <div className="gf-metric-val">{failedChecks}</div>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <button type="button" className="gf-btn sm" onClick={() => onNavigate('sitecheck')}>
              去体检 →
            </button>
          </div>
        </div>

        <div className="gf-card">
          <div className="gf-topic-head">
            <div className="gf-topic-title-wrap">
              <div className="gf-circle-icon" style={{ background: '#d97706' }}>🏢</div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>品牌资料库</div>
                <div style={{ fontSize: 12, color: '#9ca3af' }}>AI 写文章时只引用这里确认过的真实信息</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{profile.coreProducts.length}</div>
              <div style={{ fontSize: 12, color: '#9ca3af' }}>核心产品</div>
            </div>
          </div>
          <div className="gf-topic-metrics">
            <div>
              <div className="gf-metric-label">已登记认证</div>
              <div className="gf-metric-val">{profile.certifications.length}</div>
            </div>
            <div>
              <div className="gf-metric-label">关注同行数</div>
              <div className="gf-metric-val">{profile.competitors.length}</div>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <button type="button" className="gf-btn sm" onClick={() => onNavigate('brand')}>
              管理资料 →
            </button>
          </div>
        </div>
      </div>

      {/* 若已有检测数据，底部展示简明同行曝光对比 */}
      {workspace.latestResults.length > 0 && insights.battlecards.length > 0 && (
        <div className="gf-card">
          <div className="gf-between" style={{ marginBottom: 14 }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>我方与同行在 AI 回答中的曝光对比</div>
              <div style={{ fontSize: 12, color: '#9ca3af' }}>基于最近一次检测的真实 AI 回答统计</div>
            </div>
            <button type="button" className="gf-btn sm" onClick={() => onNavigate('tracking')}>
              查看明细 →
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {insights.battlecards.map((item) => (
              <div key={item.name}>
                <div className="gf-between" style={{ fontSize: 13, marginBottom: 5 }}>
                  <span>
                    <strong>{item.name}</strong> {item.isOwn ? <span className="gf-pill info">我方</span> : null}
                  </span>
                  <span style={{ color: '#4b5563' }}>被提及 {item.mentions} 次（{item.sharePercent}%）</span>
                </div>
                <div className="gf-bar-track">
                  <div
                    className={`gf-bar-fill ${item.isOwn ? 'own' : ''}`}
                    style={{ width: `${Math.max(3, item.sharePercent)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
