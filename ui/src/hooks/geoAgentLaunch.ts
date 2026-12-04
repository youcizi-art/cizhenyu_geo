import type { AgentLaunchRequest } from '../types/geo';

export interface GeoAgentLaunchActions {
  researchSeed: () => Promise<unknown>;
  knowledgeEntity: () => Promise<unknown>;
  authorityScout: () => Promise<unknown>;
  diagnosisPack: () => Promise<unknown>;
  gapPlan: () => Promise<unknown>;
  visibility: () => Promise<unknown>;
  techAudit: () => Promise<unknown>;
  monthlyReport: () => Promise<unknown>;
  content: (params: {
    promptId?: string;
    targetQuery: string;
    contentType: string;
    cmsCollection: string;
    preferBizModel: boolean;
  }) => Promise<unknown>;
  onMissingQuery: () => void;
  onUnknown: (kind: string) => void;
}

/** 缺口看板 → 一键拉起对应 GEO Agent / 工作台动作 */
export async function launchGeoAgent(req: AgentLaunchRequest, actions: GeoAgentLaunchActions) {
  switch (req.kind) {
    case 'research_seed':
      return actions.researchSeed();
    case 'knowledge_entity':
      return actions.knowledgeEntity();
    case 'authority_scout':
      return actions.authorityScout();
    case 'diagnosis_pack':
      return actions.diagnosisPack();
    case 'gap_plan':
      return actions.gapPlan();
    case 'visibility':
      return actions.visibility();
    case 'tech_audit':
      return actions.techAudit();
    case 'monthly_report':
      return actions.monthlyReport();
    case 'content':
      if (!req.targetQuery?.trim()) {
        actions.onMissingQuery();
        return;
      }
      return actions.content({
        promptId: req.promptId,
        targetQuery: req.targetQuery.trim(),
        contentType: req.contentType || 'comparison_guide',
        cmsCollection: 'article',
        preferBizModel: false,
      });
    default:
      actions.onUnknown(String((req as { kind?: string }).kind || ''));
  }
}

export function summarizeKnowledgePack(res: {
  mode: string;
  factCheck?: { score?: number; kbDocCount?: number; issues?: Array<{ severity?: string; issue?: string }> };
  schemaPlan?: { priorityPages?: unknown[] };
  brandKg?: { nodes?: unknown[] };
}) {
  return {
    mode: res.mode,
    factScore: Number(res.factCheck?.score || 0),
    kbDocCount: Number(res.factCheck?.kbDocCount || 0),
    issues: res.factCheck?.issues || [],
    schemaPageCount: Array.isArray(res.schemaPlan?.priorityPages)
      ? res.schemaPlan!.priorityPages!.length
      : 0,
    nodeCount: Array.isArray(res.brandKg?.nodes) ? res.brandKg!.nodes!.length : 0,
  };
}
