import type {
  AgentLaunchRequest,
  CitationOpportunity,
  KeywordPoolSummary,
  MonthlyMonitorReport,
  TabKey,
  WorkspaceSnapshot,
} from '../types/geo';

interface OverviewPageProps {
  workspace: WorkspaceSnapshot;
  keywordPool?: KeywordPoolSummary | null;
  monthlyReport?: MonthlyMonitorReport | null;
  busyAction: string;
  onNavigate: (tab: TabKey) => void;
  onRefresh: () => void;
  onRunVisibility: () => void;
  onFanoutQuick: () => void;
  onWriteForOpportunity: (opp: CitationOpportunity) => void;
  onRefreshSeo: () => void;
  onImportGscPrompts: () => void;
  onEnsureKeywordPool: (forceRefresh?: boolean) => void;
  onBuildDiagnosisPack: () => void;
  onBuildResearchSeed: () => void;
  onLaunchAgent: (req: AgentLaunchRequest) => void;
}

const SUB_TABS: Array<{ key: TabKey; dot: string; label: string }> = [
  { key: 'overview', dot: '#2563eb', label: '总览' },
  { key: 'diagnosis', dot: '#dc2626', label: '诊断' },
  { key: 'prompts', dot: '#0891b2', label: 'Prompt' },
  { key: 'monitor', dot: '#7c3aed', label: 'AI 监测' },
  { key: 'content', dot: '#059669', label: '内容' },
  { key: 'knowledge', dot: '#0f766e', label: '知识' },
  { key: 'tech', dot: '#d97706', label: '技术' },
  { key: 'authority', dot: '#9333ea', label: '权威' },
  { key: 'brand', dot: '#64748b', label: '资料' },
];

/**
 * 运营总览：健康度 KPI + 缺口队列 + 下一步引导
 */
