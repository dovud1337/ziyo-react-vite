import CancelOrderButton from '../components/CancelOrderButton.jsx';
import { supabase } from '../lib/supabaseClient.js';
import { useRemoteRead } from '../hooks/useRemoteRead.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams, useNavigate } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import Button from '../components/Button.jsx';
import { PageSkeleton } from '../components/Skeleton.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { coupons } from '../data/coupons.js';
import { getEffectivePrice, hasDiscount } from '../utils/courseHelpers.js';

function CheckoutStepper({ step }) {
  const { t } = useLanguage();
  const steps = [t('checkout.stepCart'), t('checkout.stepPayment'), t('checkout.stepAccess')];
  return (
    <div className="checkout-stepper">
      {steps.map((label, index) => (
        <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, flex: index < steps.length - 1 ? '0 0 auto' : undefined }}>
          <span className={`checkout-stepper__step${index === step ? ' checkout-stepper__step--active' : ''}${index < step ? ' checkout-stepper__step--done' : ''}`}>
            <span className="checkout-stepper__num">{index < step ? '✓' : index + 1}</span>
            {label}
          </span>
          {index < steps.length - 1 && <span className="checkout-stepper__line" />}
        </span>
      ))}
    </div>
  );
}

function CartData({ children }) {
  const { userDataLoaded, userDataError, coursesLoaded, coursesError, reloadUser, refreshCourses } = useApp((s) => ({
    userDataLoaded: s.userDataLoaded, userDataError: s.userDataError, coursesLoaded: s.coursesLoaded,
    coursesError: s.coursesError, reloadUser: s.reloadUser, refreshCourses: s.refreshCourses,
  }));
  const { t } = useLanguage();
  if (userDataError || coursesError) return <div className="panel" role="alert">
    <p>{userDataError || coursesError}</p>
    <Button onClick={() => userDataError ? reloadUser() : refreshCourses().catch(() => {})}>{t('common.retry')}</Button>
  </div>;
  if (!userDataLoaded || !coursesLoaded) return <PageSkeleton />;
  return children;
}

export function CartPage() { return <CartData><Cart /></CartData>; }
export function CheckoutPage() { return <CartData><Checkout /></CartData>; }

