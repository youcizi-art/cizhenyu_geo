import { useEffect, useState } from 'react';
import type { ProjectProfile } from '../types/geo';

interface BrandSettingsPageProps {
  profile: ProjectProfile;
  bridgeConnected: boolean;
  busyAction: string;
  onSaveProfile: (patch: Partial<ProjectProfile>) => void;
  onSyncArtifacts: () => void;
  onPublishTruth: () => void;
}

const toLines = (arr: string[]) => (Array.isArray(arr) ? arr.join('\n') : '');
const fromLines = (str: string) => str.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const fromComma = (str: string) => str.split(/[,，]/).map((s) => s.trim()).filter(Boolean);

export function BrandSettingsPage({
  profile,
  bridgeConnected,
  busyAction,
  onSaveProfile,
  onSyncArtifacts,
  onPublishTruth,
}: BrandSettingsPageProps) {
  const [brandName, setBrandName] = useState(profile.brandName);
  const [aliases, setAliases] = useState(profile.brandAliases.join(', '));
  const [excludes, setExcludes] = useState(profile.brandExcludes.join(', '));
  const [siteUrl, setSiteUrl] = useState(profile.siteUrl);
  const [siteKey, setSiteKey] = useState(profile.siteKey);
  const [crmSiteId, setCrmSiteId] = useState(profile.crmSiteId);
  const [gscProperty, setGscProperty] = useState(profile.gscProperty);
  const [industry, setIndustry] = useState(profile.industry);
  const [countries, setCountries] = useState(profile.targetCountries.join(', '));
  const [products, setProducts] = useState(toLines(profile.coreProducts));
  const [certs, setCerts] = useState(profile.certifications.join(', '));
  const [competitors, setCompetitors] = useState(toLines(profile.competitors));
  const [sameAs, setSameAs] = useState(toLines(profile.sameAs));
  const [forbidden, setForbidden] = useState(toLines(profile.forbiddenPhrases));
  const [facts, setFacts] = useState(toLines(profile.verifiedFacts));
  const [scheduleHours, setScheduleHours] = useState(profile.scheduleHours || 0);

  useEffect(() => {
    setBrandName(profile.brandName);
    setAliases(profile.brandAliases.join(', '));
    setExcludes(profile.brandExcludes.join(', '));
    setSiteUrl(profile.siteUrl);
    setSiteKey(profile.siteKey);
    setCrmSiteId(profile.crmSiteId);
    setGscProperty(profile.gscProperty);
    setIndustry(profile.industry);
    setCountries(profile.targetCountries.join(', '));
    setProducts(toLines(profile.coreProducts));
    setCerts(profile.certifications.join(', '));
    setCompetitors(toLines(profile.competitors));
    setSameAs(toLines(profile.sameAs));
    setForbidden(toLines(profile.forbiddenPhrases));
    setFacts(toLines(profile.verifiedFacts));
    setScheduleHours(profile.scheduleHours || 0);
  }, [profile]);

  const handleSave = () => {
    onSaveProfile({
      brandName: brandName.trim(),
      brandAliases: fromComma(aliases),
      brandExcludes: fromComma(excludes),
      siteUrl: siteUrl.trim(),
      siteKey: siteKey.trim(),
      crmSiteId: crmSiteId.trim(),
      gscProperty: gscProperty.trim(),
      industry: industry.trim(),
      targetCountries: fromComma(countries).map((c) => c.toUpperCase()),
      coreProducts: fromLines(products),
      certifications: fromComma(certs),
      competitors: fromLines(competitors),
      sameAs: fromLines(sameAs),
      forbiddenPhrases: fromLines(forbidden),
      verifiedFacts: fromLines(facts),
      scheduleHours,
    });
  };

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">连接与品牌基准资料</h1>
          <p className="gf-page-desc">当前项目独立存储（home/projects/{profile.projectId}/geo.sqlite），与其他项目完全隔离。</p>
        </div>
        <div className="gf-row">
          <button type="button" className="gf-btn" disabled={!bridgeConnected || Boolean(busyAction)} onClick={onSyncArtifacts}>从工件池导入</button>
          <button type="button" className="gf-btn" disabled={!bridgeConnected || Boolean(busyAction)} onClick={onPublishTruth}>同步到工件池</button>
          <button type="button" className="gf-btn primary" disabled={Boolean(busyAction)} onClick={handleSave}>保存配置</button>
        </div>
      </div>

      <div className="gf-grid-2" style={{ gap: 16 }}>
        <div className="gf-card">
          <h3 style={{ marginTop: 0 }}>品牌识别与站点连接</h3>
          <div className="gf-field"><label>企业 / 品牌名</label><input className="gf-input" value={brandName} onChange={(e) => setBrandName(e.target.value)} /></div>
          <div className="gf-field"><label>品牌别名（英文逗号分隔）</label><input className="gf-input" value={aliases} onChange={(e) => setAliases(e.target.value)} /></div>
          <div className="gf-field"><label>重名排除词（防误判，英文逗号分隔）</label><input className="gf-input" value={excludes} onChange={(e) => setExcludes(e.target.value)} placeholder="如同名无关公司或地名" /></div>
          <div className="gf-field"><label>独立站官网 URL</label><input className="gf-input" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} /></div>
          <div className="gf-field"><label>CMS siteKey / CRM site_id / GSC Property</label>
            <div className="gf-row" style={{ gap: 6 }}>
              <input className="gf-input" value={siteKey} onChange={(e) => setSiteKey(e.target.value)} placeholder="siteKey" />
              <input className="gf-input" value={crmSiteId} onChange={(e) => setCrmSiteId(e.target.value)} placeholder="crmSiteId" />
              <input className="gf-input" value={gscProperty} onChange={(e) => setGscProperty(e.target.value)} placeholder="sc-domain:..." />
            </div>
          </div>
          <div className="gf-field"><label>行业与出口目标国（如 US, DE, GB）</label>
            <div className="gf-row" style={{ gap: 6 }}>
              <input className="gf-input" value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="行业" />
              <input className="gf-input" value={countries} onChange={(e) => setCountries(e.target.value)} placeholder="US, DE" />
            </div>
          </div>
          <div className="gf-field">
            <label>定时复测周期</label>
            <select className="gf-select" value={scheduleHours} onChange={(e) => setScheduleHours(Number(e.target.value))}>
              <option value={0}>关闭自动定时（仅手动运行）</option>
              <option value={24}>每 24 小时</option>
              <option value={168}>每 7 天（推荐）</option>
            </select>
          </div>
        </div>

        <div className="gf-card">
          <h3 style={{ marginTop: 0 }}>产品、竞品、资质与合规护栏</h3>
          <div className="gf-field"><label>主营产品（每行一个）</label><textarea className="gf-textarea" value={products} onChange={(e) => setProducts(e.target.value)} /></div>
          <div className="gf-field"><label>已获认证资质（英文逗号分隔，如 ISO 9001, CE）</label><input className="gf-input" value={certs} onChange={(e) => setCerts(e.target.value)} /></div>
          <div className="gf-field"><label>核心竞争对手域名/品牌（每行一个）</label><textarea className="gf-textarea" value={competitors} onChange={(e) => setCompetitors(e.target.value)} /></div>
          <div className="gf-field"><label>官方外部档案 sameAs（LinkedIn / YouTube / 协会，每行一条 URL）</label><textarea className="gf-textarea" value={sameAs} onChange={(e) => setSameAs(e.target.value)} /></div>
          <div className="gf-field"><label>禁用夸大词黑名单（每行一条）</label><textarea className="gf-textarea" value={forbidden} onChange={(e) => setForbidden(e.target.value)} /></div>
          <div className="gf-field"><label>企业补充事实要点（每行一条）</label><textarea className="gf-textarea" value={facts} onChange={(e) => setFacts(e.target.value)} /></div>
        </div>
      </div>
    </div>
  );
}
