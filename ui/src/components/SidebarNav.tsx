import type { ProjectSummary, TabKey } from '../types/geo';

interface SidebarNavProps {
  activeTab: TabKey;
  projects: ProjectSummary[];
  selectedProjectId: string;
  bridgeConnected: boolean;
  onSelectTab: (tab: TabKey) => void;
  onSwitchProject: (projectId: string) => void;
}

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ key: TabKey; mark: string; label: string }>;
}> = [
  {
    title: '数据',
    items: [{ key: 'overview', mark: '总', label: '数据中心' }],
  },
  {
    title: '获客与监测',
    items: [
      { key: 'questions', mark: '问', label: '客户问题库' },
      { key: 'tracking', mark: '追', label: 'AI 推荐追踪' },
    ],
  },
  {
    title: '内容与知识',
    items: [
      { key: 'content', mark: '文', label: '内容任务' },
      { key: 'knowledge', mark: '知', label: '知识库' },
    ],
  },
  {
    title: '网站与资料',
    items: [
      { key: 'sitecheck', mark: '检', label: '网站体检' },
      { key: 'brand', mark: '连', label: '连接与资料' },
    ],
  },
];

/**
 * 左侧导航：SEO·GEO 站上增长工作台
 */
export function SidebarNav({
  activeTab,
  projects,
  selectedProjectId,
  bridgeConnected,
  onSelectTab,
  onSwitchProject,
}: SidebarNavProps) {
  const list = Array.isArray(projects) ? projects : [];
  const currentProject = list.find((p) => p.id === selectedProjectId);
  const avatarChar = (currentProject?.name || 'G').slice(0, 1).toUpperCase();

  return (
    <aside className="gf-sidebar">
      <div className="gf-logo">
        <span>SEO·GEO</span>
        <span style={{ fontSize: 12, color: '#9ca3af', fontWeight: 400 }}>站上增长</span>
      </div>

      <nav style={{ flex: 1 }}>
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="gf-nav-group">
            <div className="gf-nav-group-label">{group.title}</div>
            {group.items.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`gf-nav-item ${activeTab === item.key ? 'active' : ''}`}
                onClick={() => onSelectTab(item.key)}
              >
                <span className="gf-nav-mark" aria-hidden>
                  {item.mark}
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="gf-sidebar-footer">
        <div style={{ fontSize: 11, color: '#9ca3af', padding: '0 4px 6px' }}>当前磁帧鱼项目</div>
        <div className="gf-project-box">
          <div className="gf-avatar">{avatarChar}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            {list.length > 0 ? (
              <select
                className="gf-project-select"
                value={selectedProjectId}
                onChange={(e) => onSwitchProject(e.target.value)}
                aria-label="切换磁帧鱼项目"
              >
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <div style={{ fontSize: 12, color: '#9ca3af' }}>
                {bridgeConnected ? '暂无项目' : '未连接客户端'}
              </div>
            )}
            <div
              style={{
                fontSize: 11,
                color: '#9ca3af',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {currentProject?.siteUrl || currentProject?.siteKey || '请先打开磁帧鱼客户端'}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
