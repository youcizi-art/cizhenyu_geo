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
  brandExcludes: string[];
  siteUrl: string;
  siteKey: string;
  crmSiteId: string;
  gscProperty: string;
  industry: string;
  targetCountries: string[];
  coreProducts: string[];
  certifications: string[];
  verifiedFacts: string[];
  forbiddenPhrases: string[];
  competitors: string[];
  sameAs: string[];
  scheduleHours: number;
  lastScheduledAt: string;
  updatedAt: string;
}

export interface BrandEntity {
  id: string;
  entityType: string;
  name: string;
  aliases: string[];
  domain: string;
  description: string;
  attributes: Record<string, unknown>;
  sameAs: string[];
  updatedAt: string;
}

export interface AtomicFact {
  id: string;
  entityId: string;
  category: string;
  attribute: string;
  value: string;
  unit: string;
  sourceType: string;
  sourceRef: string;
  verifiedAt: string;
  validUntil: string;
  status: string;
  updatedAt: string;
}

export interface PromptTopic {
  id: string;
  name: string;
  description: string;
  priority: number;
  createdAt: string;
}

export interface TrackingPrompt {
  id: string;
  projectId: string;
  topicId: string;
  promptText: string;
  wordingHash: string;
  persona: string;
  stage: string;
  intentType: string;
  country: string;
  language: string;
  isBranded: boolean;
  aiSearchVolume: number;
  mappedPageUrl: string;
  mappedCmsId: string;
  tags: string[];
  enabled: boolean;
  latestMentionRate: number | null;
  latestCited: boolean;
  lastCheckedAt: string;
  createdAt: string;
}

export interface OwnedPage {
  url: string;
  slug: string;
  title: string;
  collection: string;
  cmsEntityId: string;
  shortAnswer: string;
  gscClicks: number;
  gscImpressions: number;
  gscPosition: number;
  aiCitedCount: number;
  auditScore: number | null;
  syncedAt: string;
}

export interface RateInterval {
  rate: number | null;
  low: number | null;
  high: number | null;
  sampleWarning: string;
}

export interface MonitorRun {
  id: string;
  projectId: string;
  triggerType: string;
  status: string;
  channels: string[];
  promptCount: number;
  validSampleCount: number;
  errorSampleCount: number;
  mentionRate: number | null;
  recommendedRate: number | null;
  citationRate: number | null;
  estimatedCostUsd: number;
  actualCostUsd: number;
  createdAt: string;
  completedAt: string;
}

export interface CitationItem {
  url: string;
  domain: string;
  title: string;
  sourceType?: string;
}

export interface CompetitorHit {
  name: string;
  domain?: string;
  verified?: boolean;
  citedUrls?: string[];
}

export interface MonitorSample {
  id: string;
  runId: string;
  promptId: string;
  promptText: string;
  topicId: string;
  channelType: string;
  engine: string;
  modelName: string;
  country: string;
  language: string;
  status: 'ok' | 'error' | 'no_answer';
  errorMessage: string;
  mentioned: boolean;
  recommended: boolean;
  citedOwnSite: boolean;
  citedOwnUrls: string[];
  rankPosition: number;
  mentionCount: number;
  accuracyStatus: string;
  accuracyNotes: string;
  sentiment: string;
  citations: CitationItem[];
  competitorHits: CompetitorHit[];
  fanOutQueries: string[];
  answerExcerpt: string;
  snapshotPath: string;
  costUsd: number;
  createdAt: string;
}

export interface CitationOpportunity {
  promptId: string;
  promptText: string;
  country: string;
  persona: string;
  stage: string;
  intentType: string;
  mappedPageUrl: string;
  ownMentioned: boolean;
  ownCited: boolean;
  competitorHits: string[];
  sampleCitations: string[];
  urgency: string;
  recommendedAction: 'refresh_existing_page' | 'create_new_page';
  recommendedContentType: string;
}

export interface CitationSourceRow {
  domain: string;
  sourceType: string;
  sampleUrls: string[];
  citationCount: number;
  listsOwn: boolean;
  competitors: string[];
  notes?: string;
}

export interface AuthorityWorkOrder {
  id: string;
  channel: string;
  targetDomain: string;
  targetUrl: string;
  title: string;
  actionBrief: string;
  priority: number;
  status: 'pending' | 'submitted' | 'live' | 'verified_cited';
  liveUrl: string;
  evidenceNote: string;
  updatedAt: string;
}

export interface MonitorInsights {
  runId: string;
  metrics: {
    validSamples: number;
    errorSamples: number;
    noAnswerSamples: number;
    mentionRate: RateInterval;
    recommendedRate: RateInterval;
    citationRate: RateInterval;
    citedOwnPageCount: number;
    citedOwnPages: string[];
    promptCoverage: number | null;
    accuracyRate: number | null;
  };
  byChannel: Array<{ channelType: string; engine: string; samples: number; mentionRate: number; recommendedRate: number; citationRate: number }>;
  byTopic: Array<{ topicId: string; topicName: string; samples: number; mentionRate: number; citationRate: number }>;
  battlecards: Array<{ name: string; isOwn: boolean; mentions: number; verifiedMentions: number; sharePercent: number }>;
  opportunities: CitationOpportunity[];
  citationSources: CitationSourceRow[];
}

