import { useEffect, useRef, useState } from 'react';
import { Activity, AlertCircle, Eye, EyeOff, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authStore';
import { attachFormAriaSync } from '../utils/formAriaSync';

function resolvePostLoginPath(user, fromPath) {
  if (user?.role === 'patient') {
    return fromPath.startsWith('/profile') || fromPath.startsWith('/settings') ? fromPath : '/profile';
  }
  if (user?.role === 'admin') {
    return fromPath === '/' || fromPath === '/profile' ? '/admin' : fromPath;
  }
  return fromPath === '/admin' || fromPath === '/profile' ? '/' : fromPath;
}

export default function LoginPage() {
  const { user, isAuthenticated, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = location.state?.from?.pathname || '/';

  const [mode, setMode] = useState('login');
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [signupRole, setSignupRole] = useState('patient');
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  const loginFormRef = useRef(null);
  const signupFormRef = useRef(null);

  useEffect(() => {
    const form = mode === 'login' ? loginFormRef.current : signupFormRef.current;
    return attachFormAriaSync(form);
  }, [mode]);

  if (isAuthenticated) {
    return <Navigate to={resolvePostLoginPath(user, fromPath)} replace />;
  }

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setServerError('');
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector(':invalid');
      firstInvalid?.focus();
      return;
    }
    setSubmitting(true);
    const res = await login({ email: loginEmail.trim(), password: loginPassword });
    setSubmitting(false);
    if (!res.ok) {
      setServerError(res.error);
      return;
    }
    navigate(resolvePostLoginPath(res.user, fromPath), { replace: true });
  };

  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector(':invalid');
      firstInvalid?.focus();
      return;
    }
    setSubmitting(true);
    const res = await register({
      full_name: signupName.trim(),
      email: signupEmail.trim(),
      password: signupPassword,
      role: signupRole,
    });
    setSubmitting(false);
    if (!res.ok) {
      setServerError(res.error);
      return;
    }
    navigate(resolvePostLoginPath(res.user, '/'), { replace: true });
  };

  const fillDemoCredentials = (email, password) => {
    setMode('login');
    setServerError('');
    setLoginEmail(email);
    setLoginPassword(password);
  };

  return (
    <div className="nm-auth-shell">
      <main className="nm-auth-container">
        <div className="nm-auth-card nm-card">
          <div className="nm-auth-brand">
            <div className="nm-brand-mark">
              <Activity size={22} strokeWidth={2.5} />
            </div>
            <div>
              <div className="nm-brand-name">NeuroMed</div>
              <div className="nm-brand-sub">AI Clinical Suite</div>
            </div>
          </div>

          <div className="nm-auth-tabs" role="tablist" aria-label="Mode d'authentification">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`nm-btn nm-btn-sm ${mode === 'login' ? 'nm-btn-primary' : 'nm-btn-ghost'}`}
              onClick={() => switchMode('login')}
            >
              <KeyRound size={15} />
              <span>Connexion</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`nm-btn nm-btn-sm ${mode === 'register' ? 'nm-btn-primary' : 'nm-btn-ghost'}`}
              onClick={() => switchMode('register')}
            >
              <UserPlus size={15} />
              <span>Créer un compte</span>
            </button>
          </div>

          {serverError && (
            <div className="nm-alert nm-alert-danger" role="alert">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{serverError}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form
              ref={loginFormRef}
              onSubmit={handleLoginSubmit}
              className="nm-stack"
              aria-labelledby="login-heading"
            >
              <div>
                <h1 id="login-heading" className="nm-auth-title">
                  Accès Patient, Clinicien &amp; Administration
                </h1>
                <p className="nm-card-subtitle">
                  Connectez-vous pour consulter vos résultats ou piloter les modèles IA.
                </p>
              </div>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="login-email">
                  Adresse e-mail <span aria-hidden="true">*</span>
                </label>
                <span id="login-email-hint" className="nm-form-hint-top">
                  Format : nom@domaine.fr
                </span>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  className="nm-input nm-auth-input"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="next"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  aria-describedby="login-email-hint"
                  data-error="login-email-error"
                />
                <div id="login-email-error" className="nm-field-error">
                  <span role="img" aria-label="Erreur">
                    ❌
                  </span>{' '}
                  Saisissez une adresse e-mail valide (ex. nom@domaine.fr).
                </div>
              </div>

              <div className="nm-field nm-auth-field">
                <div className="nm-label-row">
                  <label className="nm-label" htmlFor="login-password">
                    Mot de passe <span aria-hidden="true">*</span>
                  </label>
                  <button
                    type="button"
                    className="nm-password-toggle"
                    aria-pressed={showLoginPassword}
                    aria-label={showLoginPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-describedby="login-toggle-warning"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                  >
                    {showLoginPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    <span>{showLoginPassword ? 'Masquer' : 'Afficher'}</span>
                  </button>
                </div>
                <span id="login-toggle-warning" className="visually-hidden">
                  Attention : affiche le mot de passe en clair à l&apos;écran.
                </span>
                <input
                  id="login-password"
                  name="password"
                  type={showLoginPassword ? 'text' : 'password'}
                  className="nm-input nm-auth-input"
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  data-error="login-password-error"
                />
                <div id="login-password-error" className="nm-field-error">
                  <span role="img" aria-label="Erreur">
                    ❌
                  </span>{' '}
                  Veuillez saisir votre mot de passe.
                </div>
              </div>

              <button type="submit" className="nm-btn nm-btn-primary nm-btn-lg" disabled={submitting}>
                <KeyRound size={17} />
                <span>{submitting ? 'Connexion en cours...' : 'Se connecter'}</span>
              </button>
            </form>
          ) : (
            <form
              ref={signupFormRef}
              onSubmit={handleSignupSubmit}
              className="nm-stack"
              aria-labelledby="signup-heading"
            >
              <div>
                <h1 id="signup-heading" className="nm-auth-title">
                  Créer un compte NeuroMed
                </h1>
                <p className="nm-card-subtitle">
                  Choisissez un profil Patient pour consulter vos résultats ou Clinicien pour analyser des dossiers.
                </p>
              </div>

              <fieldset className="nm-role-fieldset">
                <legend className="nm-label">Type de compte</legend>
                <div className="nm-role-options">
                  <div className="nm-role-option">
                    <input
                      type="radio"
                      id="signup-role-patient"
                      name="role"
                      value="patient"
                      checked={signupRole === 'patient'}
                      onChange={(e) => setSignupRole(e.target.value)}
                    />
                    <label htmlFor="signup-role-patient">
                      <strong>Patient</strong>
                      <span>Voir mon profil et mes résultats</span>
                    </label>
                  </div>
                  <div className="nm-role-option">
                    <input
                      type="radio"
                      id="signup-role-clinician"
                      name="role"
                      value="clinician"
                      checked={signupRole === 'clinician'}
                      onChange={(e) => setSignupRole(e.target.value)}
                    />
                    <label htmlFor="signup-role-clinician">
                      <strong>Clinicien</strong>
                      <span>Exécuter les diagnostics IA</span>
                    </label>
                  </div>
                </div>
              </fieldset>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="signup-name">
                  Nom complet <span aria-hidden="true">*</span>
                </label>
                <span id="signup-name-hint" className="nm-form-hint-top">
                  Prénom et nom (2 à 100 caractères)
                </span>
                <input
                  id="signup-name"
                  name="full_name"
                  type="text"
                  className="nm-input nm-auth-input"
                  autoComplete="name"
                  enterKeyHint="next"
                  required
                  minLength={2}
                  maxLength={100}
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  aria-describedby="signup-name-hint"
                  data-error="signup-name-error"
                />
                <div id="signup-name-error" className="nm-field-error">
                  <span role="img" aria-label="Erreur">
                    ❌
                  </span>{' '}
                  Indiquez votre nom complet (au moins 2 caractères).
                </div>
              </div>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="signup-email">
                  Adresse e-mail <span aria-hidden="true">*</span>
                </label>
                <span id="signup-email-hint" className="nm-form-hint-top">
                  Format : nom@domaine.fr
                </span>
                <input
                  id="signup-email"
                  name="email"
                  type="email"
                  className="nm-input nm-auth-input"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="next"
                  required
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  aria-describedby="signup-email-hint"
                  data-error="signup-email-error"
                />
                <div id="signup-email-error" className="nm-field-error">
                  <span role="img" aria-label="Erreur">
                    ❌
                  </span>{' '}
                  Saisissez une adresse e-mail valide (ex. nom@domaine.fr).
                </div>
              </div>

              <div className="nm-field nm-auth-field">
                <div className="nm-label-row">
                  <label className="nm-label" htmlFor="signup-password">
                    Nouveau mot de passe <span aria-hidden="true">*</span>
                  </label>
                  <button
                    type="button"
                    className="nm-password-toggle"
                    aria-pressed={showSignupPassword}
                    aria-label={showSignupPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-describedby="signup-toggle-warning"
                    onClick={() => setShowSignupPassword((prev) => !prev)}
                  >
                    {showSignupPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    <span>{showSignupPassword ? 'Masquer' : 'Afficher'}</span>
                  </button>
                </div>
                <span id="signup-toggle-warning" className="visually-hidden">
                  Attention : affiche le mot de passe en clair à l&apos;écran.
                </span>
                <ul id="signup-password-rules" className="nm-password-rules">
                  <li>Au moins 8 caractères</li>
                  <li>Une lettre majuscule et une minuscule</li>
                  <li>Un chiffre et un caractère spécial</li>
                </ul>
                <input
                  id="signup-password"
                  name="password"
                  type={showSignupPassword ? 'text' : 'password'}
                  className="nm-input nm-auth-input"
                  autoComplete="new-password"
                  enterKeyHint="done"
                  required
                  minLength={8}
                  pattern="(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\W_]).{8,}"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  aria-describedby="signup-password-rules"
                  data-error="signup-password-error"
                />
                <div id="signup-password-error" className="nm-field-error">
                  <span role="img" aria-label="Erreur">
                    ❌
                  </span>{' '}
                  Le mot de passe doit respecter toutes les règles ci-dessus.
                </div>
              </div>

              <button type="submit" className="nm-btn nm-btn-primary nm-btn-lg" disabled={submitting}>
                <UserPlus size={17} />
                <span>{submitting ? 'Création en cours...' : 'Créer un compte'}</span>
              </button>
            </form>
          )}

          <section className="nm-demo-accounts" aria-label="Comptes de test locaux">
            <div className="nm-row" style={{ marginBottom: '0.5rem' }}>
              <ShieldCheck size={16} color="var(--nm-primary)" />
              <strong style={{ fontSize: '0.84rem' }}>Comptes pré-configurés (local)</strong>
            </div>
            <div className="nm-demo-grid-3">
              <div className="nm-demo-item">
                <div>
                  <div className="nm-badge nm-badge-info">Patient</div>
                  <div className="nm-mono" style={{ fontSize: '0.74rem', marginTop: '0.3rem' }}>
                    patient@neuromed.local
                  </div>
                  <div className="nm-mono" style={{ fontSize: '0.72rem', color: 'var(--nm-text-muted)' }}>
                    Patient@2026!
                  </div>
                </div>
                <button
                  type="button"
                  className="nm-btn nm-btn-outline nm-btn-sm"
                  onClick={() => fillDemoCredentials('patient@neuromed.local', 'Patient@2026!')}
                >
                  Remplir Patient
                </button>
              </div>

              <div className="nm-demo-item">
                <div>
                  <div className="nm-badge nm-badge-neutral">Clinicien</div>
                  <div className="nm-mono" style={{ fontSize: '0.74rem', marginTop: '0.3rem' }}>
                    clinician@neuromed.local
                  </div>
                  <div className="nm-mono" style={{ fontSize: '0.72rem', color: 'var(--nm-text-muted)' }}>
                    Clinician@2026!
                  </div>
                </div>
                <button
                  type="button"
                  className="nm-btn nm-btn-outline nm-btn-sm"
                  onClick={() => fillDemoCredentials('clinician@neuromed.local', 'Clinician@2026!')}
                >
                  Remplir Clinicien
                </button>
              </div>

              <div className="nm-demo-item">
                <div>
                  <div className="nm-badge nm-badge-teal">Administrateur</div>
                  <div className="nm-mono" style={{ fontSize: '0.74rem', marginTop: '0.3rem' }}>
                    admin@neuromed.local
                  </div>
                  <div className="nm-mono" style={{ fontSize: '0.72rem', color: 'var(--nm-text-muted)' }}>
                    Admin@NeuroMed2026!
                  </div>
                </div>
                <button
                  type="button"
                  className="nm-btn nm-btn-outline nm-btn-sm"
                  onClick={() => fillDemoCredentials('admin@neuromed.local', 'Admin@NeuroMed2026!')}
                >
                  Remplir Admin
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
