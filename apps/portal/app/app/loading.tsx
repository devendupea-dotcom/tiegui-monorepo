export default function WorkspaceLoading() {
  return (
    <div className="workspace-loading" role="status" aria-live="polite">
      <span className="workspace-sr-only">Loading your workspace…</span>
      <div className="workspace-loading-head" aria-hidden="true">
        <div className="skeleton workspace-loading-eyebrow" />
        <div className="skeleton workspace-loading-title" />
        <div className="skeleton workspace-loading-subtitle" />
      </div>
      <div className="workspace-loading-overview" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <div className="card" key={index}>
            <div className="skeleton workspace-loading-label" />
            <div className="skeleton workspace-loading-number" />
            <div className="skeleton workspace-loading-label" />
          </div>
        ))}
      </div>
      <div className="workspace-loading-panels" aria-hidden="true">
        {[0, 1].map((index) => (
          <section className="card" key={index}>
            <div className="skeleton workspace-loading-label" />
            {[0, 1, 2].map((row) => (
              <div className="workspace-loading-row" key={row}>
                <div className="skeleton workspace-loading-avatar" />
                <div>
                  <div className="skeleton workspace-loading-label" />
                  <div className="skeleton workspace-loading-detail" />
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