export interface MonitorTrend {
  runCount: number;
  series: Array<{ runId: string; createdAt: string; validSamples: number; mentionRate: number; recommendedRate: number; citationRate: number; actualCostUsd: number }>;
  latest: { runId: string; mentionRate: number; recommendedRate: number; citationRate: number; validSamples: number } | null;
  wow: { hasPrevious: boolean; mentionRateDelta: number; recommendedRateDelta: number; citationRateDelta: number } | null;
  weeks: Array<{ weekStart: string; runs: number; samples: number; avgMentionRate: number; avgCitationRate: number }>;
}

export interface SeoGeoMatrix {
  gscFetchedAt: string;
  quadrants: {
    highRankNoAiCite: Array<{ url: string; title: string; gscPosition: number; gscImpressions: number; cmsEntityId: string; collection: string; action: string }>;
    aiMentionNoOwnCite: Array<{ promptId: string; promptText: string; action: string }>;
    doubleBlindSpots: Array<{ promptId: string; promptText: string; competitors: string[]; action: string }>;
    citedAndPerforming: Array<{ url: string; title: string; aiCitedCount: number; gscClicks: number; action: string }>;
  };
}

export interface TechAuditRecord {
  id: string;
  siteUrl: string;
  totalScore: number;
  dimensions: Array<{ key: string; label: string; score: number; maxScore: number; status: 'pass' | 'warn' | 'fail'; finding: string }>;
  pages: Array<{ url: string; statusCode: number; plainWords: number; jsDependent: boolean; schemaTypes: string[]; score: number }>;
  botMatrix: Array<{ bot: string; role: 'retrieval' | 'training'; allowed: boolean; impact: string }>;
  llmsTxt: string;
  jsonLd: string;
  createdAt: string;
}

export interface FaqPair {
  question: string;
  answer: string;
}

export interface ContentDraft {
  id: string;
  mode: 'create' | 'refresh';
  promptId: string;
  targetQuery: string;
  contentType: string;
  title: string;
  slug: string;
  cmsCollection: string;
  targetCmsEntityId: string;
  blufSummary: string;
  bodyMarkdown: string;
  faq: FaqPair[];
  jsonLd: string;
  factRefs: string[];
  gateScore: number;
  gateReport: {
    score?: number;
    passed?: boolean;
    checks?: Array<{ key: string; label: string; score: number; maxScore: number; passed: boolean; detail: string }>;
    warnings?: string[];
    kbHitCount?: number;
    kbEvidencePreview?: string;
    kbError?: string;
  };
  status: string;
  cmsEntityId: string;
  baselineMentionRate: number | null;
  recheckDueAt: string;
  publishedAt: string;
  updatedAt: string;
}

export interface DeliverableReport {
  id: string;
  reportType: string;
  title: string;
  summary: string;
  payload?: Record<string, unknown>;
  artifactMode: string;
  createdAt: string;
}

export interface DiagnosisProgressStep {
  stage: 'connect' | 'fetch' | 'crawl_files' | 'discover' | 'analyze' | 'report';
  percent: number;
  message: string;
  detail: string;
  status: 'running' | 'done' | 'warn' | 'fail' | 'info';
  elapsedMs: number;
}

export interface DiagnosisCheckItem {
  key: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  value: string;
  score: number;
  tip: string;
  priority: 'P0' | 'P1' | 'P2';
}

export interface DiagnosisCategory {
  key: string;
  name: string;
  enName: string;
  weight: number;
  score: number;
  passCount: number;
  warnCount: number;
  failCount: number;
  items: DiagnosisCheckItem[];
}

export interface DiagnosisRecommendation {
  priority: 'P0' | 'P1' | 'P2';
  category: string;
  categoryKey: string;
  itemKey: string;
  title: string;
  action: string;
  status: 'pass' | 'warn' | 'fail';
}

export interface SitePageDiagnosisRow {
  url: string;
  templateType: string;
  templateLabel: string;
  source: string;
  reason: string;
  statusCode: number;
  ttfbMs: number;
  effectiveWords: number;
  totalScore: number;
  gradeLabel: string;
  gradeTone: 'ok' | 'info' | 'warn' | 'danger';
  schemaTypes: string[];
  topGap: string;
  categories: DiagnosisCategory[];
}

export interface SystemicIssue {
  key: string;
  category: string;
  label: string;
  priority: 'P0' | 'P1' | 'P2';
  affectedCount: number;
  totalPages: number;
  affectedPercent: number;
  affectedTemplates: string[];
  action: string;
}

