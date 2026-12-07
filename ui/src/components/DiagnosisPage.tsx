import { useEffect, useState } from 'react';
import { geoApi } from '../api/geoApi';
import type { ProjectProfile, TabKey, WorkspaceSnapshot } from '../types/geo';

interface DiagnosisPageProps {
  workspace: WorkspaceSnapshot;
  busyAction: string;
  onSaveProfile: (patch: Partial<ProjectProfile>) => void;
  onRunAudit: (url?: string) => void;
  onRunQuickMonitor: () => void;
  onBuildDiagnosisPack: () => void;
  onRunGapPlan: () => void;
  onNavigate: (tab: TabKey) => void;
}

export function DiagnosisPage({
  workspace,
  busyAction,
  onSaveProfile,
  onRunAudit,
  onRunQuickMonitor,
  onBuildDiagnosisPack,
  onRunGapPlan,
  onNavigate,
}: DiagnosisPageProps) {
  const { profile, latestAudit, insights, prompts, reports } = workspace;
  const [brandName, setBrandName] = useState(profile.brandName || '');
  const [siteUrl, setSiteUrl] = useState(profile.siteUrl || '');

  useEffect(() => {
    setBrandName(profile.brandName || '');
    setSiteUrl(profile.siteUrl || '');
  }, [profile.brandName, profile.siteUrl, profile.projectId]);

  const canDiagnose = Boolean(brandName.trim() && siteUrl.trim());
  const dirty = brandName.trim() !== (profile.brandName || '').trim() || siteUrl.trim() !== (profile.siteUrl || '').trim();
  const m = insights.metrics;
  const diagReports = reports.filter((r) => r.reportType === 'diagnosis');

  const ensureSaved = (fn: () => void) => {
    if (!canDiagnose) return;
    if (dirty) onSaveProfile({ brandName: brandName.trim(), siteUrl: siteUrl.trim() });
    fn();
  };

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">01 · AI 搜索现状诊断</h1>
          <p className="gf-page-desc">基于真实多通道采样、竞品引用对比与多页技术审计，输出可导出交付客户的初始诊断报告包。</p>
        </div>
        <div className="gf-row">
          <button type="button" className="gf-btn" disabled={Boolean(busyAction) || !canDiagnose} onClick={() => ensureSaved(() => onRunAudit(siteUrl.trim()))}>
            {busyAction === 'techAudit' ? '审计中…' : '1. 多页技术审计'}
          </button>
          <button type="button" className="gf-btn" disabled={Boolean(busyAction) || !canDiagnose || !prompts.length} onClick={() => ensureSaved(onRunQuickMonitor)}>
            {busyAction === 'monitorRun' ? '监测中…' : '2. 执行初轮采样'}
          </button>
          <button type="button" className="gf-btn primary" disabled={Boolean(busyAction) || !canDiagnose} onClick={() => ensureSaved(onBuildDiagnosisPack)}>
            {busyAction === 'diagnosisPack' ? '生成中…' : '3. 生成诊断报告包'}
          </button>
          <button type="button" className="gf-btn" disabled={Boolean(busyAction)} onClick={onRunGapPlan}>
            {busyAction === 'gapPlan' ? '执行中…' : '拉起 geo-audit'}
          </button>
        </div>
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={{ flex: 1, minWidth: 200 }}>
            <div className="gf-label">诊断品牌名</div>
            <input className="gf-input" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="如 ApexCNC" />
          </label>
          <label style={{ flex: 1.4, minWidth: 240 }}>
            <div className="gf-label">独立站官网 URL</div>
            <input className="gf-input" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="https://example.com" />
          </label>
          <button type="button" className="gf-btn primary" disabled={Boolean(busyAction) || !canDiagnose || !dirty} onClick={() => onSaveProfile({ brandName: brandName.trim(), siteUrl: siteUrl.trim() })}>
            保存对象
          </button>
        </div>
        <p className="gf-help" style={{ marginTop: 8, marginBottom: 0 }}>
          当前题库 {prompts.length} 条 · 有效样本 {m.validSamples} 条（失败 {m.errorSamples} 条不计入分母）
          {!prompts.length ? ' · 请先前往「问题与 Prompt」挖掘真实问题。' : ''}
        </p>
      </div>

      <div className="gf-kpi-row" style={{ marginBottom: 16 }}>
        <div className="gf-kpi-card">
          <div className="gf-kpi-top"><span>提及率（95% CI）</span></div>
          <div className="gf-kpi-num">{m.mentionRate.rate != null ? `${m.mentionRate.rate}%` : '—'}</div>
          <div className="gf-kpi-foot">{m.mentionRate.low != null ? `${m.mentionRate.low}% – ${m.mentionRate.high}%` : '待采样'}</div>
        </div>
        <div className="gf-kpi-card">
          <div className="gf-kpi-top"><span>官网引用率</span></div>
          <div className="gf-kpi-num">{m.citationRate.rate != null ? `${m.citationRate.rate}%` : '—'}</div>
          <div className="gf-kpi-foot">被引页面 {m.citedOwnPageCount} 个</div>
        </div>
        <div className="gf-kpi-card">
          <div className="gf-kpi-top"><span>空白机会</span></div>
          <div className="gf-kpi-num">{insights.opportunities.length}</div>
          <div className="gf-kpi-foot"><button type="button" className="gf-btn sm" onClick={() => onNavigate('monitor')}>查看明细</button></div>
        </div>
        <div className="gf-kpi-card">
          <div className="gf-kpi-top"><span>技术可读性</span></div>
          <div className="gf-kpi-num">{latestAudit ? latestAudit.totalScore : '—'}</div>
          <div className="gf-kpi-foot"><button type="button" className="gf-btn sm" onClick={() => onNavigate('tech')}>查看审计</button></div>
        </div>
      </div>

      {insights.battlecards.length > 0 && (
        <div className="gf-card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>竞争对手 AI 声量份额（Share of Voice）</h3>
          <table className="gf-table">
            <thead>
              <tr>
                <th>品牌 / 竞品</th>
                <th>总提及次数</th>
                <th>已验证引用源（含链接）</th>
                <th>声量占比</th>
              </tr>
            </thead>
            <tbody>
              {insights.battlecards.map((b) => (
                <tr key={b.name}>
                  <td><strong>{b.name}</strong> {b.isOwn ? <span className="gf-pill ok">我方</span> : null}</td>
                  <td>{b.mentions}</td>
                  <td>{b.verifiedMentions}</td>
                  <td>{b.sharePercent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="gf-card">
        <h3 style={{ marginTop: 0 }}>历史诊断报告交付件（支持打印 PDF / Markdown）</h3>
        {diagReports.length === 0 ? (
          <p className="gf-help">尚未生成诊断报告包，点击右上角「生成诊断报告包」即可归档并导出。</p>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th>报告标题</th>
                <th>摘要</th>
                <th style={{ width: 145 }}>时间</th>
                <th style={{ width: 150 }}>导出</th>
              </tr>
            </thead>
            <tbody>
              {diagReports.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.title}</strong></td>
                  <td style={{ fontSize: 12 }}>{r.summary}</td>
                  <td style={{ fontSize: 12 }}>{new Date(r.createdAt).toLocaleString()}</td>
                  <td>
                    <div className="gf-row">
                      <a className="gf-btn sm primary" href={geoApi.reportExportUrl(workspace.projectId, r.id, 'html')} target="_blank" rel="noreferrer">HTML</a>
                      <a className="gf-btn sm" href={geoApi.reportExportUrl(workspace.projectId, r.id, 'md')} target="_blank" rel="noreferrer">MD</a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
