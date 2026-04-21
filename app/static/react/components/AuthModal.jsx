window.AppComponents = window.AppComponents || {};

window.AppComponents.AuthModal = function AuthModal(props) {
  const {
    authMode,
    authForm,
    authStatus,
    authLoading,
    onClose,
    onSubmit,
    onSwitchMode,
    onUpdateName,
    onUpdateEmail,
    onUpdatePassword,
  } = props;

  if (!authMode) return null;

  return (
    <div className="auth-modal-backdrop" onClick={onClose}>
      <div className="auth-modal card" onClick={(e) => e.stopPropagation()}>
        <h2>{authMode === "signup" ? "Create Account" : "Login"}</h2>
        <form onSubmit={onSubmit} className="auth-form">
          {authMode === "signup" && (
            <div className="field">
              <label>Name</label>
              <input type="text" value={authForm.name} onChange={onUpdateName} required />
            </div>
          )}
          <div className="field">
            <label>Email</label>
            <input type="email" value={authForm.email} onChange={onUpdateEmail} required />
          </div>
          <div className="field">
            <label>Password</label>
            <input
              type="password"
              value={authForm.password}
              onChange={onUpdatePassword}
              required
              minLength={8}
            />
          </div>
          {authStatus.msg && <p className={`status ${authStatus.type}`}>{authStatus.msg}</p>}
          <p className="auth-switch">
            {authMode === "signup" ? "Already have an account?" : "New user?"}{" "}
            <button type="button" className="auth-inline-link" onClick={onSwitchMode}>
              {authMode === "signup" ? "Login" : "Sign Up"}
            </button>
          </p>
          <div className="auth-form-actions">
            <button type="submit" className="action-button" disabled={authLoading}>
              {authLoading ? "Please wait..." : authMode === "signup" ? "Create Account" : "Login"}
            </button>
            <button type="button" className="auth-btn auth-login" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
