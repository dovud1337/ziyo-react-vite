import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { sidebarGroups } from '../data/navigation.js';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import LanguageSwitcher from '../components/LanguageSwitcher.jsx';
import ToastStack from '../components/Toast.jsx';

function Header({ onToggleMenu, menuOpen, menuButton }) {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { user, cartIds } = useApp((state) => ({ user: state.user, cartIds: state.cartIds }));
  const { t } = useLanguage();

  const handleSearch = (event) => {
    event.preventDefault();
    navigate(query.trim() ? `/catalog?q=${encodeURIComponent(query.trim())}` : '/catalog');
  };

  return (
    <header className="header">
      <button type="button" ref={menuButton} className="menu-button" aria-label={t('release.menu')} aria-expanded={menuOpen} aria-controls="site-sidebar" onClick={onToggleMenu}>☰</button>
      <NavLink to="/" className="logo"><span className="logo-mark" aria-hidden="true">✳</span>NOOR<span className="logo-dot">.</span></NavLink>
      <nav className="header__nav">
        <NavLink to="/catalog">{t('nav.catalog')}</NavLink>
        <NavLink to="/instructors">{t('nav.instructors')}</NavLink>
        <NavLink to="/business">{t('nav.business')}</NavLink>
        <NavLink to="/teach">{t('nav.teach')}</NavLink>
      </nav>
      <form className="header__search" onSubmit={handleSearch}>
        <input
          aria-label={t('nav.searchPlaceholder')}
          placeholder={t('nav.searchPlaceholder')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </form>
      <LanguageSwitcher />
      <ThemeToggle />
      <NavLink to="/cart" className="header__cart" aria-label={t('nav.cart')}>
        <span aria-hidden="true">🛒</span>
        {cartIds.length > 0 && <span className="header__cart-badge">{cartIds.length}</span>}
      </NavLink>
      {user ? (
        <NavLink to="/student/profile" className="avatar">
          {user.name?.[0]?.toUpperCase() ?? '?'}
        </NavLink>
      ) : (
        <div className="header__auth">
          <Link to="/login" className="button button--secondary">{t('nav.login')}</Link>
          <Link to="/register" className="button button--primary">{t('nav.register')}</Link>
        </div>
      )}
    </header>
  );
}

function Sidebar({ open, onClose }) {
  const navigate = useNavigate();
  const { user, logout } = useApp((state) => ({ user: state.user, logout: state.logout }));
  const { t } = useLanguage();
  const location = useLocation();
  const onInstructorRoute = location.pathname.startsWith('/instructor');

  const handleLogout = async () => {
    try {
      await logout();
      onClose();
      navigate('/');
    } catch {
      onClose();
    }
  };

  return (
    <>
      {open && <div className="sidebar-overlay" onClick={onClose} />}
      <aside inert={!open} aria-hidden={!open} id="site-sidebar" className={`sidebar${open ? ' sidebar--open' : ''}`}>
        {sidebarGroups.map((group) => (
          <div key={group.titleKey} className="sidebar__group">
            <span>{t(group.titleKey)}</span>
            {group.items.map(([to, labelKey]) => (
              <NavLink key={to} to={to} end={to === '/'} onClick={onClose}>
                <span className="nav-symbol" aria-hidden="true">{({ '/': '⌂', '/catalog': '▦', '/instructors': '◈', '/business': '◫', '/teach': '✎', '/cart': '🛒', '/student': '◎', '/student/courses': '▤', '/student/wishlist': '♡', '/student/orders': '◩', '/student/notifications': '♧', '/student/certificates': '☆', '/student/profile': '◉', '/student/settings': '⚙', '/help': '?' })[to] ?? '◇'}</span>{t(labelKey)}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="sidebar__group">
          <span>{t('nav.forAuthor')}</span>
          <NavLink to="/instructor" onClick={onClose}>{t('nav.studio')}</NavLink>
        </div>
        <div className="sidebar__group">
          <span>{t('nav.management')}</span>
          {user?.isAdmin && <NavLink to="/admin" onClick={onClose}>{t('nav.adminPanel')}</NavLink>}
          {user ? (
            <button type="button" className="sidebar__logout" onClick={handleLogout}>{t('nav.logout')}</button>
          ) : (
            <>
              <NavLink to="/login" onClick={onClose}>{t('nav.login')}</NavLink>
              <NavLink to="/register" onClick={onClose}>{t('nav.register')}</NavLink>
            </>
          )}
        </div>
        {user && !onInstructorRoute && (
          <div className="panel" style={{ margin: '8px 4px 0', display: 'grid', gap: 10 }}>
            <span className="eyebrow">{t('sidebar.becomeAuthorEyebrow')}</span>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>{t('sidebar.becomeAuthorText')}</p>
            <Link className="button button--primary" to="/instructor/create" onClick={onClose} style={{ fontSize: 13, padding: '9px 14px' }}>{t('sidebar.becomeAuthorCta')}</Link>
          </div>
        )}
      </aside>
    </>
  );
}

export default function MainLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef(null);
  const closeMenu = () => {
    setMenuOpen(false);
    menuButton.current?.focus();
  };
  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event) => { if (event.key === 'Escape') closeMenu(); };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const root = document.documentElement;
    let frame = null;
    let latestEvent = null;
    const applyMove = () => {
      frame = null;
      const mx = (latestEvent.clientX / window.innerWidth - 0.5) * 2;
      const my = (latestEvent.clientY / window.innerHeight - 0.5) * 2;
      root.style.setProperty('--page-mx', (mx * 70).toFixed(1));
      root.style.setProperty('--page-my', (my * 70).toFixed(1));
    };
    const handleMouseMove = (event) => {
      latestEvent = event;
      if (frame === null) frame = requestAnimationFrame(applyMove);
    };
    window.addEventListener('mousemove', handleMouseMove);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <div className="bg-glow" aria-hidden="true">
        <div className="bg-glow__inner">
          <span className="bg-glow__blob bg-glow__blob--a" />
          <span className="bg-glow__blob bg-glow__blob--b" />
          <span className="bg-glow__blob bg-glow__blob--c" />
        </div>
      </div>
      <div className="app-shell">
        <Header menuButton={menuButton} menuOpen={menuOpen} onToggleMenu={() => setMenuOpen((v) => !v)} />
        <Sidebar open={menuOpen} onClose={closeMenu} />
        <main className="main-content">
          <Outlet />
        </main>
        <ToastStack />
      </div>
    </>
  );
}
