import { useLanguage } from '../context/LanguageContext.jsx';

export function PageSkeleton() {
  const { t } = useLanguage();
  return (
    <div className="panel skeleton-panel" role="status" aria-live="polite">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="skeleton skeleton-line skeleton-line--sm" />
      <div className="skeleton skeleton-line skeleton-line--lg" />
      <div className="skeleton skeleton-line skeleton-line--md" />
      <div className="skeleton skeleton-block" />
    </div>
  );
}

export function CourseGridSkeleton({ count = 4 }) {
  const { t } = useLanguage();
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="course-grid">
        {Array.from({ length: count }, (_, idx) => (
          <div className="course-card skeleton-card" key={idx} aria-hidden="true">
            <div className="skeleton skeleton-thumb" />
            <div className="course-card__content">
              <div className="skeleton skeleton-line skeleton-line--sm" />
              <div className="skeleton skeleton-line skeleton-line--lg" />
              <div className="skeleton skeleton-line skeleton-line--md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CatalogSkeleton() {
  const { t } = useLanguage();
  return (
    <div role="status" aria-live="polite" className="skeleton-stack">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="skeleton skeleton-line skeleton-line--lg" />
      <div className="panel skeleton-panel">
        {Array.from({ length: 5 }, (_, idx) => (
          <div className="skeleton skeleton-row" key={idx} aria-hidden="true" />
        ))}
      </div>
    </div>
  );
}

export function CourseDetailSkeleton() {
  const { t } = useLanguage();
  return (
    <div role="status" aria-live="polite" className="skeleton-stack">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="course-hero">
        <div className="skeleton-stack">
          <div className="skeleton skeleton-line skeleton-line--sm" />
          <div className="skeleton skeleton-line skeleton-line--lg" />
          <div className="skeleton skeleton-line skeleton-line--md" />
          <div className="skeleton skeleton-block" />
        </div>
        <div className="purchase-card">
          <div className="skeleton skeleton-thumb" />
          <div className="skeleton skeleton-line skeleton-line--md" />
          <div className="skeleton skeleton-line skeleton-line--lg" />
        </div>
      </div>
    </div>
  );
}
