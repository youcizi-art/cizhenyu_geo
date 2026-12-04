import { useEffect, useState } from 'react';
import type { ProjectProfile, TechAuditRecord } from '../types/geo';

interface SiteCheckPageProps {
  profile: ProjectProfile;
  audit: TechAuditRecord | null;
  busyAction: string;
  onRunAudit: (siteUrl: string) => void;
  onWriteLocalLlms: (siteKey: string, llmsTxt: string) => void;
}

// 将底层技术维度名翻译为运营人员一眼看懂的大白话
const PLAIN_DIM_LABELS: Record<string, string> = {
  ai_bots: '是否允许 AI 搜索引擎访问网站',
  llms_txt: '是否放置「AI 网站说明书」',
  schema_jsonld: '网页是否带有标准企业名片信息',
  bluf_structure: '页面开头是否直接说清主营业务',
  fact_density: '页面是否有参数对比表与真实数字',
  i18n_crawlability: '网站地图与多语言标识是否齐全',
};

/**
 * 网站体检页：检查官网是否容易被 ChatGPT / Perplexity 看懂，并支持一键部署网站说明书
 */
export function SiteCheckPage({
  profile,
  audit,
  busyAction,
  onRunAudit,
  onWriteLocalLlms,
}: SiteCheckPageProps) {
  const [siteUrl, setSiteUrl] = useState(profile.siteUrl || audit?.siteUrl || '');
  const [llmsTxt, setLlmsTxt] = useState(audit?.llmsTxt || '');
  const [jsonLd, setJsonLd] = useState(audit?.jsonLd || '');
  const [showCode, setShowCode] = useState(false);
  const [confirmDeploy, setConfirmDeploy] = useState(false);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (profile.siteUrl && !siteUrl) setSiteUrl(profile.siteUrl);
  }, [profile.siteUrl, siteUrl]);

  useEffect(() => {
    if (audit) {
      setLlmsTxt(audit.llmsTxt);
      setJsonLd(audit.jsonLd);
    }
  }, [audit]);

  const copyContent = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopied(key);
    window.setTimeout(() => setCopied(''), 2000);
  };

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">网站体检</h1>
          <p className="gf-page-desc">
            快速检查您的外贸独立站有没有挡住 AI 抓取、有没有写清楚产品信息，并提供一键修复文件。
          </p>
        </div>
      </div>

      <div className="gf-card" style={{ marginBottom: 18 }}>
        <div className="gf-row">
          <input
            className="gf-input"
            style={{ flex: 1, maxWidth: 480 }}
            value={siteUrl}
            onChange={(e) => setSiteUrl(e.target.value)}
            placeholder="输入官网网址，例如 https://ycz.me"
          />
          <button
            type="button"
            className="gf-btn primary"
            disabled={!siteUrl.trim() || busyAction === 'techAudit'}
            onClick={() => onRunAudit(siteUrl.trim())}
          >
            {busyAction === 'techAudit' ? '正在体检…' : '立即开始网站体检'}
          </button>
        </div>
      </div>

      {audit ? (
        <>
          <div className="gf-card" style={{ marginBottom: 18 }}>
            <div className="gf-between" style={{ marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>
                  体检总分：{audit.totalScore} / 100 分
                </div>
                <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>
                  检查网址：{audit.siteUrl} · 检查时间：{new Date(audit.createdAt).toLocaleString()}
                  {audit.artifactMode
                    ? ` · 工件 ${audit.artifactMode === 'artifact' ? '已写入 tech-audit-geo' : '仅本地'}`
                    : ''}
                </div>
              </div>
              <span className={`gf-pill ${audit.totalScore >= 75 ? 'ok' : audit.totalScore >= 45 ? 'warn' : 'danger'}`}>
                {audit.totalScore >= 75 ? '表现优秀' : audit.totalScore >= 45 ? '有几项可以改进' : '建议尽快优化'}
              </span>
            </div>

            <div className="gf-topic-grid" style={{ marginBottom: 0 }}>
              {audit.dimensions.map((dim) => (
                <div
                  key={dim.key}
                  style={{
                    border: '1px solid #eaedf2',
                    borderRadius: 10,
                    padding: 14,
                    background: '#fafbfd',
                  }}
                >
                  <div className="gf-between" style={{ marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>{PLAIN_DIM_LABELS[dim.key] || dim.label}</strong>
                    <span
                      className={`gf-pill ${
                        dim.status === 'pass' ? 'ok' : dim.status === 'warn' ? 'warn' : 'danger'
                      }`}
                    >
                      {dim.status === 'pass' ? '正常' : dim.status === 'warn' ? '待优化' : '缺失'}（{dim.score}/{dim.maxScore}）
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#4b5563' }}>{dim.finding}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="gf-card">
            <div className="gf-between">
              <div>
                <strong style={{ fontSize: 15 }}>一键优化：给官网放置「AI 网站说明书」</strong>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 3 }}>
                  系统已根据您的品牌资料自动写好了 AI 专用的网站介绍文件，放进官网后大模型能秒懂您的业务和认证。
                </div>
              </div>
              <div className="gf-row">
                <button type="button" className="gf-btn sm" onClick={() => setShowCode(!showCode)}>
                  {showCode ? '收起文件内容' : '查看/编辑文件内容'}
                </button>
                {!confirmDeploy ? (
                  <button
                    type="button"
                    className="gf-btn primary"
                    disabled={!profile.siteKey}
                    title={profile.siteKey ? `写入本地站点 ${profile.siteKey}/public/llms.txt` : '当前项目未绑定本地站点'}
                    onClick={() => setConfirmDeploy(true)}
                  >
                    一键写入本地网站
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="gf-btn green"
                      disabled={busyAction === 'writeLlms'}
                      onClick={() => {
                        onWriteLocalLlms(profile.siteKey, llmsTxt);
                        setConfirmDeploy(false);
                      }}
                    >
                      确认写入 ({profile.siteKey})
                    </button>
                    <button type="button" className="gf-btn sm" onClick={() => setConfirmDeploy(false)}>
                      取消
                    </button>
                  </>
                )}
              </div>
            </div>

            {showCode && (
              <div className="gf-topic-grid" style={{ marginTop: 16, marginBottom: 0 }}>
                <div>
                  <div className="gf-between" style={{ marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>网站说明书（llms.txt）</strong>
                    <button type="button" className="gf-btn sm" onClick={() => copyContent('llms', llmsTxt)}>
                      {copied === 'llms' ? '已复制' : '复制'}
                    </button>
                  </div>
                  <textarea className="gf-code" value={llmsTxt} onChange={(e) => setLlmsTxt(e.target.value)} />
                </div>
                <div>
                  <div className="gf-between" style={{ marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>官网名片代码（给建站人员粘贴到首页）</strong>
                    <button type="button" className="gf-btn sm" onClick={() => copyContent('ld', jsonLd)}>
                      {copied === 'ld' ? '已复制' : '复制'}
                    </button>
                  </div>
                  <textarea className="gf-code" value={jsonLd} onChange={(e) => setJsonLd(e.target.value)} />
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="gf-card gf-empty">
          点击上方「立即开始网站体检」，约 3 秒钟即可看到您网站的 AI 友好度诊断报告。
        </div>
      )}
    </div>
  );
}
