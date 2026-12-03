import { useEffect, useState } from 'react';
import type { ProjectProfile, TrackingPrompt } from '../types/geo';

interface TruthPromptsViewProps {
  profile: ProjectProfile;
  prompts: TrackingPrompt[];
  bridgeConnected: boolean;
  busyAction: string;
  onSaveProfile: (patch: Partial<ProjectProfile>) => void;
  onSyncArtifacts: () => void;
  onExtractSite: (siteUrl: string) => void;
  onPublishTruth: () => void;
  onAddPrompt: (item: Partial<TrackingPrompt>) => void;
  onTogglePrompt: (id: string, patch: Partial<TrackingPrompt>) => void;
  onDeletePrompt: (id: string) => void;
  onFanoutPrompts: (countries: string[], preferBizModel: boolean) => void;
}

function linesToList(raw: string): string[] {
  return raw
    .split(/[\r\n,，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 企业可信事实底座（防幻觉锚点）与海外买家多角色提问矩阵管理页
 */
export function TruthPromptsView({
  profile,
  prompts,
  bridgeConnected,
  busyAction,
  onSaveProfile,
  onSyncArtifacts,
  onExtractSite,
  onPublishTruth,
  onAddPrompt,
  onTogglePrompt,
  onDeletePrompt,
  onFanoutPrompts,
}: TruthPromptsViewProps) {
  const [brandName, setBrandName] = useState(profile.brandName);
  const [aliasesRaw, setAliasesRaw] = useState(profile.brandAliases.join(', '));
  const [siteUrl, setSiteUrl] = useState(profile.siteUrl);
  const [siteKey, setSiteKey] = useState(profile.siteKey);
  const [industry, setIndustry] = useState(profile.industry);
  const [countriesRaw, setCountriesRaw] = useState(profile.targetCountries.join(', '));
  const [productsRaw, setProductsRaw] = useState(profile.coreProducts.join('\n'));
  const [certsRaw, setCertsRaw] = useState(profile.certifications.join(', '));
  const [factsRaw, setFactsRaw] = useState(profile.verifiedFacts.join('\n'));
  const [competitorsRaw, setCompetitorsRaw] = useState(profile.competitors.join('\n'));
  const [scheduleHours, setScheduleHours] = useState(profile.scheduleHours);

  const [newPromptText, setNewPromptText] = useState('');
  const [newPersona, setNewPersona] = useState('procurement');
  const [newStage, setNewStage] = useState('comparison');
  const [newCountry, setNewCountry] = useState('US');
  const [preferBizModel, setPreferBizModel] = useState(false);

  useEffect(() => {
    setBrandName(profile.brandName);
    setAliasesRaw(profile.brandAliases.join(', '));
    setSiteUrl(profile.siteUrl);
    setSiteKey(profile.siteKey);
    setIndustry(profile.industry);
    setCountriesRaw(profile.targetCountries.join(', '));
    setProductsRaw(profile.coreProducts.join('\n'));
    setCertsRaw(profile.certifications.join(', '));
    setFactsRaw(profile.verifiedFacts.join('\n'));
    setCompetitorsRaw(profile.competitors.join('\n'));
    setScheduleHours(profile.scheduleHours);
  }, [profile]);

  const handleSave = () => {
    onSaveProfile({
      brandName: brandName.trim(),
      brandAliases: linesToList(aliasesRaw),
      siteUrl: siteUrl.trim(),
      siteKey: siteKey.trim(),
      industry: industry.trim(),
      targetCountries: linesToList(countriesRaw).map((c) => c.toUpperCase()),
      coreProducts: productsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      certifications: linesToList(certsRaw),
      verifiedFacts: factsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      competitors: linesToList(competitorsRaw),
      scheduleHours: Number(scheduleHours || 0),
    });
  };

  const handleManualAdd = () => {
    if (!newPromptText.trim()) return;
    onAddPrompt({
      promptText: newPromptText.trim(),
      persona: newPersona,
      stage: newStage,
      country: newCountry.trim().toUpperCase() || 'US',
    });
    setNewPromptText('');
  };

  return (
    <div className="geo-grid-2">
      <div className="geo-card">
        <div className="geo-card-header">
          <h3 className="geo-card-title">企业可信事实底座（AI 内容防幻觉锚点）</h3>
          <div className="geo-actions-row">
            <button
              type="button"
              className="geo-btn sm"
              disabled={!bridgeConnected || Boolean(busyAction)}
              onClick={onSyncArtifacts}
              title="从磁帧鱼业务模型工件池自动读取《客户资料档案》《产品报告》《竞品名单》"
            >
              从项目工件池同步
            </button>
            <button
              type="button"
              className="geo-btn sm"
              disabled={!siteUrl.trim() || Boolean(busyAction)}
              onClick={() => onExtractSite(siteUrl)}
            >
              从官网提取线索
            </button>
          </div>
        </div>

        <div className="geo-grid-2" style={{ gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 0 }}>
          <div className="geo-field">
            <label>英文/国际品牌名称（Brand Name）</label>
            <input
              className="geo-input"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="例如：ApexCNC Precision"
            />
          </div>
          <div className="geo-field">
            <label>品牌别名 / 缩写（逗号分隔）</label>
            <input
              className="geo-input"
              value={aliasesRaw}
              onChange={(e) => setAliasesRaw(e.target.value)}
              placeholder="ApexCNC, Apex Machining"
            />
          </div>
        </div>

        <div className="geo-grid-2" style={{ gridTemplateColumns: '2fr 1fr', gap: 12, marginBottom: 0 }}>
          <div className="geo-field">
            <label>外贸独立站官网 URL</label>
            <input
              className="geo-input"
              value={siteUrl}
              onChange={(e) => setSiteUrl(e.target.value)}
              placeholder="https://www.your-export-site.com"
            />
          </div>
          <div className="geo-field">
            <label>绑定 CMS 站点标识 (siteKey)</label>
            <input
              className="geo-input"
              value={siteKey}
              onChange={(e) => setSiteKey(e.target.value)}
              placeholder="例如：apexcnc"
            />
          </div>
        </div>

        <div className="geo-grid-2" style={{ gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 0 }}>
          <div className="geo-field">
            <label>所属制造/外贸细分行业</label>
            <input
              className="geo-input"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="CNC Aerospace Machining"
            />
          </div>
          <div className="geo-field">
            <label>出口目标国代码（逗号分隔）</label>
            <input
              className="geo-input"
              value={countriesRaw}
              onChange={(e) => setCountriesRaw(e.target.value)}
              placeholder="US, DE, GB, CA"
            />
          </div>
          <div className="geo-field">
            <label>自动巡检周期</label>
            <select
              className="geo-select"
              value={scheduleHours}
              onChange={(e) => setScheduleHours(Number(e.target.value))}
            >
              <option value={0}>仅手动触发</option>
              <option value={24}>每天自动巡检 (24h)</option>
              <option value={72}>每 3 天巡检 (72h)</option>
              <option value={168}>每周自动巡检 (168h)</option>
            </select>
          </div>
        </div>

        <div className="geo-field">
          <label>已获真实国际认证资质（逗号分隔，质量门禁将据此拦截冒用证书）</label>
          <input
            className="geo-input"
            value={certsRaw}
            onChange={(e) => setCertsRaw(e.target.value)}
            placeholder="ISO 9001, IATF 16949, CE, RoHS"
          />
        </div>

        <div className="geo-field">
          <label>主营核心产品线（每行一项）</label>
          <textarea
            className="geo-textarea"
            value={productsRaw}
            onChange={(e) => setProductsRaw(e.target.value)}
            placeholder={'5-Axis CNC Aluminum Parts\nCustom Titanium Medical Implants Machining'}
          />
        </div>

        <div className="geo-field">
          <label>经核实的工厂硬实力与贸易参数（每行一条：公差、MOQ、交期、设备产能）</label>
          <textarea
            className="geo-textarea"
            value={factsRaw}
            onChange={(e) => setFactsRaw(e.target.value)}
            placeholder={'±0.005mm precision tolerance verified by Zeiss CMM\nRapid prototyping lead time within 5-7 business days'}
          />
        </div>

        <div className="geo-field">
          <label>海外主要竞品域名或品牌（每行或逗号分隔，用于声量对比与引用空白发现）</label>
          <input
            className="geo-input"
            value={competitorsRaw}
            onChange={(e) => setCompetitorsRaw(e.target.value)}
            placeholder="xometry.com, protolabs.com, hubs.com"
          />
        </div>

        <div className="geo-actions-row">
          <button
            type="button"
            className="geo-btn primary"
            disabled={Boolean(busyAction)}
            onClick={handleSave}
          >
            保存企业事实档案
          </button>
          <button
            type="button"
            className="geo-btn"
            disabled={!bridgeConnected || Boolean(busyAction)}
            onClick={onPublishTruth}
          >
            归档至项目工件池
          </button>
        </div>
      </div>

      <div className="geo-card">
        <div className="geo-card-header">
          <h3 className="geo-card-title">海外买家多角色 AI 提问矩阵 ({prompts.length})</h3>
          <div className="geo-actions-row">
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={preferBizModel}
                onChange={(e) => setPreferBizModel(e.target.checked)}
              />
              调用随包无头业务模型深度裂变
            </label>
            <button
              type="button"
              className="geo-btn emerald sm"
              disabled={Boolean(busyAction)}
              onClick={() => onFanoutPrompts(linesToList(countriesRaw).map((c) => c.toUpperCase()), preferBizModel)}
            >
              {busyAction === 'fanout' ? '正在裂变…' : '✨ AI 多角色提问裂变'}
            </button>
          </div>
        </div>

        <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, marginBottom: 14, border: '1px solid #e2e8f0' }}>
          <div className="geo-field" style={{ marginBottom: 8 }}>
            <label>手动添加高购买意图买家提问（建议使用无品牌采购英文提问）</label>
            <input
              className="geo-input"
              value={newPromptText}
              onChange={(e) => setNewPromptText(e.target.value)}
              placeholder="Who are reliable ISO 9001 CNC aluminum machining suppliers shipping to Germany?"
            />
          </div>
          <div className="geo-actions-row">
            <select className="geo-select" style={{ width: 150 }} value={newPersona} onChange={(e) => setNewPersona(e.target.value)}>
              <option value="procurement">采购总监 (Procurement)</option>
              <option value="engineer">研发工程师 (Engineer)</option>
              <option value="distributor">进口分销商 (Distributor)</option>
            </select>
            <select className="geo-select" style={{ width: 140 }} value={newStage} onChange={(e) => setNewStage(e.target.value)}>
              <option value="discovery">品类探索</option>
              <option value="comparison">方案横评</option>
              <option value="shortlist">供应商短名单</option>
            </select>
            <input
              className="geo-input"
              style={{ width: 76 }}
              value={newCountry}
              onChange={(e) => setNewCountry(e.target.value)}
              placeholder="US"
            />
            <button type="button" className="geo-btn sm primary" onClick={handleManualAdd}>
              添加提问
            </button>
          </div>
        </div>

        {prompts.length === 0 ? (
          <div className="geo-empty">
            当前尚未配置追踪提问。保存左侧企业事实后点击右上角「AI 多角色提问裂变」即可一键生成。
          </div>
        ) : (
          <div style={{ maxHeight: 540, overflowY: 'auto' }}>
            <table className="geo-table">
              <thead>
                <tr>
                  <th>启用</th>
                  <th>买家搜索提问</th>
                  <th>角色 / 市场</th>
                  <th>最新得分</th>
                  <th>操作</th>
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
                    <td>{p.promptText}</td>
                    <td>
                      <span className="geo-pill info">{p.country}</span>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                        {p.persona} · {p.stage}
                      </div>
                    </td>
                    <td>
                      {p.lastCheckedAt ? (
                        <span className={`geo-pill ${p.latestMentioned ? 'ok' : 'warn'}`}>
                          {p.latestScore} 分
                        </span>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: 12 }}>未测</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="geo-btn sm"
                        onClick={() => onDeletePrompt(p.id)}
                      >
                        移除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
