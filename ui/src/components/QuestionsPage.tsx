import { useState } from 'react';
import type { ProjectProfile, TrackingPrompt } from '../types/geo';

interface QuestionsPageProps {
  profile: ProjectProfile;
  prompts: TrackingPrompt[];
  busyAction: string;
  onAddPrompt: (item: Partial<TrackingPrompt>) => void;
  onTogglePrompt: (id: string, patch: Partial<TrackingPrompt>) => void;
  onDeletePrompt: (id: string) => void;
  onFanoutPrompts: (countries: string[], preferBizModel: boolean) => void;
  onRunVisibility: () => void;
  onBuildResearchSeed?: () => void;
}

const ROLE_LABELS: Record<string, string> = {
  procurement: '采购负责人',
  engineer: '技术/工程师',
  distributor: '批发/代理商',
};

const STAGE_LABELS: Record<string, string> = {
  discovery: '刚了解产品',
  comparison: '对比选型',
  shortlist: '准备找工厂询价',
};

/**
 * 客户问题库：管理海外买家会在 ChatGPT / Perplexity 里提问的问题
 */
export function QuestionsPage({
  profile,
  prompts,
  busyAction,
  onAddPrompt,
  onTogglePrompt,
  onDeletePrompt,
  onFanoutPrompts,
  onRunVisibility,
  onBuildResearchSeed,
}: QuestionsPageProps) {
  const [newQuestion, setNewQuestion] = useState('');
  const [role, setRole] = useState('procurement');
  const [stage, setStage] = useState('comparison');
  const [country, setCountry] = useState(profile.targetCountries[0] || 'US');
  const [deepMode, setDeepMode] = useState(false);

  const handleAdd = () => {
    if (!newQuestion.trim()) return;
    onAddPrompt({
      promptText: newQuestion.trim(),
      persona: role,
      stage,
      country: country.trim().toUpperCase() || 'US',
    });
    setNewQuestion('');
  };

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">问题与 Prompt</h1>
          <p className="gf-page-desc">
            研究用户向 AI 提出的自然语言问题（非仅关键词）。裂变后可写入意图分类与选题规划工件。
          </p>
        </div>
        <div className="gf-row">
          <button
            type="button"
            className="gf-btn"
            disabled={prompts.length === 0 || Boolean(busyAction)}
            onClick={onBuildResearchSeed}
          >
            {busyAction === 'researchSeed' ? '写入中…' : '写入意图/选题工件'}
          </button>
          <button
            type="button"
            className="gf-btn"
            disabled={prompts.length === 0 || busyAction === 'visibilityRun'}
            onClick={onRunVisibility}
          >
            {busyAction === 'visibilityRun' ? '检测中…' : '用这些问题跑 AI 监测'}
          </button>
          <button
            type="button"
            className="gf-btn primary"
            disabled={busyAction === 'fanout'}
            onClick={() => onFanoutPrompts(profile.targetCountries, deepMode)}
          >
            {busyAction === 'fanout' ? '正在生成…' : 'AI 裂变客户问题'}
          </button>
        </div>
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-between" style={{ marginBottom: 10 }}>
          <strong style={{ fontSize: 14 }}>手动添加一条客户常问的问题</strong>
          <label style={{ fontSize: 12, color: '#6b7280', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <input type="checkbox" checked={deepMode} onChange={(e) => setDeepMode(e.target.checked)} />
            生成时启用深度调研模式（耗时稍长，结合行业搜索数据）
          </label>
        </div>
        <div className="gf-row">
          <input
            className="gf-input"
            style={{ flex: 1, minWidth: 260 }}
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
            placeholder="例如：Who are reliable ISO 9001 CNC aluminum parts manufacturers shipping to Germany?"
          />
          <select className="gf-select" style={{ width: 135 }} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="procurement">采购负责人</option>
            <option value="engineer">技术/工程师</option>
            <option value="distributor">批发/代理商</option>
          </select>
          <select className="gf-select" style={{ width: 145 }} value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="discovery">刚了解产品</option>
            <option value="comparison">对比选型</option>
            <option value="shortlist">准备找工厂询价</option>
          </select>
          <input
            className="gf-input"
            style={{ width: 72 }}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="US"
            title="目标出口国家缩写，如 US / DE / GB"
          />
          <button type="button" className="gf-btn primary" onClick={handleAdd} disabled={!newQuestion.trim()}>
            添加
          </button>
        </div>
      </div>

      <div className="gf-card">
        <div className="gf-between" style={{ marginBottom: 12 }}>
          <strong style={{ fontSize: 14 }}>已收录的客户问题（共 {prompts.length} 条）</strong>
          <span style={{ fontSize: 12, color: '#9ca3af' }}>勾选启用后会参与每次 AI 推荐检测</span>
        </div>

        {prompts.length === 0 ? (
          <div className="gf-empty">
            还没有任何客户问题。点击右上角「AI 自动生成客户问题」，10 秒即可生成一批真实买家提问。
          </div>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th style={{ width: 52 }}>监测</th>
                <th>客户会问 AI 的问题</th>
                <th style={{ width: 150 }}>提问角色 / 阶段</th>
                <th style={{ width: 80 }}>国家</th>
                <th style={{ width: 110 }}>最近推荐结果</th>
                <th style={{ width: 80 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {prompts.map((p) => (
                <tr key={p.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      onChange={(e) => onTogglePrompt(p.id, { enabled: e.target.checked })}
                    />
                  </td>
                  <td style={{ fontWeight: 500 }}>{p.promptText}</td>
                  <td>
                    <div>{ROLE_LABELS[p.persona] || p.persona}</div>
                    <div style={{ fontSize: 12, color: '#9ca3af' }}>{STAGE_LABELS[p.stage] || p.stage}</div>
                  </td>
                  <td><span className="gf-pill info">{p.country}</span></td>
                  <td>
                    {p.lastCheckedAt ? (
                      <span className={`gf-pill ${p.latestMentioned ? 'ok' : 'warn'}`}>
                        {p.latestMentioned ? `有推荐 (${p.latestScore}分)` : '未被推荐'}
                      </span>
                    ) : (
                      <span style={{ fontSize: 12, color: '#9ca3af' }}>未检测</span>
                    )}
                  </td>
                  <td>
                    <button type="button" className="gf-btn sm" onClick={() => onDeletePrompt(p.id)}>
                      删除
                    </button>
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
