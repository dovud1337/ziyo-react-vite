import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';

export default function ToastStack() {
  const { toasts, dismissToast } = useApp((s) => ({
    toasts: s.toasts,
    dismissToast: s.dismissToast,
  }));
  const { t } = useLanguage();

  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast__close"
            aria-label={t('common.close')}
            onClick={() => dismissToast(toast.id)}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
