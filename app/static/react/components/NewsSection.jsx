window.AppComponents = window.AppComponents || {};

window.AppComponents.NewsSection = function NewsSection(props) {
  const {
    newsStartDate,
    newsEndDate,
    loadingNews,
    newsStatus,
    news,
    formatTimeAgo,
    onStartDateChange,
    onEndDateChange,
    onLoadNews,
  } = props;

  const featured = news[0] || null;
  const railItems = news.slice(1, 6);

  return (
    <section id="news" className="card news-wrap news-light-shell">
      <div className="news-topbar">
        <div>
          <h2>Bitcoin Market News</h2>
        </div>
        <p className="news-topnote">Filter by date range</p>
      </div>

      <div className="news-controls news-controls-light">
        <div className="field">
          <label>From</label>
          <input type="date" value={newsStartDate} onChange={onStartDateChange} />
        </div>
        <div className="field">
          <label>To</label>
          <input type="date" value={newsEndDate} onChange={onEndDateChange} />
        </div>
        <button className="news-load-btn" onClick={onLoadNews} disabled={loadingNews}>
          {loadingNews ? "Loading..." : "Load News"}
        </button>
      </div>

      <p className={`news-status ${newsStatus.type}`}>{newsStatus.msg}</p>

      <div className="news-layout">
        <div className="news-feature-panel">
          {loadingNews ? (
            <div className="news-feature-skeleton skeleton"></div>
          ) : featured ? (
            <article className="news-feature-card">
              {featured.image_url ? (
                <a href={featured.url || "#"} target="_blank" rel="noopener noreferrer" className="news-feature-image-link">
                  <img src={featured.image_url} alt={featured.title || "news image"} className="news-feature-image" />
                </a>
              ) : null}
              <h3>
                <a href={featured.url || "#"} target="_blank" rel="noopener noreferrer">
                  {featured.title || "Untitled"}
                </a>
              </h3>
              <p>{featured.description || "No summary available for this article."}</p>
            </article>
          ) : (
            <div className="news-empty-light">No articles found in this date range.</div>
          )}
        </div>

        <div className="news-rail-list">
          {loadingNews ? (
            <>
              <div className="news-rail-card skeleton"></div>
              <div className="news-rail-card skeleton"></div>
              <div className="news-rail-card skeleton"></div>
            </>
          ) : railItems.length ? (
            railItems.map((item) => (
              <article className="news-rail-card" key={item.uuid || item.url || item.title}>
                {item.image_url ? (
                  <a href={item.url || "#"} target="_blank" rel="noopener noreferrer" className="news-rail-image-link">
                    <img src={item.image_url} alt={item.title || "news image"} className="news-rail-image" />
                  </a>
                ) : (
                  <div className="news-rail-image news-rail-placeholder"></div>
                )}
                <div className="news-rail-content">
                  <h4>
                    <a href={item.url || "#"} target="_blank" rel="noopener noreferrer">
                      {item.title || "Untitled"}
                    </a>
                  </h4>
                  <p className="news-rail-meta">
                    <span>{item.source || "Unknown source"}</span>
                    <span>|</span>
                    <time>{formatTimeAgo ? formatTimeAgo(item.published_at) : item.published_at || "-"}</time>
                  </p>
                </div>
              </article>
            ))
          ) : (
            <div className="news-empty-light">No additional headlines found.</div>
          )}
        </div>
      </div>
    </section>
  );
};