function Cart() {
  const { courses, cartIds, removeFromCart, notify } = useApp((state) => ({
    courses: state.courses, cartIds: state.cartIds, removeFromCart: state.removeFromCart, notify: state.notify,
  }));
  const { t } = useLanguage();
  const navigate = useNavigate();
  const items = courses.filter((course) => cartIds.includes(course.id));
  const [error, setError] = useState('');
  const total = items.reduce((sum, course) => sum + getEffectivePrice(course), 0);

  if (cartIds.length === 0) {
    return (
      <>
        <CheckoutStepper step={0} />
        <PageHeader eyebrow={t('cart.purchases')} title={t('cart.cartTitle')} description={t('cart.cartDescription')} />
        <div className="panel empty-state">
          <h2>{t('cart.emptyCart')}</h2>
          <p>{t('cart.addFromCatalog')}</p>
          <Link className="button button--primary" to="/catalog">{t('common.goToCatalog')}</Link>
        </div>
      </>
    );
  }

  return (
    <>
      <CheckoutStepper step={0} />
      <PageHeader eyebrow={t('cart.purchases')} title={t('cart.cartTitle')} description={t('cart.cartDescription')} />
      {error && <p role="alert">{error}</p>}
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>{t('cart.courseColumn')}</th><th>{t('cart.teacherColumn')}</th><th>{t('cart.priceColumn')}</th><th></th></tr></thead>
          <tbody>
            {cartIds.filter((id) => !items.some((course) => course.id === id)).map((id) => <tr key={id}>
              <td colSpan={3}>{t('operations.unavailableCourse')} · #{id}</td>
              <td><Button variant="secondary" onClick={() => removeFromCart(id).catch((err) => setError(err.message))}>{t('cart.remove')}</Button></td>
            </tr>)}
            {items.map((course) => (
              <tr key={course.id}>
                <td>{course.title}</td>
                <td>{course.teacher}</td>
                <td>
                  {hasDiscount(course) && <span className="price-original">{course.price} TJS</span>}
                  {getEffectivePrice(course)} TJS
                </td>
                <td><Button variant="secondary" onClick={() => removeFromCart(course.id).then(() => notify(t('toast.removedFromCart'), 'info')).catch((err) => setError(err.message))}>{t('cart.remove')}</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="section purchase-card" style={{ maxWidth: 320 }}>
        <strong>{t('cart.total', { total })}</strong>
        <Button disabled={!items.length} onClick={() => navigate('/checkout')}>{t('cart.checkout')}</Button>
      </section>
    </>
  );
}

const PAYMENT_METHODS = ['alif', 'dc', 'km', 'card'];

function Checkout() {
  const { user, courses, cartIds, pendingOrder, setPendingOrder } = useApp((state) => ({
    user: state.user, courses: state.courses, cartIds: state.cartIds, pendingOrder: state.pendingOrder, setPendingOrder: state.setPendingOrder,
  }));
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [method, setMethod] = useState('alif');
  const [requestId] = useState(() => crypto.randomUUID());
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponError, setCouponError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  if (pendingOrder) return <Navigate to={`/payment-success?order=${pendingOrder}`} replace />;
  if (cartIds.length === 0) {
    return <Navigate to="/cart" replace />;
  }

  const items = courses.filter((course) => cartIds.includes(course.id));
  if (!items.length) return <Navigate to="/cart" replace />;
  const subtotal = items.reduce((sum, course) => sum + getEffectivePrice(course), 0);
  const discountPercent = appliedCoupon ? coupons[appliedCoupon] : 0;
  const total = items.reduce((cents, course) =>
    cents + Math.round(Math.round(getEffectivePrice(course) * 100) * (100 - discountPercent) / 100), 0) / 100;
  const discountAmount = Number((subtotal - total).toFixed(2));

  const handleApplyCoupon = (event) => {
    event.preventDefault();
    const code = couponInput.trim().toUpperCase();
    if (coupons[code]) {
      setAppliedCoupon(code);
      setCouponError('');
    } else {
      setAppliedCoupon(null);
      setCouponError(t('checkout.couponNotFound'));
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError('');
    setSubmitting(true);
    try {
      const buyerId = user?.id;
      const { data: orderId, error } = await supabase.rpc('create_order', {
        p_request: requestId, p_courses: items.map((item) => item.id), p_coupon: appliedCoupon ?? '', p_method: method, p_total: total,
      });
      if (error) throw error;
      if (total > 0 && buyerId) setPendingOrder(buyerId, orderId);
      navigate(`/payment-success?order=${orderId}`, { replace: true });
    } catch (err) {
      setSubmitError(err.message ?? t('checkout.orderFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <CheckoutStepper step={1} />
      <PageHeader eyebrow={t('cart.purchases')} title={t('checkout.paymentTitle')} description={t('checkout.paymentDescription')} />
      <div className="checkout-layout">
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="panel" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>{t('checkout.paymentMethod')}</h3>
            {PAYMENT_METHODS.map((id) => (
              <label
                key={id}
                className="payment-method-row"
                style={{ cursor: 'pointer', borderColor: method === id ? 'var(--green)' : 'var(--line)' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input type="radio" name="payment-method" checked={method === id} onChange={() => setMethod(id)} />
                  <strong>{t(`checkout.method.${id}.label`)}</strong>
                </span>
                <span style={{ color: 'var(--muted)', fontSize: 13 }}>{t(`checkout.method.${id}.hint`)}</span>
              </label>
            ))}
          </div>

          <form className="panel form" onSubmit={handleSubmit}>
            <p>{t('release.paymentNotice')}</p>
            {submitError && <p className="error-message">{submitError}</p>}
            <Button type="submit" disabled={submitting}>{submitting ? t('checkout.paying') : t('release.placeOrder', { total })}</Button>
          </form>
        </div>

        <aside className="panel order-summary">
          <span className="eyebrow">{t('checkout.orderSummary')}</span>
          {items.map((course) => (
            <div className="order-summary__row" key={course.id}><span>{course.title}</span><span>{getEffectivePrice(course)} TJS</span></div>
          ))}
          <label style={{ display: 'grid', gap: 7, fontWeight: 700, marginTop: 8 }}>{t('checkout.couponLabel')}
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={couponInput} onChange={(event) => setCouponInput(event.target.value)} placeholder={t('checkout.couponPlaceholder')} />
              <Button type="button" variant="secondary" onClick={handleApplyCoupon}>{t('checkout.apply')}</Button>
            </div>
          </label>
          {couponError && <p className="error-message">{couponError}</p>}
          {appliedCoupon && <p style={{ color: 'var(--green)', margin: 0 }}>{t('checkout.couponApplied', { code: appliedCoupon, percent: discountPercent })}</p>}
          <div className="order-summary__row"><span>{t('checkout.subtotalLabel')}</span><span>{subtotal} TJS</span></div>
          {discountAmount > 0 && <div className="order-summary__row"><span>{t('checkout.discountLabel')}</span><span>-{discountAmount} TJS</span></div>}
          <div className="order-summary__total"><span>{t('checkout.totalLabel')}</span><span>{total} TJS</span></div>

        </aside>
      </div>
    </>
  );
}

export function PaymentSuccessPage() {
  const [params] = useSearchParams();
  const orderId = params.get('order');
  const { user, userDataLoaded, reloadUser } = useApp((s) => ({
    user: s.user, userDataLoaded: s.userDataLoaded, reloadUser: s.reloadUser,
  }));
  const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(orderId ?? '');
  const read = useCallback(() => supabase.from('orders').select('id,status,total,order_items(course_id,title)')
    .eq('id', orderId).eq('user_id', user.id).maybeSingle(), [orderId, user?.id]);
  const receipt = useRemoteRead(validId && user && `${user.id}/${orderId}`, read);
  const refreshed = useRef(null);
  useEffect(() => {
    if (receipt.data?.status === 'confirmed' && refreshed.current !== orderId) {
      refreshed.current = orderId;
      reloadUser();
    }
  }, [receipt.data, orderId, reloadUser]);
  const { t } = useLanguage();
  if (!validId) return <Navigate to="/cart" replace />;
  if (!userDataLoaded || receipt.loading) return <PageSkeleton />;
  if (receipt.error) return <div role="alert">{receipt.error.message} <Button onClick={receipt.retry}>{t('common.retry')}</Button></div>;
  if (!receipt.data) return <Navigate to="/cart" replace />;
  if (receipt.data.status === 'cancelled') return <div className="panel empty-state">
    <h1>{t('operations.cancelled')}</h1>
    <Link className="button button--primary" to="/cart">{t('nav.cart')}</Link>
  </div>;
  if (receipt.data.status !== 'confirmed') return <div className="panel">
    <h1>{t('release.pending')}</h1><p>{t('release.paymentNotice')}</p>
    <p>{receipt.data.id} · {receipt.data.total} TJS</p><Button onClick={receipt.retry}>{t('release.refreshStatus')}</Button> <CancelOrderButton orderId={orderId} onCancelled={receipt.retry} />
  </div>;
  const titles = receipt.data.order_items.map((item) => item.title);

  return (
    <>
      <CheckoutStepper step={2} />
      <PageHeader eyebrow={t('cart.purchases')} title={t('paymentSuccess.title')} description={t('paymentSuccess.description')} />
      <div className="panel empty-state">
        <h2>{t('paymentSuccess.thanks')}</h2>
        {titles.length > 0 ? (
          <ul className="check-list">
            {receipt.data.order_items.map((item) => <li key={item.course_id}>{item.title}</li>)}
          </ul>
        ) : (
          <p>{t('paymentSuccess.addedToMyCourses')}</p>
        )}
        <Link className="button button--primary" to="/student/courses">{t('paymentSuccess.goToMyCourses')}</Link>
      </div>
    </>
  );
}
