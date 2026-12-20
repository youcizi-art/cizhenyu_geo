import { useMemo, useState } from 'react';
import { geoApi } from '../api/geoApi';
import '../styles/diagnosis.css';
import type { AeoCompetitorItem, AeoTask, AeoTaskRegion, ProjectProfile } from '../types/geo';

interface SiteCheckPageProps {
  projectId: string;
  profile: ProjectProfile;
  tasks: AeoTask[];
  busyAction: string;
  onReload: () => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const DOMESTIC_MODELS = [
  { id: 'doubao', label: '豆包' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'qwen', label: '通义千问' },
  { id: 'ernie', label: '文心一言' },
  { id: 'yuanbao', label: '元宝' },
  { id: 'kimi', label: 'Kimi' },
] as const;

const INTERNATIONAL_MODELS = [
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'grok', label: 'Grok' },
  { id: 'claude', label: 'Claude' },
] as const;

const STATUS_LABEL: Record<string, string> = {
  draft: '草稿',
  pending_eval: '待评测',
  running: '评测中',
  done: '已完成',
  failed: '失败',
};

type ViewMode = 'list' | 'create' | 'eval';

function emptyCompetitor(): AeoCompetitorItem {
  return { name: '', url: '' };
}

function statusPill(status: string): string {
  if (status === 'done') return 'gf-pill ok';
  if (status === 'running' || status === 'pending_eval') return 'gf-pill warn';
  if (status === 'failed') return 'gf-pill danger';
  return 'gf-pill neutral';
}

/**
 * AEO 诊断：任务列表 → 新建任务表单 → 评测页（下一期占位）
 */
