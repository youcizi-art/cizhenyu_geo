import { useEffect, useState } from 'react';
import type { ProjectProfile } from '../types/geo';

interface BrandSettingsPageProps {
  profile: ProjectProfile;
  bridgeConnected: boolean;
  busyAction: string;
  onSaveProfile: (patch: Partial<ProjectProfile>) => void;
  onSyncArtifacts: () => void;
  onExtractSite: (siteUrl: string) => void;
  onPublishTruth: () => void;
}

function splitClean(raw: string): string[] {
  return raw
    .split(/[\r\n,，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 品牌资料页：维护企业真实产品、资质与同行名单，作为 AI 写文章防胡编乱造的唯一事实依据
 */
export function BrandSettingsPage({
  profile,
  bridgeConnected,
  busyAction,
  onSaveProfile,
  onSyncArtifacts,
  onExtractSite,
  onPublishTruth,
}: BrandSettingsPageProps) {
  const [brandName, setBrandName] = useState(profile.brandName);
  const [aliasesRaw, setAliasesRaw] = useState(profile.brandAliases.join(', '));
  const [siteUrl, setSiteUrl] = useState(profile.siteUrl);
  const [crmSiteId, setCrmSiteId] = useState(profile.crmSiteId || '');
  const [gscProperty, setGscProperty] = useState(profile.gscProperty || '');
  const [industry, setIndustry] = useState(profile.industry);
  const [countriesRaw, setCountriesRaw] = useState(profile.targetCountries.join(', '));
  const [productsRaw, setProductsRaw] = useState(profile.coreProducts.join('\n'));
  const [certsRaw, setCertsRaw] = useState(profile.certifications.join(', '));
  const [factsRaw, setFactsRaw] = useState(profile.verifiedFacts.join('\n'));
  const [competitorsRaw, setCompetitorsRaw] = useState(profile.competitors.join('\n'));
  const [scheduleHours, setScheduleHours] = useState(profile.scheduleHours);

  useEffect(() => {
    setBrandName(profile.brandName);
    setAliasesRaw(profile.brandAliases.join(', '));
    setSiteUrl(profile.siteUrl);
    setCrmSiteId(profile.crmSiteId || '');
    setGscProperty(profile.gscProperty || '');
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
      brandAliases: splitClean(aliasesRaw),
      siteUrl: siteUrl.trim(),
      crmSiteId: crmSiteId.trim(),
      gscProperty: gscProperty.trim(),
      industry: industry.trim(),
      targetCountries: splitClean(countriesRaw).map((c) => c.toUpperCase()),
      coreProducts: productsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      certifications: splitClean(certsRaw),
      verifiedFacts: factsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      competitors: splitClean(competitorsRaw),
      scheduleHours: Number(scheduleHours || 0),
    });
  };

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">连接与资料</h1>
          <p className="gf-page-desc">
            绑定 CMS / CRM 站点，并登记可核验的产品与资质。成文优先引用 CRM 知识库证据；本地资料仅作补充缓存。
          </p>
        </div>
        <div className="gf-row">
          <button
            type="button"
            className="gf-btn"
            disabled={!bridgeConnected || Boolean(busyAction)}
            onClick={onSyncArtifacts}
          >
            从磁帧鱼项目资料导入
          </button>
          <button
            type="button"
            className="gf-btn"
            disabled={!siteUrl.trim() || Boolean(busyAction)}
            onClick={() => onExtractSite(siteUrl)}
          >
            从官网自动抓取
          </button>
          <button type="button" className="gf-btn primary" disabled={Boolean(busyAction)} onClick={handleSave}>
            保存品牌资料
          </button>
        </div>
      </div>

      <div className="gf-topic-grid">
        <div className="gf-card">
          <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 14 }}>基本信息与官网</div>

          <div className="gf-field">
            <label>品牌名称（海外客户认识的名字）</label>
            <input
              className="gf-input"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="例如：ApexCNC Precision 或 磁帧鱼"
            />
          </div>

          <div className="gf-field">
            <label>其他简称或别名（选填，逗号分隔）</label>
            <input
              className="gf-input"
              value={aliasesRaw}
              onChange={(e) => setAliasesRaw(e.target.value)}
              placeholder="检测 AI 有没有提到您时，这些简称也会算在内"
            />
          </div>

          <div className="gf-field">
            <label>外贸独立站官网地址</label>
            <input
              className="gf-input"
              value={siteUrl}
              onChange={(e) => setSiteUrl(e.target.value)}
              placeholder="https://ycz.me"
            />
            {profile.siteKey && (
              <div className="gf-help">CMS siteKey：{profile.siteKey}</div>
            )}
          </div>

          <div className="gf-field">
            <label>CRM 知识库站点 ID（site_id）</label>
            <input
              className="gf-input"
              value={crmSiteId}
              onChange={(e) => setCrmSiteId(e.target.value)}
              placeholder="与 CRM 后台站点一致；空则尝试回退 siteKey"
            />
            <div className="gf-help">知识检索/写入走 crmmcp，权限跟随 Deploy 中已登录的 CRM 账号。</div>
          </div>

          <div className="gf-field">
            <label>GSC 属性（SEO 监测）</label>
            <input
              className="gf-input"
              value={gscProperty}
              onChange={(e) => setGscProperty(e.target.value)}
              placeholder="sc-domain:example.com 或 https://example.com/"
            />
            <div className="gf-help">空则按官网域名推 sc-domain:…；需 Deploy 已配置 GSC。</div>
          </div>

          <div className="gf-field">
            <label>所属行业</label>
            <input
              className="gf-input"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="例如：精密五金加工、光伏储能、医疗耗材"
            />
          </div>

          <div className="gf-field">
            <label>主要出口国家（英文简写，逗号分隔）</label>
            <input
              className="gf-input"
              value={countriesRaw}
              onChange={(e) => setCountriesRaw(e.target.value)}
              placeholder="US, DE, GB, CA"
            />
          </div>

          <div className="gf-field" style={{ marginBottom: 0 }}>
            <label>自动定期检测 AI 推荐</label>
            <select
              className="gf-select"
              value={scheduleHours}
              onChange={(e) => setScheduleHours(Number(e.target.value))}
            >
              <option value={0}>仅手动点击检测</option>
              <option value={24}>每天自动检测一次</option>
              <option value={72}>每 3 天自动检测一次</option>
              <option value={168}>每周自动检测一次</option>
            </select>
          </div>
        </div>

        <div className="gf-card">
          <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 14 }}>产品、资质与关注同行</div>

          <div className="gf-field">
            <label>主营核心产品（每行写一个）</label>
            <textarea
              className="gf-textarea"
              value={productsRaw}
              onChange={(e) => setProductsRaw(e.target.value)}
              placeholder={'5-Axis CNC Aluminum Parts\nCustom Stainless Steel Shafts'}
            />
          </div>

          <div className="gf-field">
            <label>已获得的真实资质认证（逗号分隔）</label>
            <input
              className="gf-input"
              value={certsRaw}
              onChange={(e) => setCertsRaw(e.target.value)}
              placeholder="ISO 9001, CE, RoHS, UL"
            />
            <div className="gf-help">发布前质检会自动核对：文章若出现未在这里登记的证书会立刻提醒您。</div>
          </div>

          <div className="gf-field">
            <label>工厂真实硬实力与卖点（每行写一条，带具体数字最好）</label>
            <textarea
              className="gf-textarea"
              value={factsRaw}
              onChange={(e) => setFactsRaw(e.target.value)}
              placeholder={'支持 ±0.005mm 精度加工，出货全检\n打样 5-7 天交货，支持小批量起订'}
            />
          </div>

          <div className="gf-field">
            <label>主要海外竞争对手网址（每行或逗号分隔）</label>
            <input
              className="gf-input"
              value={competitorsRaw}
              onChange={(e) => setCompetitorsRaw(e.target.value)}
              placeholder="xometry.com, protolabs.com"
            />
            <div className="gf-help">用于对比同行在 AI 里的推荐次数，发现同行被推荐但您缺席的机会。</div>
          </div>

          <div style={{ paddingTop: 6 }}>
            <button
              type="button"
              className="gf-btn sm"
              disabled={!bridgeConnected || Boolean(busyAction)}
              onClick={onPublishTruth}
            >
              将这份资料同步到磁帧鱼项目资料库
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
