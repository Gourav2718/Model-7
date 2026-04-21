window.AppComponents = window.AppComponents || {};

window.AppComponents.Header = function Header(props) {
  const {
    authUser,
    profileOpen,
    profileMenuRef,
    activeSection,
    onNavigate,
    onToggleProfile,
    onLoginClick,
    onSignupClick,
    onLogout,
    onSettings,
  } = props;

  const navItems = [
    { id: "forecast", label: "Forecast" },
    { id: "explanation", label: "Exploration" },
    { id: "stability", label: "Stability" },
    { id: "comparison", label: "Comparison" },
    { id: "news", label: "News" },
  ];

  return (
    <header className="site-header">
      <div className="container header-inner">
        <div className="brand">
          <span className="brand-mark">BTC</span>
          <div>
            <h1>Bitcoin Intelligence Dashboard</h1>
            <p>Forecasts, stability tracking, and market headlines</p>
          </div>
        </div>

        <div className="header-right">
          <nav className="header-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-link ${activeSection === item.id ? "active" : ""}`}
                onClick={() => onNavigate(item.id)}
              >
                <span className="nav-glow-dot"></span>
                {item.label}
              </button>
            ))}
          </nav>

          <div className="auth-actions">
            {authUser ? (
              <div className="profile-wrap" ref={profileMenuRef}>
                <button className="profile-avatar" onClick={onToggleProfile} title={authUser.name}>
                  {(authUser.name || "U").trim().charAt(0).toUpperCase()}
                </button>
                {profileOpen ? (
                  <div className="profile-menu card">
                    <p className="profile-name">{authUser.name}</p>
                    <p className="profile-email">{authUser.email}</p>
                    <button className="profile-item" onClick={onSettings}>
                      Settings
                    </button>
                    <button className="profile-item profile-logout" onClick={onLogout}>
                      Logout
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <button className="auth-btn auth-login" onClick={onLoginClick}>
                  Login
                </button>
                <button className="auth-btn auth-signup" onClick={onSignupClick}>
                  Sign Up
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