export function SiteCheckPage({
  projectId,
  profile,
  tasks,
  busyAction,
  onReload,
  onNotify,
}: SiteCheckPageProps) {
  const [view, setView] = useState<ViewMode>('list');
  const [query, setQuery] = useState('');
  const [activeTaskId, setActiveTaskId] = useState('');
  const [brandName, setBrandName] = useState(profile.brandName || '');
  const [siteUrl, setSiteUrl] = useState(profile.siteUrl || '');
  const [competitors, setCompetitors] = useState<AeoCompetitorItem[]>([emptyCompetitor()]);
  const [region, setRegion] = useState<AeoTaskRegion>('domestic');
  const [models, setModels] = useState<string[]>(['doubao', 'deepseek']);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = Array.isArray(tasks) ? tasks : [];
    if (!q) return list;
    return list.filter((t) => {
      const hay = `${t.brandName} ${t.siteUrl} ${STATUS_LABEL[t.status] || t.status}`.toLowerCase();
      return hay.includes(q);
    });
  }, [tasks, query]);

  const modelOptions = region === 'domestic' ? DOMESTIC_MODELS : INTERNATIONAL_MODELS;
  const activeTask = (Array.isArray(tasks) ? tasks : []).find((t) => t.id === activeTaskId) || null;

  const resetForm = () => {
    setBrandName(profile.brandName || '');
    setSiteUrl(profile.siteUrl || '');
    setCompetitors([emptyCompetitor()]);
    setRegion('domestic');
    setModels(['doubao', 'deepseek']);
  };

  const openCreate = () => {
    resetForm();
    setActiveTaskId('');
    setView('create');
  };

  const setCompetitorField = (index: number, key: keyof AeoCompetitorItem, value: string) => {
    setCompetitors((prev) => prev.map((c, i) => (i === index ? { ...c, [key]: value } : c)));
  };

  const addCompetitor = () => {
    setCompetitors((prev) => [...prev, emptyCompetitor()]);
  };

  const removeCompetitor = (index: number) => {
    setCompetitors((prev) => (prev.length <= 1 ? [emptyCompetitor()] : prev.filter((_, i) => i !== index)));
  };

  const toggleModel = (id: string) => {
    setModels((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const switchRegion = (next: AeoTaskRegion) => {
    setRegion(next);
    setModels(next === 'domestic' ? ['doubao', 'deepseek'] : ['chatgpt', 'gemini']);
  };

  const handleNext = async () => {
    const brand = brandName.trim();
    const url = siteUrl.trim();
    if (!brand) {
      onNotify('err', '请填写品牌名称');
      return;
    }
    if (!url) {
      onNotify('err', '请填写品牌网址');
      return;
    }
    const cleanedCompetitors = competitors
      .map((c) => ({ name: c.name.trim(), url: c.url.trim() }))
      .filter((c) => c.name || c.url);
    if (!models.length) {
      onNotify('err', '请至少选择一个监测模型');
      return;
    }

    setSaving(true);
    try {
      const res = await geoApi.upsertAeoTask(projectId, {
        brandName: brand,
        siteUrl: url,
        competitors: cleanedCompetitors,
        region,
        models,
        status: 'pending_eval',
      });
      setActiveTaskId(res.task.id);
      onNotify('ok', '任务已创建，竞品已同步到竞品库');
      onReload();
      setView('eval');
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (view === 'eval') {
    return (
      <div>
        <div className="gf-page-head">
          <div>
            <h1 className="gf-page-title">AEO 评测</h1>
            <p className="gf-page-desc">Agent 自动生成评测问题与执行评测（下一期）</p>
          </div>
          <button type="button" className="gf-btn" onClick={() => setView('list')}>
            返回列表
          </button>
        </div>
        <div className="gf-card">
          <h3 style={{ marginTop: 0 }}>任务已进入评测准备</h3>
          <p style={{ margin: '0 0 10px', color: 'var(--text-sub)', lineHeight: 1.65 }}>
            品牌：<strong>{activeTask?.brandName || brandName}</strong>
            {activeTask?.siteUrl || siteUrl ? ` · ${activeTask?.siteUrl || siteUrl}` : ''}
          </p>
          <p style={{ margin: '0 0 10px', color: 'var(--text-sub)', lineHeight: 1.65 }}>
            监测范围：{region === 'domestic' ? '国内模型' : '国外模型'} · 已选 {(activeTask?.models || models).join('、')}
          </p>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.65 }}>
            下一步将由 Agent 自动生成评测问题并在所选模型中执行答案侧诊断。该能力下一期接入，当前仅完成任务创建与竞品入库。
          </p>
        </div>
      </div>
    );
  }

  if (view === 'create') {
    return (
      <div>
        <div className="gf-page-head">
          <div>
            <h1 className="gf-page-title">添加 AEO 任务</h1>
            <p className="gf-page-desc">填写品牌与竞品，选择国内或国外监测模型后进入评测准备</p>
          </div>
          <button type="button" className="gf-btn" onClick={() => setView('list')} disabled={saving}>
            返回列表
          </button>
        </div>

        <div className="gf-card" style={{ maxWidth: 820 }}>
          <div className="gf-field">
            <label>品牌名称</label>
            <input className="gf-input" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="例如 Acme Dental" />
          </div>
          <div className="gf-field">
            <label>网址</label>
            <input className="gf-input" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="https://example.com" />
          </div>

          <div className="gf-field">
            <div className="gf-between" style={{ marginBottom: 8 }}>
              <label style={{ marginBottom: 0 }}>竞品列表</label>
              <button type="button" className="gf-btn sm" onClick={addCompetitor}>
                添加竞品
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {competitors.map((c, index) => (
                <div key={index} className="gf-row" style={{ alignItems: 'flex-start' }}>
                  <input
                    className="gf-input"
                    style={{ flex: 1, minWidth: 140 }}
                    value={c.name}
                    onChange={(e) => setCompetitorField(index, 'name', e.target.value)}
                    placeholder="竞品名称"
                  />
                  <input
                    className="gf-input"
                    style={{ flex: 1.4, minWidth: 180 }}
                    value={c.url}
                    onChange={(e) => setCompetitorField(index, 'url', e.target.value)}
                    placeholder="竞品网址"
                  />
                  <button type="button" className="gf-btn sm" onClick={() => removeCompetitor(index)}>
                    删除
                  </button>
                </div>
              ))}
            </div>
            <p className="gf-help">添加的竞品会同步写入「竞品分析」竞品库</p>
          </div>

          <div className="gf-field">
            <label>监测模型</label>
            <div className="dx-seg" role="radiogroup" aria-label="模型区域" style={{ marginBottom: 12 }}>
              <button type="button" className={`dx-seg-btn ${region === 'domestic' ? 'active' : ''}`} onClick={() => switchRegion('domestic')}>
                国内
              </button>
              <button type="button" className={`dx-seg-btn ${region === 'international' ? 'active' : ''}`} onClick={() => switchRegion('international')}>
                国外
              </button>
            </div>
            <p className="gf-help" style={{ marginTop: 0, marginBottom: 10 }}>一次任务只能选择国内或国外其中一类模型</p>
            <div className="gf-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {modelOptions.map((m) => {
                const checked = models.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`gf-btn sm ${checked ? 'primary' : ''}`}
                    onClick={() => toggleModel(m.id)}
                  >
                    {checked ? '✓ ' : ''}
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="gf-row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="gf-btn" disabled={saving || Boolean(busyAction)} onClick={() => setView('list')}>
              取消
            </button>
            <button type="button" className="gf-btn primary" disabled={saving || Boolean(busyAction)} onClick={() => void handleNext()}>
              {saving ? '保存中…' : '下一步'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">AEO 诊断</h1>
        </div>
        <button type="button" className="gf-btn primary" onClick={openCreate}>
          添加任务
        </button>
      </div>

      <div className="gf-card" style={{ marginBottom: 16 }}>
        <div className="gf-row">
          <input
            className="gf-input"
            style={{ flex: 1, maxWidth: 420 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索品牌 / 状态…"
          />
          <span className="gf-help" style={{ margin: 0 }}>共 {filtered.length} 条任务</span>
        </div>
      </div>

      <div className="gf-card">
        {filtered.length === 0 ? (
          <div className="gf-empty">暂无 AEO 任务，点击右上角「添加任务」开始</div>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th>品牌</th>
                <th style={{ width: 200 }}>生成时间</th>
                <th style={{ width: 120 }}>状态</th>
                <th style={{ width: 100 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.brandName || '未命名品牌'}</strong>
                    {t.siteUrl ? <div className="gf-help" style={{ marginTop: 2 }}>{t.siteUrl}</div> : null}
                  </td>
                  <td style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {t.createdAt ? new Date(t.createdAt).toLocaleString() : '—'}
                  </td>
                  <td>
                    <span className={statusPill(t.status)}>{STATUS_LABEL[t.status] || t.status}</span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="gf-btn sm"
                      onClick={() => {
                        setActiveTaskId(t.id);
                        setView('eval');
                      }}
                    >
                      查看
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
