import type { AgentDiagnosisPayload } from '../types/diagnosis';

interface AgentDiagnosisViewProps {
  reportId?: string;
  title?: string;
  createdAt?: string;
  payload: AgentDiagnosisPayload;
}

function priorityTone(priority: string): string {
  const p = String(priority || '').toUpperCase();
  if (p === 'P0') return 'danger';
  if (p === 'P1') return 'warn';
  return 'info';
}

export function isAgentDiagnosisPayload(payload: unknown): payload is AgentDiagnosisPayload {
  if (!payload || typeof payload !== 'object') return false;
  const d = (payload as AgentDiagnosisPayload).diagnosis;
  return Boolean(
    d &&
      typeof d === 'object' &&
      typeof d.summary === 'string' &&
      Array.isArray(d.evidence) &&
      Array.isArray(d.issues) &&
      Array.isArray(d.recommendations) &&
      Array.isArray(d.limitations)
  );
}

export function AgentDiagnosisView({ title, createdAt, payload }: AgentDiagnosisViewProps) {
  const { diagnosis, gapPlan, toolsUsed, targetUrl, mode, priorRuleEngineSummary } = payload;
  const actions = Array.isArray(gapPlan?.actions) ? gapPlan.actions : [];

  return (
    <section className="dx-card dx-agent-report">
      <div className="dx-section-head">
        <div>
          <div className="dx-hero-eyebrow" style={{ marginBottom: 6 }}>Agent 诊断 · 工具实测</div>
          <h3 className="dx-section-title" style={{ margin: 0 }}>{title || 'Agent 诊断报告'}</h3>
          <p className="dx-section-sub" style={{ marginTop: 6 }}>
            {targetUrl ? `目标：${targetUrl}` : ''}
            {mode ? ` · 模式：${mode === 'site' ? '整站' : '单页'}` : ''}
            {createdAt ? ` · ${new Date(createdAt).toLocaleString()}` : ''}
          </p>
        </div>
        <span className="gf-pill info">九维打分请以规则引擎「开始诊断」为准</span>
      </div>

      <p style={{ fontSize: 14.5, lineHeight: 1.7, color: '#0f172a', margin: '0 0 18px' }}>{diagnosis.summary}</p>

      {Array.isArray(toolsUsed) && toolsUsed.length > 0 ? (
        <div className="gf-row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
          {toolsUsed.map((t) => (
            <span key={t} className="gf-pill">{t}</span>
          ))}
        </div>
      ) : null}

      {priorRuleEngineSummary && typeof priorRuleEngineSummary === 'object' ? (
        <div className="dx-card" style={{ marginBottom: 18, padding: 14, background: '#f8fafc' }}>
          <strong style={{ fontSize: 13 }}>已注入最近规则体检摘要作上下文</strong>
          <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 4 }}>
            {(priorRuleEngineSummary as { title?: string }).title || '规则引擎报告'}
            {(priorRuleEngineSummary as { totalScore?: number }).totalScore != null
              ? ` · ${String((priorRuleEngineSummary as { totalScore?: number }).totalScore)} 分`
              : ''}
          </div>
        </div>
      ) : null}

      <div className="dx-agent-grid">
        <div>
          <h4 className="dx-agent-block-title">工具证据</h4>
          <ul className="dx-agent-list">
            {diagnosis.evidence.map((ev, i) => (
              <li key={`${ev.tool}-${i}`}>
                <div className="dx-agent-list-head">
                  <strong>{ev.tool}</strong>
                  <span>{ev.action}</span>
                </div>
                <div className="dx-agent-mono">{ev.urlOrQuery}</div>
                <p>{ev.finding}</p>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h4 className="dx-agent-block-title">问题与行动</h4>
          <ul className="dx-agent-list">
            {diagnosis.issues.map((issue, i) => (
              <li key={`${issue.title}-${i}`}>
                <div className="dx-agent-list-head">
                  <span className={`gf-pill ${priorityTone(issue.priority)}`}>{issue.priority || 'P2'}</span>
                  <strong>{issue.title}</strong>
                </div>
                <div style={{ fontSize: 12.5, color: '#64748b' }}>
                  {issue.category}
                  {issue.evidenceRef ? ` · 证据：${issue.evidenceRef}` : ''}
                </div>
                <p>{issue.action}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {diagnosis.recommendations.length > 0 ? (
        <div style={{ marginTop: 18 }}>
          <h4 className="dx-agent-block-title">建议清单</h4>
          <ol className="dx-agent-olist">
            {diagnosis.recommendations.map((rec, i) => (
              <li key={i}>{rec}</li>
            ))}
          </ol>
        </div>
      ) : null}

      {actions.length > 0 ? (
        <div style={{ marginTop: 18 }}>
          <h4 className="dx-agent-block-title">夺位行动（gap plan）</h4>
          {gapPlan?.diagnosisSummary ? (
            <p style={{ fontSize: 13.5, color: '#334155', margin: '0 0 10px' }}>{gapPlan.diagnosisSummary}</p>
          ) : null}
          <ul className="dx-agent-list">
            {actions.map((a, i) => (
              <li key={i}>
                <div className="dx-agent-list-head">
                  <span className={`gf-pill ${priorityTone(String(a.priority || 'P2'))}`}>{a.priority || 'P2'}</span>
                  <strong>{a.title}</strong>
                </div>
                {a.targetQuery ? <div className="dx-agent-mono">{a.targetQuery}</div> : null}
                <p>{a.rationale}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {diagnosis.limitations.length > 0 ? (
        <div style={{ marginTop: 18, padding: 14, background: '#fffbeb', borderRadius: 10, border: '1px solid #fde68a' }}>
          <h4 className="dx-agent-block-title" style={{ marginTop: 0 }}>局限与未测项</h4>
          <ul className="dx-agent-olist" style={{ margin: 0, paddingLeft: 18 }}>
            {diagnosis.limitations.map((lim, i) => (
              <li key={i}>{lim}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
