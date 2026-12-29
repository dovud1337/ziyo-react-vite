import { Helmet } from 'react-helmet-async';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext.jsx';

const OG_LOCALE = { ru: 'ru_RU', tg: 'tg_TJ', en: 'en_US' };
const CONFIGURED_ORIGIN = import.meta.env.VITE_SITE_URL?.trim().replace(/\/+$/, '') || '';

export default function SeoHead({ title, description, noindex = false }) {
  const { t, language } = useLanguage();
  const location = useLocation();
  const pageTitle = title ? `${title} · NOOR` : 'NOOR';
  const pageDescription = description ?? t('common.siteDescription');
  const origin = CONFIGURED_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : '');
  const url = origin ? `${origin}${location.pathname}` : '';

  return (
    <Helmet>
      <title>{pageTitle}</title>
      <meta name="description" content={pageDescription} />
      <meta name="robots" content={noindex ? 'noindex, nofollow' : 'index, follow'} />
      {!noindex && url && <link rel="canonical" href={url} />}
      <meta property="og:site_name" content="NOOR" />
      <meta property="og:title" content={pageTitle} />
      <meta property="og:description" content={pageDescription} />
      <meta property="og:type" content="website" />
      <meta property="og:locale" content={OG_LOCALE[language]} />
      {!noindex && url && <meta property="og:url" content={url} />}
      <meta name="twitter:card" content="summary" />
      <meta name="twitter:title" content={pageTitle} />
      <meta name="twitter:description" content={pageDescription} />
    </Helmet>
  );
}