export interface SiteDiagnosisReport {
  projectId: string;
  mode?: 'site' | 'single';
  targetUrl: string;
  hostname: string;
  createdAt: string;
  durationMs: number;
  totalScore: number;
  siteSummary?: {
    mode: 'site' | 'single';
    totalDiscovered: number;
    auditedPageCount: number;
    templateCount: number;
    siteType: string;
    avgTtfbMs: number;
    agentUsed: boolean;
    agentEngine: string;
    agentNote: string;
  };
  pageResults?: SitePageDiagnosisRow[];
  systemicIssues?: SystemicIssue[];
  grade: {
    code: string;
    label: string;
    tone: 'ok' | 'info' | 'warn' | 'danger';
    verdict: string;
  };
  priorityAction: string;
  strengths: string[];
  gaps: string[];
  coreMetrics?: Array<{ key: string; label: string; score: number; detail: string }>;
  funnel: Array<{ key: string; label: string; score: number; desc: string }>;
  risks: Array<{ key: string; category?: string; name: string; score: number; value?: string; level: 'high' | 'medium' | 'low'; topIssue: string }>;
  schemaAudit?: {
    detected: string[];
    missing: Array<{ type: string; desc: string }>;
  };
  roadmap?: Array<{ phase: 'P0' | 'P1' | 'P2'; title: string; summary: string; target: string }>;
  categories: DiagnosisCategory[];
  recommendations: DiagnosisRecommendation[];
  evidence: {
    targetUrl: string;
    finalUrl: string;
    statusCode: number;
    ttfbMs: number;
    htmlSizeKb: number;
    effectiveWords: number;
    readingMinutes?: number;
    h1Count?: number;
    h2Count?: number;
    title: string;
    description: string;
    h1: string;
    htmlLang: string;
    schemaTypes: string[];
    missingSchemaCount?: number;
    metaMissing?: string[];
    robotsFound: boolean;
    sitemapFound: boolean;
    llmsFound: boolean;
    ogImage: string;
    imgCount: number;
    tableCount: number;
    listCount: number;
    internalLinks?: number;
    externalLinks?: number;
    authorityLinks?: number;
    socialLinks?: number;
  };
}

export interface ModelJob {
  id: string;
  jobKind: string;
  modelId: string;
  bizRunId: string;
  status: string;
  message: string;
  createdAt: string;
}

export interface SeoSnapshot {
  gscProperty: string;
  queries: Array<{ query?: string; clicks: number; impressions: number; ctr: number; position: number }>;
  pages: Array<{ page?: string; clicks: number; impressions: number; position: number }>;
  volumes: Array<{ keyword: string; searchVolume: number }>;
  errors: string[];
  fetchedAt: string;
}

export interface WorkspaceSnapshot {
  projectId: string;
  profile: ProjectProfile;
  entities: BrandEntity[];
  atomicFacts: AtomicFact[];
  topics: PromptTopic[];
  prompts: TrackingPrompt[];
  ownedPages: OwnedPage[];
  runs: MonitorRun[];
  latestSamples: MonitorSample[];
  insights: MonitorInsights;
  monitorTrend: MonitorTrend;
  seoGeoMatrix: SeoGeoMatrix;
  citationSources: CitationSourceRow[];
  workOrders: AuthorityWorkOrder[];
  latestAudit: TechAuditRecord | null;
  drafts: ContentDraft[];
  jobs: ModelJob[];
  seo: SeoSnapshot;
  reports: DeliverableReport[];
}

export interface BootstrapResponse {
  ok: boolean;
  bridge: { connected: boolean; error: string; toolIds: string[] };
  keywordPool?: { found: boolean; preview: string; lineCount: number; artifactId: string };
  projects: ProjectSummary[];
  probeEndpoints: Array<{ source: string; engineLabel: string; model: string; grounded: boolean }>;
  cmsCollections: string[];
  workspace: WorkspaceSnapshot | null;
}

export interface CostEstimateResult {
  promptCount: number;
  repeats: number;
  channels: string[];
  breakdown: Array<{ channel: string; calls: number; unitUsd: number; subtotalUsd: number; isScraper: boolean }>;
  estimatedCostUsd: number;
  balanceUsd: number | null;
  balanceError: string;
  sufficientBalance: boolean | null;
}

export interface PromptResearchResult {
  seeds: string[];
  country: string;
  platform: string;
  provenanceNote: string;
  candidates: Array<{
    promptText: string;
    seed: string;
    source: string;
    intentType: string;
    intentLabel: string;
    stage: string;
    country: string;
    aiSearchVolume: number;
    ownDomainCited: boolean;
    sources: CitationItem[];
  }>;
  topCitedDomains: Array<{ domain: string; count: number; isOwn: boolean }>;
  errors: string[];
}

export interface PromptExploreResult {
  promptText: string;
  country: string;
  exploredAt: string;
  results: Array<{
    channel: string;
    engine: string;
    channelType: string;
    status: string;
    errorMessage?: string;
    answer: string;
    citations: CitationItem[];
    fanOutQueries: string[];
    mentioned?: boolean;
    recommended?: boolean;
    citedOwnSite?: boolean;
    costUsd: number;
  }>;
}
