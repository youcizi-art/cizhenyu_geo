/**
 * 外贸 GEO 工作台 — 前后端共享领域类型定义
 */

/** 8 交付模块导航 + 连接资料 */
export type TabKey =
  | 'overview'
  | 'diagnosis'
  | 'prompts'
  | 'knowledge'
  | 'tech'
  | 'content'
  | 'authority'
  | 'monitor'
  | 'brand';

export interface ProjectSummary {
  id: string;
  name: string;
  siteKey: string;
  siteUrl: string;
  cmsLinked: boolean;
}

export interface ProjectProfile {
  projectId: string;
  projectName: string;
  brandName: string;
  brandAliases: string[];
  siteUrl: string;
  siteKey: string;
  /** CRM chatonline 站点 ID（知识库）；空则回退 siteKey */
  crmSiteId: string;
  /** GSC 属性，如 sc-domain:example.com 或 https://example.com/ */
  gscProperty: string;
  industry: string;
  targetCountries: string[];
  coreProducts: string[];
  certifications: string[];
  verifiedFacts: string[];
  competitors: string[];
  scheduleHours: number;
  lastScheduledAt: string;
  updatedAt: string;
}

export interface KbDocumentSummary {
  id: string;
  title: string;
  domain?: string;
  lang?: string;
  status?: string;
  chunks_count?: number;
  updated_at?: number;
}

export interface TrackingPrompt {
  id: string;
  projectId: string;
  promptText: string;
  persona: string;
  stage: string;
  country: string;
  tags: string[];
  enabled: boolean;
  latestScore: number;
  latestMentioned: boolean;
  lastCheckedAt: string;
  createdAt: string;
}

export interface VisibilityRun {
  id: string;
  projectId: string;
  triggerType: string;
  status: string;
  avgScore: number;
  mentionRate: number;
  engines: string[];
  summary: {
    promptCount?: number;
    opportunityCount?: number;
  };
  createdAt: string;
  completedAt: string;
}

export interface VisibilityResultItem {
  id: string;
  runId: string;
  projectId: string;
  promptId: string;
  promptText: string;
  engine: string;
  country: string;
  mentioned: boolean;
  recommended?: boolean;
  rankPosition: number;
  mentionCount: number;
  sentiment: string;
  score: number;
  citations: string[];
  competitorHits: string[];
  answerExcerpt: string;
  answerFull?: string;
  accuracyNote?: string;
  snapshotPath?: string;
  locale?: string;
  createdAt: string;
}

export interface CitationOpportunity {
  promptId: string;
  promptText: string;
  country: string;
  persona: string;
  stage: string;
  currentScore: number;
  competitorHits: string[];
  sampleCitations: string[];
  urgency: 'high' | 'medium';
  recommendedContentType: string;
}

export interface CompetitorBattlecard {
  name: string;
  isOwn: boolean;
  mentions: number;
  sharePercent: number;
}

export interface CountryBreakdownItem {
  country: string;
  avgScore: number;
  mentionRate: number;
  samples: number;
}

export interface VisibilityInsights {
  opportunities: CitationOpportunity[];
  battlecards: CompetitorBattlecard[];
  countryBreakdown: CountryBreakdownItem[];
}

export interface AuditDimension {
  key: string;
  label: string;
  score: number;
  maxScore: number;
  status: 'pass' | 'warn' | 'fail';
  finding: string;
}

export interface TechAuditRecord {
  id: string;
  projectId: string;
  siteUrl: string;
  totalScore: number;
  dimensions: AuditDimension[];
  llmsTxt: string;
  jsonLd: string;
  createdAt: string;
  artifactMode?: 'artifact' | 'local_only' | string;
  artifactError?: string;
}

export interface FaqPair {
  question: string;
  answer: string;
}

export interface QualityGateCheck {
  key: string;
  label: string;
  score: number;
  maxScore: number;
  passed: boolean;
  detail: string;
}

export interface QualityGateReport {
  score: number;
  passed: boolean;
  checks: QualityGateCheck[];
  warnings: string[];
  kbHitCount?: number;
  kbEvidencePreview?: string;
  kbError?: string;
}

export interface AuthorityPlanAction {
  channel: string;
  priority: number;
  action: string;
  needsHumanConfirm?: boolean;
}

export interface AuthorityPlan {
  generatedAt?: string;
  summary?: string;
  actions?: AuthorityPlanAction[];
}

export interface AuthorityMentionRow {
  source?: string;
  competitorOrOutlet?: string;
  mentionCount?: number;
  note?: string;
}

export interface AuthorityMentions {
  generatedAt?: string;
  brandName?: string;
  mentions?: AuthorityMentionRow[];
  errorsFound?: unknown[];
}

export interface KnowledgeEntityPackSummary {
  mode: string;
  factScore?: number;
  kbDocCount?: number;
  issues?: Array<{ severity?: string; issue?: string }>;
  schemaPageCount?: number;
  nodeCount?: number;
}

export interface ContentDraft {
  id: string;
  projectId: string;
  promptId: string;
  targetQuery: string;
  contentType: string;
  title: string;
  slug: string;
  cmsCollection: string;
  blufSummary: string;
  bodyMarkdown: string;
  faq: FaqPair[];
  jsonLd: string;
  gateScore: number;
  gateReport: QualityGateReport;
  status: 'generating' | 'draft' | 'approved' | 'published';
  bizRunId: string;
  cmsEntityId: string;
  recheckDueAt: string;
  publishedAt: string;
  updatedAt: string;
  createdAt: string;
}

