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
