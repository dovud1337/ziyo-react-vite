import { Component } from 'react';
import { useLanguage } from '../context/LanguageContext.jsx';

function ErrorFallback({ onReset }) {
  const { t } = useLanguage();
  return (
    <main className="auth-page">
      <div className="auth-card panel empty-state" role="alert">
        <span className="eyebrow">NOOR</span>
        <h1>{t('errors.boundaryTitle')}</h1>
        <p>{t('errors.boundaryDescription')}</p>
        <div className="error-actions">
          <button type="button" className="button button--primary" onClick={() => window.location.reload()}>
            {t('errors.reload')}
          </button>
          <a href="/" className="button button--secondary" onClick={onReset}>
            {t('notFound.goHome')}
          </a>
        </div>
      </div>
    </main>
  );
}

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return <ErrorFallback onReset={() => this.setState({ hasError: false })} />;
    }
    return this.props.children;
  }
}
