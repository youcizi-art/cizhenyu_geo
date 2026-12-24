import type { TabKey } from './geo';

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

export interface DailyDiagnosisReport {
  projectId: string;
  brandName: string;
  siteUrl: string;
  days: number;
  includePaidDfs: boolean;
  createdAt: string;
  durationMs: number;
  summary: {
    redCount: number;
    yellowCount: number;
    greenCount: number;
    connectedCount: number;
    totalSources: number;
  };
  kpis: Array<{ key: string; label: string; value: string; sub: string }>;
  alerts: Array<{
    level: 'red' | 'yellow' | 'green';
    module: string;
    title: string;
    detail: string;
    actionLabel: string;
    actionTab: TabKey | '';
  }>;
  sources: Array<{
    id: string;
    name: string;
    status: 'ok' | 'unconfigured' | 'error' | 'skipped';
    summary: string;
    data: Record<string, unknown> | null;
  }>;
}

export interface DiagnosisPillarCard {
  key: 'seo_onsite' | 'seo_offsite' | 'geo_tech' | 'geo_visibility';
  label: string;
  score: number | null;
  status: 'ok' | 'partial' | 'unknown' | 'planned';
  summary: string;
}

export interface OffsiteDiagnosisPayload {
  domain: string;
  checkedAt: string;
  includePaidDfs: boolean;
  seoOffsite: {
    status: 'ok' | 'partial' | 'unknown';
    score: number | null;
    summary: string;
    backlinks: {
      rank: number;
      backlinks: number;
      referringDomains: number;
      referringMainDomains: number;
      brokenBacklinks: number;
      brokenPages: number;
      dofollowRatio: number | null;
      blPerDomain: number;
    } | null;
    rankOverview: {
      organicCount: number;
      etv: number;
      top10: number;
      isNew: number;
      isLost: number;
    } | null;
    competitorBench: Array<{ domain: string; rank: number; referringMainDomains: number; backlinks: number }>;
    webMentions: {
      engine: string;
      query: string;
      hitCount: number;
      uniqueDomainsCount: number;
      domains: string[];
      samples: Array<{ url: string; title: string; snippet: string }>;
    } | null;
    issues: Array<{ level: 'fail' | 'warn'; title: string; action: string }>;
    errors: string[];
  };
  geoOffsiteTech: {
    status: 'ok' | 'partial' | 'unknown';
    score: number | null;
    summary: string;
    bingIndex: {
      siteUrl: string;
      indexedPages: number;
      crawlErrors: number;
      sitemapCount: number;
      checkedUrls: Array<{ url: string; indexed: boolean; httpStatus: number; lastCrawled: string }>;
      unindexedUrls: string[];
    } | null;
    sameAsAudit: Array<{ url: string; domain: string; status: number; reachable: boolean; reciprocal: boolean }>;
    thirdPartyCarriers: Array<{ key: string; label: string; ok: boolean; count: number; topUrl: string; engine: string }>;
    citationGap: {
      keyword: string;
      totalTopDomains: number;
      coveredCount: number;
      coveragePct: number;
      missingDomains: Array<{ domain: string; mentions: number }>;
    } | null;
    issues: Array<{ level: 'fail' | 'warn'; title: string; action: string }>;
    errors: string[];
  };
}

export interface AgentDiagnosisEvidence {
  tool: string;
  action: string;
  urlOrQuery: string;
  finding: string;
}

export interface AgentDiagnosisIssue {
  priority: 'P0' | 'P1' | 'P2' | string;
  category: string;
  title: string;
  evidenceRef: string;
  action: string;
}

export interface AgentDiagnosisPayload {
  kind?: 'agent_diagnosis';
  generatedAt?: string;
  targetUrl?: string;
  mode?: 'site' | 'single' | string;
  source?: string;
  bizRunId?: string;
  toolsUsed?: string[];
  priorRuleEngineSummary?: Record<string, unknown> | null;
  diagnosis: {
    summary: string;
    evidence: AgentDiagnosisEvidence[];
    issues: AgentDiagnosisIssue[];
    recommendations: string[];
    limitations: string[];
    [key: string]: unknown;
  };
  techAuditPlan?: Record<string, unknown> | null;
  gapPlan?: {
    diagnosisSummary?: string;
    actions?: Array<{
      priority?: string;
      title?: string;
      targetQuery?: string;
      recommendedType?: string;
      rationale?: string;
    }>;
  } | null;
}

export interface SiteDiagnosisReport {
  projectId: string;
  mode?: 'site' | 'single';
  targetUrl: string;
  hostname: string;
  createdAt: string;
  durationMs: number;
  totalScore: number;
  pillarScores?: { seoOnSite: number; geoOnSite: number };
  pillars?: DiagnosisPillarCard[];
  offsite?: OffsiteDiagnosisPayload | null;
  recommendedAssets?: { llmsTxt: string; jsonLd: string };
  botProbes?: Array<{ bot: string; status: number; ok: boolean; blocked: boolean }>;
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
    renderedWords?: number | null;
    ssrRatio?: number | null;
    readingMinutes?: number;
    h1Count?: number;
    h2Count?: number;
    title: string;
    description: string;
    h1: string;
    htmlLang: string;
    schemaTypes: string[];
    sameAsLinks?: string[];
    aiDirectives?: string[];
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