export interface ModelJob {
  id: string;
  projectId: string;
  jobKind: string;
  bizRunId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  message: string;
  createdAt: string;
  updatedAt: string;
}

export interface SeoQueryRow {
  query?: string;
  page?: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface SeoVolumeRow {
  keyword: string;
  searchVolume: number;
  competition?: string | number | null;
}

export interface SeoSnapshot {
  projectId: string;
  gscProperty: string;
  queries: SeoQueryRow[];
  pages: SeoQueryRow[];
  volumes: SeoVolumeRow[];
  errors: string[];
  fetchedAt: string;
}

export interface GapPlan {
  summary?: string;
  days30?: Array<{
    priority?: number;
    title?: string;
    query?: string;
    action?: string;
    contentType?: string;
  }>;
  days60?: Array<{ priority?: number; query?: string; action?: string }>;
  competitors?: unknown[];
}

export interface MonitorEngineTrend {
  engine: string;
  latestMentionRate: number | null;
  delta: number;
  points: Array<{
    runId: string;
    createdAt: string;
    mentionRate: number | null;
    samples: number;
  }>;
}

export interface MonitorTrend {
  generatedAt: string;
  runCount: number;
  latest: {
    runId: string;
    createdAt: string;
    mentionRate: number;
    recommendedRate: number;
    avgScore: number;
    sampleCount: number;
    byEngine: Array<{
      engine: string;
      samples: number;
      mentions: number;
      recommended: number;
      mentionRate: number;
      recommendedRate: number;
    }>;
  } | null;
  wow: {
    mentionRateDelta: number;
    recommendedRateDelta: number;
    avgScoreDelta: number;
    sampleCountDelta: number;
    hasPrevious: boolean;
  } | null;
  weekOverWeek: {
    weekStart: string;
    avgMentionRate: number;
    avgRecommendedRate: number;
    mentionRateDelta: number;
    recommendedRateDelta: number;
    hasPreviousWeek: boolean;
  } | null;
  engineTrends: MonitorEngineTrend[];
  weeks?: Array<{
    weekStart: string;
    runs: number;
    samples: number;
    avgMentionRate: number;
    avgRecommendedRate: number;
  }>;
}

export interface MonthlyMonitorReport {
  generatedAt?: string;
  brandName?: string;
  summary?: string;
  metrics?: Record<string, number>;
  wow?: MonitorTrend['wow'];
  weekOverWeek?: MonitorTrend['weekOverWeek'];
  engineTrends?: MonitorEngineTrend[];
  wins?: string[];
  gaps?: Array<{
    query?: string;
    urgency?: string;
    action?: string;
    recommendedContentType?: string;
  }>;
  nextTasks?: Array<{ agent?: string; title?: string; priority?: number }>;
}

export type AgentLaunchKind =
  | 'research_seed'
  | 'knowledge_entity'
  | 'authority_scout'
  | 'diagnosis_pack'
  | 'gap_plan'
  | 'visibility'
  | 'tech_audit'
  | 'content'
  | 'monthly_report';

export interface AgentLaunchRequest {
  kind: AgentLaunchKind;
  targetQuery?: string;
  contentType?: string;
  promptId?: string;
}

export interface WorkspaceSnapshot {
  projectId: string;
  profile: ProjectProfile;
  prompts: TrackingPrompt[];
  runs: VisibilityRun[];
  latestResults: VisibilityResultItem[];
  insights: VisibilityInsights;
  latestAudit: TechAuditRecord | null;
  drafts: ContentDraft[];
  jobs: ModelJob[];
  seo?: SeoSnapshot;
  monitorTrend?: MonitorTrend | null;
}

export interface ProbeEndpointInfo {
  source: string;
  engineLabel: string;
  model: string;
}

export interface DeployBridgeContext {
  cms: { loggedIn: boolean; origin?: string | null; sites?: unknown[] };
  crm: { loggedIn: boolean; origin?: string | null };
  cf: { authorized: boolean; accountId?: string | null; zones?: unknown[] };
  sitesDir?: string;
  workRoot?: string;
  systemRoot?: string;
}

export interface KeywordPoolSummary {
  found: boolean;
  preview?: string;
  lineCount?: number;
  artifactId?: string;
  seeds?: string[];
}

export interface BootstrapResponse {
  ok: boolean;
  bridge: {
    connected: boolean;
    error: string;
    toolIds?: string[];
  };
  /** Deploy /v1/context 摘要：CMS/CRM/CF 真实登录与授权态 */
  context?: DeployBridgeContext & {
    capabilities?: Record<string, boolean> | null;
    bizModels?: Array<{ id: string; name: string }>;
    project?: { id: string; displayName?: string | null; siteKey?: string } | null;
  };
  /** 当前项目关键词池工件摘要（来自 Deploy 工件池 tag=keyword-pool） */
  keywordPool?: KeywordPoolSummary;
  projects: ProjectSummary[];
  probeEndpoints: ProbeEndpointInfo[];
  cmsCollections: string[];
  workspace: WorkspaceSnapshot | null;
}
