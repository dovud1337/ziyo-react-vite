import { useEffect, useId, useRef } from 'react';
import Button from './Button.jsx';
import { useLanguage } from '../context/LanguageContext.jsx';

export default function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  busy = false,
  danger = false,
  onConfirm,
  onCancel,
  children,
}) {
  const { t } = useLanguage();

  const dialog = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement;
    dialog.current?.querySelector('button')?.focus();
    return () => { if (trigger?.isConnected) trigger.focus(); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) onCancel?.();
      if (event.key === 'Tab') {
        const nodes = dialog.current.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]');
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (!first || !dialog.current.contains(document.activeElement) ||
            (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={() => !busy && onCancel?.()}>
      <div
        className="modal-card panel"
        role="dialog"
        aria-modal="true"
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} style={{ margin: 0 }}>{title}</h2>
        {description && <p style={{ margin: 0, color: 'var(--muted)' }}>{description}</p>}
        {children}
        <div className="modal-actions">
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={busy} onClick={onConfirm}>
            {busy ? t('common.saving') : (confirmLabel ?? t('common.confirm'))}
          </Button>
        </div>
      </div>
    </div>
  );
}
