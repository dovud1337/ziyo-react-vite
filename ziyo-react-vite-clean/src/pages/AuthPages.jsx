import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Button from '../components/Button.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import LanguageSwitcher from '../components/LanguageSwitcher.jsx';
import SeoHead from '../components/SeoHead.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';

export default function AuthPage({ mode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, loginWithGoogle, register, resetPassword, updatePassword } = useApp((state) => ({
    login: state.login, loginWithGoogle: state.loginWithGoogle, register: state.register,
    resetPassword: state.resetPassword, updatePassword: state.updatePassword,
  }));
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { setSent(false); setError(''); setPassword(''); setSubmitting(false); }, [mode]);

  const content = {
    login: [t('auth.login'), t('auth.noAccount'), '/register', t('auth.signUp')],
    register: [t('auth.createAccount'), t('auth.alreadyHaveAccount'), '/login', t('auth.login')],
    forgot: [t('auth.restorePassword'), t('auth.rememberedPassword'), '/login', t('auth.login')],
    reset: [t('auth.newPassword'), t('auth.rememberedPassword'), '/login', t('auth.login')],
  }[mode];

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        await resetPassword(email);
        setSent(true);
        return;
      } else if (mode === 'reset') {
        await updatePassword(password);
      } else if (mode === 'login') {
        await login(email, password);
      } else {
        if (!await register(name, email, password)) { setSent(true); return; }
      }
      navigate(location.state?.from ?? '/student');
    } catch (err) {
      setError(err.message ?? t('auth.genericError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError('');
    setSubmitting(true);
    try {
      await loginWithGoogle(location.state?.from);
    } catch (err) {
      setError(err.message ?? t('auth.genericError'));
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead title={content[0]} noindex />
      <div className="auth-page__theme"><LanguageSwitcher /><ThemeToggle /></div>
      <form className="auth-card panel" onSubmit={handleSubmit}>
        <Link to="/" className="logo">NOOR</Link>
        <h1>{content[0]}</h1>
        {sent ? (
          <p>{t(mode === 'register' ? 'release.confirmEmail' : 'auth.resetInstructionsSent', { email })}</p>
        ) : (
          <>
            {mode === 'register' && (
              <label>{t('auth.name')}<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
            )}
            {mode !== 'reset' && <label>{t('auth.email')}<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>}
            {mode !== 'forgot' && (
              <label>{t('auth.password')}<input required type="password" minLength={mode === 'login' ? undefined : 6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            )}
            {error && <p className="error-message">{error}</p>}
            <Button type="submit" disabled={submitting}>{submitting ? t('auth.pleaseWait') : t('auth.continueBtn')}</Button>
            {(mode === 'login' || mode === 'register') && (
              <>
                <div className="auth-divider"><span>{t('auth.orDivider')}</span></div>
                <Button variant="secondary" onClick={handleGoogleAuth} disabled={submitting}>
                  <svg className="auth-google-icon" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
                    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
                    <path fill="#FBBC05" d="M3.96 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3-2.33Z" />
                    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
                  </svg>
                  {t('auth.continueWithGoogle')}
                </Button>
              </>
            )}
          </>
        )}
        <p>{content[1]} <Link to={content[2]} state={location.state}>{content[3]}</Link></p>
        {mode === 'login' && <Link to="/forgot-password" state={location.state}>{t('auth.restorePassword')}</Link>}
      </form>
    </div>
  );
}
