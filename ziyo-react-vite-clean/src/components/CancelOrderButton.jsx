import { useState } from 'react';
import { useLanguage } from '../context/LanguageContext.jsx';
import { supabase } from '../lib/supabaseClient.js';
import { useApp } from '../store/appStore.js';
import Button from './Button.jsx';
import ConfirmModal from './ConfirmModal.jsx';

export default function CancelOrderButton({ orderId, onCancelled }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { notify, reloadUser } = useApp((s) => ({ notify: s.notify, reloadUser: s.reloadUser }));
  async function cancel() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('cancel_order', { p_order: orderId });
      if (error) throw error;
      setOpen(false);
      onCancelled();
      await reloadUser();
    } catch (error) {
      notify(error.message ?? t('auth.genericError'), 'error');
    } finally {
      setBusy(false);
    }
  }
  return <>
    <Button variant="secondary" onClick={() => setOpen(true)}>{t('operations.cancelOrder')}</Button>
    <ConfirmModal open={open} busy={busy} danger title={t('operations.cancelOrder')}
      description={t('operations.confirmCancel')} confirmLabel={t('operations.cancelOrder')}
      onCancel={() => setOpen(false)} onConfirm={cancel} />
  </>;
}
