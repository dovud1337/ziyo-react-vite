const GA_ID = import.meta.env.VITE_GA_MEASUREMENT_ID?.trim();
const VALID_GA_ID = GA_ID && /^G-[A-Z0-9]+$/i.test(GA_ID) ? GA_ID : '';

let initialized = false;

export function initAnalytics() {
  if (!VALID_GA_ID || initialized || typeof window === 'undefined' || typeof document === 'undefined') return false;
  initialized = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', VALID_GA_ID, { send_page_view: false });

  if (!document.querySelector(`script[data-ga-id="${VALID_GA_ID}"]`)) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(VALID_GA_ID)}`;
    script.dataset.gaId = VALID_GA_ID;
    document.head.appendChild(script);
  }
  return true;
}

export function trackPageView(path) {
  if (!VALID_GA_ID || typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  window.gtag('event', 'page_view', {
    page_path: path,
    page_location: window.location.href,
    page_title: document.title,
  });
}
