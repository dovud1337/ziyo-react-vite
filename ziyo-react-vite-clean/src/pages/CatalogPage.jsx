import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import SeoHead from '../components/SeoHead.jsx';
import StarRating from '../components/StarRating.jsx';
import CourseGrid from '../components/CourseGrid.jsx';
import Button from '../components/Button.jsx';
import { CatalogSkeleton } from '../components/Skeleton.jsx';
import { useCategories } from '../hooks/useCategories.js';
import { levels } from '../data/courses.js';
import { languageNames, languages } from '../i18n/translations.js';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { formatDuration, getAverageRating, getEffectivePrice, getLessonCount, getReviewCount, hasDiscount } from '../utils/courseHelpers.js';

const PAGE_SIZE = 10;

function CatalogRow({ course }) {
  const navigate = useNavigate();
  const { user, cartIds, addToCart, enrollments, wishlistIds, toggleWishlist, notify } = useApp((state) => ({
    user: state.user, cartIds: state.cartIds, addToCart: state.addToCart, enrollments: state.enrollments,
    wishlistIds: state.wishlistIds, toggleWishlist: state.toggleWishlist, notify: state.notify,
  }));
  const { t, translateCategory, translateLevel } = useLanguage();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const isEnrolled = Boolean(enrollments[course.id]);
  const isInCart = cartIds.includes(course.id);
  const saved = wishlistIds.includes(course.id);
  const rating = getAverageRating(course);
  const durationText = formatDuration(course.durationMinutes, t);
  const price = getEffectivePrice(course);

  const handleCartClick = (event) => {
    event.preventDefault();
    if (isEnrolled) return;
    if (isInCart) { navigate('/cart'); return; }
    if (!user) { navigate('/login', { state: { from: `/courses/${course.id}` } }); return; }
    setError('');
    setPending(true);
    addToCart(course.id)
      .then(() => notify(t('toast.addedToCart'), 'success'))
      .catch((err) => setError(err.message))
      .finally(() => setPending(false));
  };

  const handleWishlist = () => {
    if (!user) { navigate('/login', { state: { from: `/courses/${course.id}` } }); return; }
    toggleWishlist(course.id)
      .then(() => notify(t(saved ? 'toast.removedFromWishlist' : 'toast.addedToWishlist'), 'info'))
      .catch((err) => setError(err.message));
  };

  return (
    <tr>
      <td className="catalog-row-title">
        <Link to={`/courses/${course.id}`} style={{ fontWeight: 700 }}>{course.title}</Link>
        <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 2 }}>
          {translateCategory(course.category)} · {translateLevel(course.level)}
          {course.language ? ` · ${languageNames[course.language] ?? course.language}` : ''}
          {durationText ? ` · ${durationText}` : ''}
        </div>
      </td>
      <td><span className="catalog-mobile-label">{t('cart.teacherColumn')} · </span>{course.teacher}</td>
      <td>{getLessonCount(course)} {t('common.lessonsWord')}</td>
      <td>{rating != null ? <span><StarRating value={rating} /> {rating} ({getReviewCount(course)})</span> : t('common.noReviews')}</td>
      <td>
        {hasDiscount(course) && <span className="price-original">{course.price} TJS</span>}
        <strong>{price === 0 ? t('common.free') : `${price} TJS`}</strong>
      </td>
      <td>
        {error && <p role="alert">{error}</p>}
        <div className="inline-actions">
          <button
            type="button"
            className="button button--secondary"
            style={{ padding: '6px 10px' }}
            aria-pressed={saved}
            aria-label={saved ? t('courseCard.removeFromWishlist') : t('courseCard.addToWishlist')}
            onClick={handleWishlist}
          >
            {saved ? '♥' : '♡'}
          </button>
          {isEnrolled ? (
            <span className="tag tag--accent">{t('course.alreadyEnrolled')}</span>
          ) : (
            <button
              type="button"
              className={`course-card__cart-btn${isInCart ? ' course-card__cart-btn--in' : ''}`}
              onClick={handleCartClick}
              disabled={pending}
            >
              {isInCart ? t('course.inCartGoTo') : t('common.addToCart')}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export default function CatalogPage() {
  const { courses, coursesLoaded, coursesError, refreshCourses, recentlyViewedIds } = useApp((state) => ({
    courses: state.courses,
    coursesLoaded: state.coursesLoaded,
    coursesError: state.coursesError,
    refreshCourses: state.refreshCourses,
    recentlyViewedIds: state.recentlyViewedIds,
  }));
  const { t, translateCategory, translateLevel } = useLanguage();
  const { category: categoryParam } = useParams();
  const navigate = useNavigate();
  const { categories } = useCategories();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = (searchParams.get('q') ?? '').trim();
  const activeCategory = categoryParam ?? 'Все';
  const activeLevels = useMemo(() => searchParams.getAll('level'), [searchParams]);
  const priceType = searchParams.get('price') ?? 'all';
  const courseLang = searchParams.get('language') ?? 'all';
  const durationFilter = searchParams.get('duration') ?? 'any';
  const minPrice = searchParams.get('minPrice') ?? '';
  const maxPrice = searchParams.get('maxPrice') ?? '';
  const minRating = searchParams.get('rating') ?? '0';
  const sort = searchParams.get('sort') ?? 'newest';
  const page = Math.max(1, Number.parseInt(searchParams.get('page'), 10) || 1);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const updateFilter = (name, values, replace = false) => {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    next.delete(name);
    for (const value of Array.isArray(values) ? values : [values]) {
      if (value) next.append(name, value);
    }
    setSearchParams(next, { replace });
  };

  const selectCategory = (category) => {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    navigate({
      pathname: category === 'Все' ? '/catalog' : `/category/${encodeURIComponent(category)}`,
      search: next.toString(),
    });
  };

  const SORTS = [
    { value: 'newest', label: t('catalog.sortNewest') },
    { value: 'popular', label: t('platform.sortPopular') },
    { value: 'price-asc', label: t('catalog.sortPriceAsc') },
    { value: 'price-desc', label: t('catalog.sortPriceDesc') },
    { value: 'rating', label: t('catalog.sortRating') },
    { value: 'lessons', label: t('catalog.sortLessons') },
  ];

  const toggleLevel = (level) => {
    updateFilter('level', activeLevels.includes(level)
      ? activeLevels.filter((value) => value !== level)
      : [...activeLevels, level]);
  };

  const filteredCourses = useMemo(() => {
    let list = activeCategory === 'Все' ? courses : courses.filter((course) => course.category === activeCategory);

    if (query) {
      const needle = query.toLowerCase();
      list = list.filter((course) => `${course.title} ${course.teacher} ${course.category} ${translateCategory(course.category)}`.toLowerCase().includes(needle));
    }
    if (activeLevels.length > 0) {
      list = list.filter((course) => activeLevels.includes(course.level));
    }
    if (priceType === 'free') {
      list = list.filter((course) => getEffectivePrice(course) === 0);
    } else if (priceType === 'paid') {
      list = list.filter((course) => getEffectivePrice(course) > 0);
    }
    if (courseLang !== 'all') {
      list = list.filter((course) => (course.language ?? 'ru') === courseLang);
    }
    if (durationFilter !== 'any') {
      list = list.filter((course) => {
        const mins = course.durationMinutes ?? 0;
        if (durationFilter === 'short') return mins > 0 && mins <= 60;
        if (durationFilter === 'medium') return mins > 60 && mins <= 180;
        return mins > 180;
      });
    }
    if (minPrice) {
      list = list.filter((course) => getEffectivePrice(course) >= Number(minPrice));
    }
    if (maxPrice) {
      list = list.filter((course) => getEffectivePrice(course) <= Number(maxPrice));
    }
    if (Number(minRating) > 0) {
      list = list.filter((course) => (getAverageRating(course) ?? 0) >= Number(minRating));
    }

    const sorted = [...list];
    switch (sort) {
      case 'popular': sorted.sort((a, b) => (b.studentCount ?? 0) - (a.studentCount ?? 0) || b.id - a.id); break;
      case 'price-asc': sorted.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b)); break;
      case 'price-desc': sorted.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a)); break;
      case 'rating': sorted.sort((a, b) => (getAverageRating(b) ?? 0) - (getAverageRating(a) ?? 0)); break;
      case 'lessons': sorted.sort((a, b) => getLessonCount(b) - getLessonCount(a)); break;
      default: sorted.sort((a, b) => b.id - a.id);
    }
    return sorted;
  }, [courses, activeCategory, query, activeLevels, priceType, courseLang, durationFilter, minPrice, maxPrice, minRating, sort, translateCategory]);

  const totalPages = Math.max(1, Math.ceil(filteredCourses.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageCourses = filteredCourses.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const recentCourses = useMemo(() => (
    recentlyViewedIds
      .map((id) => courses.find((course) => course.id === id))
      .filter(Boolean)
  ), [recentlyViewedIds, courses]);

  const activeFilterChips = [
    ...activeLevels.map((level) => ['level', level, translateLevel(level)]),
    ...(priceType !== 'all' ? [['price', priceType, t(priceType === 'free' ? 'platform.priceFree' : 'platform.pricePaid')]] : []),
    ...(courseLang !== 'all' ? [['language', courseLang, languageNames[courseLang] ?? courseLang]] : []),
    ...(durationFilter !== 'any' ? [['duration', durationFilter, t(durationFilter === 'short' ? 'platform.durationShort' : durationFilter === 'medium' ? 'platform.durationMedium' : 'platform.durationLong')]] : []),
    ...(minPrice ? [['minPrice', minPrice, `≥ ${minPrice}`]] : []),
    ...(maxPrice ? [['maxPrice', maxPrice, `≤ ${maxPrice}`]] : []),
    ...(Number(minRating) > 0 ? [['rating', minRating, `${minRating}+`]] : []),
  ];

  if (!coursesLoaded) {
    return <CatalogSkeleton />;
  }

  if (coursesError && courses.length === 0) {
    return (
      <div className="panel empty-state">
        <h2>{t('common.loadErrorTitle')}</h2>
        <p>{coursesError}</p>
        <button type="button" className="button button--primary" onClick={() => refreshCourses().catch(() => {})}>{t('common.retry')}</button>
      </div>
    );
  }

  return (
    <>
      <SeoHead title={t('catalog.title')} description={t('catalog.description')} />
      <PageHeader
        eyebrow={query ? t('catalog.resultsFor', { query }) : t('catalog.coursesCount', { count: filteredCourses.length })}
        title={t('catalog.title')}
        description={t('catalog.description')}
      />
      <form
        className="catalog-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          updateFilter('q', new FormData(event.currentTarget).get('q').trim());
        }}
      >
        <input key={query} type="search" name="q" defaultValue={query} aria-label={t('nav.searchPlaceholder')} placeholder={t('nav.searchPlaceholder')} />
        <Button type="submit">{t('catalog.find')}</Button>
      </form>
      <div className="chips">
        {categories.map((category) => (
          <button
            key={category}
            className={activeCategory === category ? 'active' : ''}
            aria-pressed={activeCategory === category}
            onClick={() => selectCategory(category)}
          >
            {translateCategory(category)}
          </button>
        ))}
      </div>

      <div className="catalog-layout">
        <button
          type="button" className="button button--secondary catalog-filters-toggle"
          aria-expanded={filtersOpen} aria-controls="catalog-filters"
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          {t('catalog.filters')}{activeFilterChips.length ? ` (${activeFilterChips.length})` : ''}
        </button>
        <aside className="catalog-sidebar" id="catalog-filters" data-open={filtersOpen}>
          <div className="filter-group">
            <h3>{t('catalog.levelHeading')}</h3>
            {levels.map((level) => (
              <label key={level}>
                <input type="checkbox" checked={activeLevels.includes(level)} onChange={() => toggleLevel(level)} />
                {translateLevel(level)}
              </label>
            ))}
          </div>
          <div className="filter-group">
            <h3>{t('catalog.priceHeading')}</h3>
            <select value={priceType} onChange={(e) => updateFilter('price', e.target.value === 'all' ? '' : e.target.value)} aria-label={t('catalog.priceHeading')}>
              <option value="all">{t('platform.priceAll')}</option>
              <option value="free">{t('platform.priceFree')}</option>
              <option value="paid">{t('platform.pricePaid')}</option>
            </select>
            <div className="filter-range">
              <input type="number" min="0" aria-label={t('catalog.priceFrom')} placeholder={t('catalog.priceFrom')} value={minPrice} onChange={(event) => updateFilter('minPrice', event.target.value, true)} />
              <input type="number" min="0" aria-label={t('catalog.priceTo')} placeholder={t('catalog.priceTo')} value={maxPrice} onChange={(event) => updateFilter('maxPrice', event.target.value, true)} />
            </div>
          </div>
          <div className="filter-group">
            <h3>{t('platform.languageHeading')}</h3>
            <select value={courseLang} onChange={(e) => updateFilter('language', e.target.value === 'all' ? '' : e.target.value)} aria-label={t('platform.languageHeading')}>
              <option value="all">{t('platform.languageAny')}</option>
              {languages.map((code) => <option key={code} value={code}>{languageNames[code]}</option>)}
            </select>
          </div>
          <div className="filter-group">
            <h3>{t('platform.durationHeading')}</h3>
            <select value={durationFilter} onChange={(e) => updateFilter('duration', e.target.value === 'any' ? '' : e.target.value)} aria-label={t('platform.durationHeading')}>
              <option value="any">{t('platform.durationAny')}</option>
              <option value="short">{t('platform.durationShort')}</option>
              <option value="medium">{t('platform.durationMedium')}</option>
              <option value="long">{t('platform.durationLong')}</option>
            </select>
          </div>
          <div className="filter-group">
            <h3>{t('catalog.ratingHeading')}</h3>
            <select aria-label={t('catalog.ratingHeading')} value={minRating} onChange={(event) => updateFilter('rating', event.target.value === '0' ? '' : event.target.value)}>
              <option value="0">{t('catalog.ratingAny')}</option>
              <option value="3">3+</option>
              <option value="4">4+</option>
              <option value="4.5">4.5+</option>
            </select>
          </div>
        </aside>

        <div>
          <div className="catalog-toolbar">
            {activeFilterChips.length > 0 ? (
              <div className="chips" style={{ padding: 0 }}>
                {activeFilterChips.map(([kind, key, label]) => (
                  <button
                    key={`${kind}-${key}`}
                    className="active"
                    onClick={() => {
                      if (kind === 'level') toggleLevel(key);
                      else updateFilter(kind, '');
                    }}
                  >
                    {label} ✕
                  </button>
                ))}
                <button onClick={() => navigate('/catalog')}>{t('catalog.resetFilters')}</button>
              </div>
            ) : <span />}
            <label className="filter-field">{t('catalog.sortLabel')}
              <select value={sort} onChange={(event) => updateFilter('sort', event.target.value === 'newest' ? '' : event.target.value)}>
                {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>

          {filteredCourses.length === 0 ? (
            <div className="panel empty-state">
              <h2>{courses.length === 0 ? t('home.noCourses') : t('catalog.nothingFound')}</h2>
              <p>{courses.length === 0 ? t('home.beFirstInstructor') : t('catalog.tryDifferentFilters')}</p>
              {courses.length > 0 && (query || activeCategory !== 'Все') && activeFilterChips.length === 0 && (
                <Button variant="secondary" onClick={() => navigate('/catalog')}>{t('catalog.resetFilters')}</Button>
              )}
              {courses.length === 0 && <Link className="button button--primary" to="/instructor/create">{t('common.createCourse')}</Link>}
            </div>
          ) : (
            <>
              <div className="panel table-wrap catalog-results">
                <table>
                  <thead>
                    <tr>
                      <th>{t('cart.courseColumn')}</th>
                      <th>{t('cart.teacherColumn')}</th>
                      <th>{t('catalog.volumeColumn')}</th>
                      <th>{t('admin.ratingColumn')}</th>
                      <th>{t('cart.priceColumn')}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageCourses.map((course) => <CatalogRow key={course.id} course={course} />)}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="pagination">
                  <Button variant="secondary" disabled={safePage <= 1} onClick={() => updateFilter('page', String(safePage - 1))}>{t('platform.prevPage')}</Button>
                  <span>{t('platform.pageOf', { page: safePage, total: totalPages })}</span>
                  <Button variant="secondary" disabled={safePage >= totalPages} onClick={() => updateFilter('page', String(safePage + 1))}>{t('platform.nextPage')}</Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {recentCourses.length > 0 && (
        <section className="section">
          <div className="section__header"><h2>{t('platform.recentlyViewed')}</h2></div>
          <CourseGrid courses={recentCourses} limit={4} />
        </section>
      )}
    </>
  );
}
