import type { CSSProperties, ReactNode } from 'react';
import type { ProjectSummary, TabKey } from '../types/geo';

interface SidebarNavProps {
  activeTab: TabKey;
  projects: ProjectSummary[];
  selectedProjectId: string;
  bridgeConnected: boolean;
  onSelectTab: (tab: TabKey) => void;
  onSwitchProject: (projectId: string) => void;
}

function NavIcon({ children }: { children: ReactNode }) {
  const style: CSSProperties = {
    width: 16,
    height: 16,
    display: 'block',
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={style}
    >
      {children}
    </svg>
  );
}

const TAB_ICONS: Record<TabKey, ReactNode> = {
  overview: (
    <NavIcon>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </NavIcon>
  ),
  brand: (
    <NavIcon>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </NavIcon>
  ),
  diagnosis: (
    <NavIcon>
      <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
    </NavIcon>
  ),
  tech: (
    <NavIcon>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </NavIcon>
  ),
  prompts: (
    <NavIcon>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </NavIcon>
  ),
  competitors: (
    <NavIcon>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </NavIcon>
  ),
  knowledgeBase: (
    <NavIcon>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </NavIcon>
  ),
  content: (
    <NavIcon>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
      <path d="M10 9H8" />
    </NavIcon>
  ),
  templates: (
    <NavIcon>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18" />
      <path d="M9 21V9" />
    </NavIcon>
  ),
  media: (
    <NavIcon>
      <rect x="2" y="7" width="20" height="14" rx="2" />
      <path d="M16 3v4" />
      <path d="M8 3v4" />
      <path d="M2 13h20" />
    </NavIcon>
  ),
  news: (
    <NavIcon>
      <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
      <path d="M18 14h-8" />
      <path d="M15 18h-5" />
      <path d="M10 6h8v4h-8V6Z" />
    </NavIcon>
  ),
  monitor: (
    <NavIcon>
      <path d="M3 3v18h18" />
      <path d="m19 9-5 5-4-4-3 3" />
    </NavIcon>
  ),
  strategy: (
    <NavIcon>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </NavIcon>
  ),
};

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ key: TabKey; label: string }>;
}> = [
  {
    title: '运营闭环',
    items: [
      { key: 'overview', label: '总览' },
      { key: 'brand', label: '项目信息' },
      { key: 'diagnosis', label: '基础诊断' },
      { key: 'tech', label: 'AEO诊断' },
    ],
  },
  {
    title: '研究与实体',
    items: [
      { key: 'prompts', label: '问题与 Prompt' },
      { key: 'competitors', label: '竞品分析' },
      { key: 'knowledgeBase', label: '知识库' },
    ],
  },
  {
    title: '内容创作',
    items: [
      { key: 'content', label: '内容工厂' },
      { key: 'templates', label: '模板生成' },
    ],
  },
  {
    title: '渠道发布',
    items: [
      { key: 'media', label: '自媒体' },
      { key: 'news', label: '新闻源' },
    ],
  },
  {
    title: '执行与监测',
    items: [
      { key: 'monitor', label: 'AI 监测' },
      { key: 'strategy', label: '优化策略' },
    ],
  },
];

/**
 * 左侧导航：按运营闭环 / 研究 / 内容 / 渠道 / 监测分组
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

  return (
    <aside className="gf-sidebar">
      <div className="gf-logo">
        <span>SEO·GEO</span>
        <span style={{ fontSize: 12, color: '#71717a', fontWeight: 400 }}>AI 搜索可见度</span>
      </div>

      <nav className="gf-sidebar-nav" aria-label="功能导航">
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
                  {TAB_ICONS[item.key]}
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="gf-sidebar-footer">
        <div style={{ fontSize: 11, color: '#71717a', padding: '0 4px 6px' }}>当前磁帧鱼项目</div>
        <div className="gf-project-box">
          <div className="gf-avatar" aria-hidden>
            <NavIcon>
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </NavIcon>
          </div>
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
              <div style={{ fontSize: 12, color: '#71717a' }}>
                {bridgeConnected ? '暂无项目' : '未连接客户端'}
              </div>
            )}
            <div
              style={{
                fontSize: 11,
                color: '#71717a',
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
