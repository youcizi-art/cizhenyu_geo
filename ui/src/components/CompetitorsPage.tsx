import type { ProjectProfile } from '../types/geo';

interface CompetitorsPageProps {
  profile: ProjectProfile;
}

/**
 * 竞品分析 · 竞品库（由 AEO 任务与项目信息共同维护）
 */
export function CompetitorsPage({ profile }: CompetitorsPageProps) {
  const list = Array.isArray(profile.competitors) ? profile.competitors.filter(Boolean) : [];

  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">竞品分析</h1>
          <p className="gf-page-desc">竞品库用于 AEO 诊断与后续对比分析；在 AEO 任务中添加的竞品会自动同步至此。</p>
        </div>
      </div>

      <div className="gf-card">
        <div className="gf-between" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>竞品库</h3>
          <span className="gf-help" style={{ margin: 0 }}>共 {list.length} 项</span>
        </div>
        {list.length === 0 ? (
          <div className="gf-empty">暂无竞品。可在「AEO 诊断 → 添加任务」中填写竞品并同步入库。</div>
        ) : (
          <table className="gf-table">
            <thead>
              <tr>
                <th>竞品 / 域名</th>
              </tr>
            </thead>
            <tbody>
              {list.map((item) => (
                <tr key={item}>
                  <td>{item}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