export function OverviewPage({
  workspace,
  keywordPool,
  monthlyReport,
  busyAction,
  onNavigate,
  onRefresh,
  onRunVisibility,
  onFanoutQuick,
  onWriteForOpportunity,
  onRefreshSeo,
  onImportGscPrompts,
  onEnsureKeywordPool,
  onBuildDiagnosisPack,
  onBuildResearchSeed,
  onLaunchAgent,
}: OverviewPageProps) {
  const { profile, prompts, runs, drafts, latestAudit, insights, seo, monitorTrend } = workspace;
  const latestRun = runs[0];
  const mentionRate = latestRun ? latestRun.mentionRate : 0;
  const wow = monitorTrend?.wow;
  const week = monitorTrend?.weekOverWeek;
  const publishedCount = drafts.filter((d) => d.status === 'published').length;
  const readyToPublishCount = drafts.filter((d) => d.status !== 'published' && d.gateScore >= 70).length;
  const oppCount = insights.opportunities.length;
  const auditScore = latestAudit ? latestAudit.totalScore : 0;
  const hasKeywordPool = Boolean(keywordPool?.found);

  const gaps: Array<{ id: string; title: string; desc: string; go: () => void; cta: string }> = [];
  if (!profile.brandName || !profile.siteUrl) {
    gaps.push({
      id: 'profile',
      title: '品牌资料不完整',
      desc: '缺少品牌名或官网，诊断与成文会失真。',
      go: () => onNavigate('brand'),
      cta: '去补资料',
    });
  }
  if (!hasKeywordPool) {
    gaps.push({
      id: 'kw',
      title: '缺少关键词库工件',
      desc: '建议先 ensure keyword-pool，再裂变 Prompt。',
      go: () => onEnsureKeywordPool(false),
      cta: busyAction === 'keywordPool' ? '处理中…' : '获取词库',
    });
  }
  if (!prompts.length) {
    gaps.push({
      id: 'prompts',
      title: '尚未建立 Prompt 库',
      desc: '用 geo-research 裂变买家问题，再写入意图/选题工件。',
      go: onFanoutQuick,
      cta: busyAction === 'fanout' ? '生成中…' : '一键裂变',
    });
  } else {
    gaps.push({
      id: 'research-seed',
      title: '可沉淀意图与选题工件',
      desc: '将当前 Prompt 归类并写入 geo-intent-map / geo-topic-plan。',
      go: onBuildResearchSeed,
      cta: busyAction === 'researchSeed' ? '写入中…' : '写入研究种子',
    });
  }
  if (!latestRun) {
    gaps.push({
      id: 'monitor',
      title: '尚未跑 AI 监测',
      desc: '固定 Prompt 复测后才能产出诊断包与机会清单。',
      go: onRunVisibility,
      cta: busyAction === 'visibilityRun' ? '监测中…' : '立即监测',
    });
  }
  if (oppCount > 0) {
    const top = insights.opportunities[0];
    gaps.push({
      id: 'opp',
      title: `${oppCount} 个引用空白机会`,
      desc: '竞品有曝光而我方缺席；一键拉起 geo-content 或差距计划。',
      go: () =>
        onLaunchAgent({
          kind: 'content',
          promptId: top?.promptId,
          targetQuery: top?.promptText,
          contentType: top?.recommendedContentType,
        }),
      cta: busyAction === 'generateDraft' ? '成文中…' : '拉起 geo-content',
    });
    gaps.push({
      id: 'gap-plan',
      title: '生成 30/60 天夺位计划',
      desc: '用 geo-audit 把空白机会变成可执行任务。',
      go: () => onLaunchAgent({ kind: 'gap_plan' }),
      cta: busyAction === 'gapPlan' ? '生成中…' : '拉起 geo-audit',
    });
  }
  if (!latestAudit) {
    gaps.push({
      id: 'tech',
      title: '缺少技术审计',
      desc: 'robots / schema / 可访问性尚未体检。',
      go: () => onLaunchAgent({ kind: 'tech_audit' }),
      cta: busyAction === 'techAudit' ? '审计中…' : '拉起技术审计',
    });
  }
  if (latestRun && !monthlyReport) {
    gaps.push({
      id: 'monthly',
      title: '可生成 GEO 月报素材',
      desc: '汇总多引擎趋势、周环比与下阶段 Agent 任务。',
      go: () => onLaunchAgent({ kind: 'monthly_report' }),
      cta: busyAction === 'monthlyReport' ? '生成中…' : '拉起 geo-monitor 月报',
    });
  }
  gaps.push({
    id: 'knowledge',
    title: '刷新品牌实体与一致性',
    desc: '内容工厂依赖 CRM 证据与实体工件。',
    go: () => onLaunchAgent({ kind: 'knowledge_entity' }),
    cta: busyAction === 'knowledgeEntity' ? '生成中…' : '拉起 geo-knowledge',
  });
  gaps.push({
    id: 'authority',
    title: '外部权威曝光计划',
    desc: '第三方提及与外发清单（须人工确认）。',
    go: () => onLaunchAgent({ kind: 'authority_scout' }),
    cta: busyAction === 'authorityScout' ? '调研中…' : '拉起 geo-authority',
  });

  let guideTitle = '可定期复查 AI 提及与引用';
  let guideDesc = '建议 3–7 天复测固定 Prompt 集，对比提及率/引用率（不以传统排名冒充 GEO）。';
  let guideBtnLabel = '立即监测';
  let guideAction = onRunVisibility;

  if (!profile.brandName || !profile.siteUrl) {
    guideTitle = '第一步：完善品牌与产品资料';
    guideDesc = '统一可核验事实后，再做诊断与内容。';
    guideBtnLabel = '去填资料 →';
    guideAction = () => onNavigate('brand');
  } else if (!hasKeywordPool) {
    guideTitle = '第二步：准备关键词库工件';
    guideDesc = '代跑 m3 或读取已有 keyword-pool。';
    guideBtnLabel = busyAction === 'keywordPool' ? '正在获取…' : '获取关键词库 →';
    guideAction = () => onEnsureKeywordPool(false);
  } else if (prompts.length === 0) {
    guideTitle = '第三步：建立 Prompt 库';
    guideDesc = '按采购/工程师/分销商裂变高意图问题。';
    guideBtnLabel = busyAction === 'fanout' ? '正在生成…' : '一键生成问题 →';
    guideAction = onFanoutQuick;
  } else if (!latestRun) {
    guideTitle = '第四步：初轮 AI 监测';
    guideDesc = `已有 ${prompts.length} 条 Prompt，检测品牌是否被提及/推荐/引用。`;
    guideBtnLabel = busyAction === 'visibilityRun' ? '正在检测…' : '立即检测 →';
    guideAction = onRunVisibility;
  } else if (oppCount > 0 && drafts.length === 0) {
    guideTitle = `发现 ${oppCount} 个空白机会`;
    guideDesc = '先生成诊断包，再进入内容工厂用 KB 证据成文。';
    guideBtnLabel = '生成诊断包 →';
    guideAction = onBuildDiagnosisPack;
  } else if (readyToPublishCount > 0) {
    guideTitle = `${readyToPublishCount} 篇草稿已过质检`;
    guideDesc = '确认后发布到 CMS（须人工确认）。';
    guideBtnLabel = '去内容工厂 →';
    guideAction = () => onNavigate('content');
  }

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">运营总览</h1>
          <p className="gf-page-desc">
            「{profile.projectName || profile.brandName || '当前项目'}」— AI
            搜索可见度建设：诊断、Prompt、实体、技术、内容、权威与监测闭环。
          </p>
        </div>
        <div className="gf-row">
          <button
            type="button"
            className="gf-btn sm"
            disabled={Boolean(busyAction)}
            onClick={onBuildDiagnosisPack}
          >
            {busyAction === 'diagnosisPack' ? '生成中…' : '生成诊断包'}
          </button>
          <button type="button" className="gf-btn" onClick={onRefresh} disabled={Boolean(busyAction)}>
            ↻ 刷新
          </button>
        </div>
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

      <div className="gf-kpi-row">
        <div className="gf-kpi-card" onClick={() => onNavigate('monitor')}>
          <div className="gf-kpi-top">
            <span>AI 提及率</span>
          </div>
          <div className="gf-kpi-num">{latestRun ? `${mentionRate}%` : '0%'}</div>
          <div className="gf-kpi-foot">
            {latestRun
              ? wow?.hasPrevious
                ? `环比 ${wow.mentionRateDelta >= 0 ? '+' : ''}${wow.mentionRateDelta} pt · 均分 ${latestRun.avgScore}`
                : `均分 ${latestRun.avgScore}`
              : '尚未监测'}
          </div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('monitor')}>
          <div className="gf-kpi-top">
            <span>周环比</span>
          </div>
          <div className="gf-kpi-num">
            {week?.hasPreviousWeek
              ? `${week.mentionRateDelta >= 0 ? '+' : ''}${week.mentionRateDelta}`
              : '—'}
          </div>
          <div className="gf-kpi-foot">
            {week?.hasPreviousWeek ? `本周均提及 ${week.avgMentionRate}%` : '需跨周复测'}
          </div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('content')}>
          <div className="gf-kpi-top">
            <span>已发布内容</span>
          </div>
          <div className="gf-kpi-num">{publishedCount}</div>
          <div className="gf-kpi-foot">草稿共 {drafts.length} 篇</div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('prompts')}>
          <div className="gf-kpi-top">
            <span>Prompt 库</span>
          </div>
          <div className="gf-kpi-num">{prompts.length}</div>
          <div className="gf-kpi-foot">覆盖 {profile.targetCountries.length || 1} 国</div>
        </div>
        <div className="gf-kpi-card highlight" onClick={() => onNavigate('diagnosis')}>
          <div className="gf-kpi-top">
            <span>空白机会</span>
          </div>
          <div className="gf-kpi-num">{oppCount}</div>
          <div className="gf-kpi-foot">待抢占引用位</div>
        </div>
        <div className="gf-kpi-card" onClick={() => onNavigate('tech')}>
          <div className="gf-kpi-top">
            <span>技术审计</span>
          </div>
          <div className="gf-kpi-num">{latestAudit ? auditScore : '--'}</div>
          <div className="gf-kpi-foot">{latestAudit ? '满分 100' : '未体检'}</div>
        </div>
      </div>

      <div className="gf-alert-banner">
        <div className="gf-alert-left">
          <div className="gf-alert-icon">!</div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14, color: '#92400e' }}>{guideTitle}</div>
            <div style={{ fontSize: 13, color: '#b45309', marginTop: 2 }}>{guideDesc}</div>
          </div>
        </div>
        <button type="button" className="gf-btn amber" disabled={Boolean(busyAction)} onClick={guideAction}>
          {guideBtnLabel}
        </button>
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}>缺口队列</div>
        {gaps.length === 0 ? (
          <p className="gf-help">当前无明显缺口，可进入监测复测或内容迭代。</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {gaps.map((g) => (
              <div
                key={g.id}
                className="gf-row"
                style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{g.title}</div>
                  <div className="gf-help">{g.desc}</div>
                </div>
                <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={g.go}>
                  {g.cta}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>项目关键词库</div>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#6b7280' }}>
              {hasKeywordPool
                ? `已读取 keyword-pool（约 ${keywordPool?.lineCount || 0} 行）`
                : '可代跑 m3 关键词池建设，产出写入当前项目'}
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
              fontSize: 12,
              background: '#f8fafc',
              padding: 12,
              borderRadius: 8,
              maxHeight: 120,
              overflow: 'auto',
            }}
          >
            {keywordPool.preview}
          </pre>
        ) : null}
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ fontWeight: 600 }}>空白机会（Top）</div>
          <button type="button" className="gf-btn sm" onClick={() => onNavigate('monitor')}>
            全部监测
          </button>
        </div>
        {insights.opportunities.slice(0, 5).map((opp) => (
          <div
            key={`${opp.promptId}-${opp.promptText.slice(0, 24)}`}
            className="gf-row"
            style={{ justifyContent: 'space-between', marginBottom: 8, gap: 8 }}
          >
            <div style={{ fontSize: 13, flex: 1 }}>{opp.promptText}</div>
            <button
              type="button"
              className="gf-btn sm primary"
              disabled={Boolean(busyAction)}
              onClick={() =>
                onLaunchAgent({
                  kind: 'content',
                  promptId: opp.promptId,
                  targetQuery: opp.promptText,
                  contentType: opp.recommendedContentType,
                })
              }
            >
              拉起 Agent
            </button>
            <button type="button" className="gf-btn sm" onClick={() => onWriteForOpportunity(opp)}>
              去编辑
            </button>
          </div>
        ))}
        {!insights.opportunities.length ? (
          <p className="gf-help">暂无机会；完成监测后将在此列出。</p>
        ) : null}
      </div>

      <div className="gf-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="gf-btn sm" disabled={Boolean(busyAction)} onClick={onRefreshSeo}>
          刷新 SEO 快照
        </button>
        <button
          type="button"
          className="gf-btn sm"
          disabled={Boolean(busyAction)}
          onClick={onImportGscPrompts}
        >
          从 GSC 导入问题
        </button>
        {seo?.fetchedAt ? (
          <span className="gf-help">SEO 快照：{seo.fetchedAt}</span>
        ) : null}
      </div>
    </div>
  );
}
