import { useState } from 'react';
import { geoApi } from '../api/geoApi';
import type { AtomicFact, BrandEntity, ProjectProfile } from '../types/geo';

interface KnowledgePageProps {
  projectId: string;
  profile: ProjectProfile;
  entities: BrandEntity[];
  atomicFacts: AtomicFact[];
  busyAction: string;
  onUpsertFact: (fact: Partial<AtomicFact>) => void;
  onDeleteFact: (id: string) => void;
  onUpsertEntity: (entity: Partial<BrandEntity>) => void;
  onDeleteEntity: (id: string) => void;
  onBuildEntityPack: () => Promise<{ mode: string; factCheck: { score: number; issues: Array<{ severity: string; source: string; issue: string }> } } | null>;
  onSyncFromCms: () => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export function KnowledgePage({
  projectId,
  profile,
  entities,
  atomicFacts,
  busyAction,
  onUpsertFact,
  onDeleteFact,
  onUpsertEntity,
  onDeleteEntity,
  onBuildEntityPack,
  onSyncFromCms,
  onNotify,
}: KnowledgePageProps) {
  const [attr, setAttr] = useState('');
  const [val, setVal] = useState('');
  const [unit, setUnit] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [validUntil, setValidUntil] = useState('');

  const [entType, setEntType] = useState('Product');
  const [entName, setEntName] = useState('');
  const [entDesc, setEntDesc] = useState('');

  const [kbQuery, setKbQuery] = useState('');
  const [kbHits, setKbHits] = useState<Array<{ title?: string; content?: string; chunk?: { content?: string } }>>([]);
  const [consistency, setConsistency] = useState<{ score: number; issues: Array<{ severity: string; source: string; issue: string }> } | null>(null);

  const runCheck = async () => {
    const res = await onBuildEntityPack();
    if (res?.factCheck) setConsistency(res.factCheck);
  };

  const runKbSearch = async () => {
    if (!kbQuery.trim()) return;
    try {
      const res = await geoApi.kbSearch(projectId, kbQuery.trim());
      setKbHits((res.hits || []) as Array<{ title?: string; content?: string; chunk?: { content?: string } }>);
      if (res.error) onNotify('err', res.error);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">03 · 品牌知识与实体建设</h1>
          <p className="gf-page-desc">结构化实体与原子事实卡存在项目独立库，长文档真源在 CRM；支持官网/CMS/CRM/AI 回答跨源一致性核查。</p>
        </div>
        <div className="gf-row">
          <button type="button" className="gf-btn" disabled={Boolean(busyAction)} onClick={onSyncFromCms}>从 CMS 同步到 CRM</button>
          <button type="button" className="gf-btn primary" disabled={Boolean(busyAction)} onClick={() => void runCheck()}>
            {busyAction === 'knowledgeEntity' ? '核查中…' : '执行跨源一致性检查 & 入池'}
          </button>
        </div>
      </div>

      {consistency && (
        <div className="gf-card" style={{ marginBottom: 16 }}>
          <div className="gf-between" style={{ marginBottom: 8 }}>
            <strong>跨源事实一致性得分：{consistency.score} / 100</strong>
            <span className="gf-help">已比对：原子事实卡 · 官网首页 · CMS 页面 · CRM 知识库 · AI 回答</span>
          </div>
          {consistency.issues.length === 0 ? (
            <p className="gf-help" style={{ margin: 0 }}>未发现事实冲突或缺失。</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {consistency.issues.map((it, i) => (
                <li key={i} style={{ marginBottom: 4 }}>
                  <span className={`gf-pill ${it.severity === 'high' ? 'danger' : it.severity === 'medium' ? 'warn' : 'info'}`}>{it.source}</span>{' '}
                  {it.issue}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 原子事实卡 */}
      <div className="gf-card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>原子事实卡（Atomic Facts · 成文与准确率校验白名单）</h3>
        <div className="gf-row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <input className="gf-input" style={{ width: 150 }} value={attr} onChange={(e) => setAttr(e.target.value)} placeholder="属性（如 MOQ / 交期）" />
          <input className="gf-input" style={{ width: 160 }} value={val} onChange={(e) => setVal(e.target.value)} placeholder="核验值（如 500）" />
          <input className="gf-input" style={{ width: 85 }} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="单位" />
          <input className="gf-input" style={{ flex: 1, minWidth: 160 }} value={sourceRef} onChange={(e) => setSourceRef(e.target.value)} placeholder="出处（官网 URL 或 CRM 文档名）" />
          <input className="gf-input" style={{ width: 130 }} type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} title="有效期" />
          <button
            type="button"
            className="gf-btn primary"
            disabled={!attr.trim() || !val.trim()}
            onClick={() => {
              onUpsertFact({ attribute: attr.trim(), value: val.trim(), unit: unit.trim(), sourceRef: sourceRef.trim(), validUntil });
              setAttr(''); setVal(''); setUnit(''); setSourceRef(''); setValidUntil('');
            }}
          >
            + 添加事实
          </button>
        </div>
        {atomicFacts.length === 0 ? (
          <p className="gf-help" style={{ margin: 0 }}>暂无原子事实卡。建议录入产能、MOQ、核心公差、质保、认证号等可核验参数。</p>
        ) : (
          <table className="gf-table">
            <thead>
              <tr><th>属性</th><th>标准值</th><th>出处</th><th>有效期</th><th style={{ width: 68 }}>操作</th></tr>
            </thead>
            <tbody>
              {atomicFacts.map((f) => (
                <tr key={f.id}>
                  <td><strong>{f.attribute}</strong></td>
                  <td>{f.value} {f.unit}</td>
                  <td style={{ fontSize: 12 }}>{f.sourceRef || f.sourceType}</td>
                  <td style={{ fontSize: 12 }}>{f.validUntil || '长期'}</td>
                  <td><button type="button" className="gf-btn sm" onClick={() => onDeleteFact(f.id)}>删除</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="gf-grid-2" style={{ gap: 16 }}>
        <div className="gf-card">
          <h3 style={{ marginTop: 0 }}>品牌 / 产品 / 能力实体 ({entities.length})</h3>
          <div className="gf-row" style={{ gap: 6, marginBottom: 10 }}>
            <select className="gf-select" style={{ width: 120 }} value={entType} onChange={(e) => setEntType(e.target.value)}>
              <option value="Product">Product</option>
              <option value="Capability">Capability</option>
              <option value="Certification">Certification</option>
              <option value="CustomerSegment">Customer</option>
            </select>
            <input className="gf-input" style={{ flex: 1 }} value={entName} onChange={(e) => setEntName(e.target.value)} placeholder="实体名称" />
            <input className="gf-input" style={{ flex: 1 }} value={entDesc} onChange={(e) => setEntDesc(e.target.value)} placeholder="简要定义" />
            <button type="button" className="gf-btn sm primary" disabled={!entName.trim()} onClick={() => { onUpsertEntity({ entityType: entType, name: entName.trim(), description: entDesc.trim() }); setEntName(''); setEntDesc(''); }}>+</button>
          </div>
          {entities.map((e) => (
            <div key={e.id} className="gf-between" style={{ fontSize: 13, padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
              <span><span className="gf-pill info">{e.entityType}</span> <strong>{e.name}</strong> {e.description ? `· ${e.description}` : ''}</span>
              <button type="button" className="gf-btn sm" onClick={() => onDeleteEntity(e.id)}>删</button>
            </div>
          ))}
        </div>

        <div className="gf-card">
          <h3 style={{ marginTop: 0 }}>CRM 知识库证据检索（site: {profile.crmSiteId || profile.siteKey || '未配置'}）</h3>
          <div className="gf-row" style={{ gap: 8, marginBottom: 10 }}>
            <input className="gf-input" style={{ flex: 1 }} value={kbQuery} onChange={(e) => setKbQuery(e.target.value)} placeholder="测试成文前的 CRM 语义切片命中…" />
            <button type="button" className="gf-btn sm primary" onClick={() => void runKbSearch()}>检索</button>
          </div>
          {kbHits.length === 0 ? (
            <p className="gf-help">输入产品词或客户问题验证 CRM 知识库是否已索引足够证据。</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
              {kbHits.slice(0, 6).map((h, i) => (
                <li key={i} style={{ marginBottom: 6 }}>
                  <strong>{h.title || `切片 ${i + 1}`}</strong>：{String(h.chunk?.content || h.content || '').slice(0, 180)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
