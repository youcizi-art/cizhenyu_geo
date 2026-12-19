interface PlaceholderPageProps {
  title: string;
  description: string;
  hints?: string[];
}

/**
 * 新模块占位页：先落地导航与信息架构，后续再接业务能力。
 */
export function PlaceholderPage({ title, description, hints = [] }: PlaceholderPageProps) {
  return (
    <div>
      <div className="gf-page-head">
        <div>
          <h1 className="gf-page-title">{title}</h1>
          <p className="gf-page-desc">{description}</p>
        </div>
      </div>
      <div className="gf-card">
        <p style={{ margin: '0 0 12px', color: 'var(--text-sub)' }}>该模块页面已就绪，功能接入中。</p>
        {hints.length > 0 ? (
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.7 }}>
            {hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
