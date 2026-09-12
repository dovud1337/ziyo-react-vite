import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import SeoHead from '../components/SeoHead.jsx';
import StarRating from '../components/StarRating.jsx';
import { categories, levels } from '../data/courses.js';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { getAverageRating, getEffectivePrice, getLessonCount, getReviewCount, hasDiscount } from '../utils/courseHelpers.js';

function CatalogRow({ course }) {
  const navigate = useNavigate();
  const { user, cartIds, addToCart, enrollments } = useApp((state) => ({
    user: state.user, cartIds: state.cartIds, addToCart: state.addToCart, enrollments: state.enrollments,
  }));
  const { t, translateCategory, translateLevel } = useLanguage();
  const [pending, setPending] = useState(false);
  const isEnrolled = Boolean(enrollments[course.id]);
  const isInCart = cartIds.includes(course.id);
  const rating = getAverageRating(course);

  const handleCartClick = (event) => {
    event.preventDefault();
    if (isEnrolled || isInCart) return;
    if (!user) { navigate('/login', { state: { from: `/courses/${course.id}` } }); return; }
    setPending(true);
    addToCart(course.id).catch(() => {}).finally(() => setPending(false));
  };

  return (
    <tr>
      <td style={{ whiteSpace: 'normal', minWidth: 260 }}>
        <Link to={`/courses/${course.id}`} style={{ fontWeight: 700 }}>{course.title}</Link>
        <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 2 }}>
          {translateCategory(course.category)} · {translateLevel(course.level)}
        </div>
      </td>
      <td>{course.teacher}</td>
      <td>{getLessonCount(course)} {t('common.lessonsWord')}</td>
      <td>{rating != null ? <span><StarRating value={rating} /> {rating} ({getReviewCount(course)})</span> : t('common.noReviews')}</td>
      <td>
        {hasDiscount(course) && <span className="price-original">{course.price} TJS</span>}
        <strong>{getEffectivePrice(course)} TJS</strong>
      </td>
      <td>
        {isEnrolled ? (
          <span className="tag tag--accent">{t('course.alreadyEnrolled')}</span>
        ) : (
          <button
            type="button"
            className={`course-card__cart-btn${isInCart ? ' course-card__cart-btn--in' : ''}`}
            onClick={handleCartClick}
            disabled={pending || isInCart}
          >
            {isInCart ? t('course.inCartGoTo') : t('common.addToCart')}
          </button>
        )}
      </td>
    </tr>
  );
}

export default function CatalogPage() {
  const { courses, coursesLoaded, coursesError, refreshCourses } = useApp((state) => ({
    courses: state.courses,
    coursesLoaded: state.coursesLoaded,
    coursesError: state.coursesError,
    refreshCourses: state.refreshCourses,
  }));
  const { t, translateCategory, translateLevel } = useLanguage();
  const { category: categoryParam } = useParams();
  const [searchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const [activeCategory, setActiveCategory] = useState(categoryParam ?? 'Все');
  const [activeLevels, setActiveLevels] = useState([]);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minRating, setMinRating] = useState('0');
  const [sort, setSort] = useState('newest');

  const SORTS = [
    { value: 'newest', label: t('catalog.sortNewest') },
    { value: 'price-asc', label: t('catalog.sortPriceAsc') },
    { value: 'price-desc', label: t('catalog.sortPriceDesc') },
    { value: 'rating', label: t('catalog.sortRating') },
    { value: 'lessons', label: t('catalog.sortLessons') },
  ];

  useEffect(() => {
    setActiveCategory(categoryParam ?? 'Все');
  }, [categoryParam]);

  const toggleLevel = (level) => {
    setActiveLevels((prev) => (prev.includes(level) ? prev.filter((l) => l !== level) : [...prev, level]));
  };

  const resetFilters = () => {
    setActiveLevels([]);
    setMinPrice('');
    setMaxPrice('');
    setMinRating('0');
  };

  const filteredCourses = useMemo(() => {
    let list = activeCategory === 'Все' ? courses : courses.filter((course) => course.category === activeCategory);

    if (query) {
      const needle = query.toLowerCase();
      list = list.filter((course) => `${course.title} ${course.teacher} ${course.category}`.toLowerCase().includes(needle));
    }
    if (activeLevels.length > 0) {
      list = list.filter((course) => activeLevels.includes(course.level));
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
      case 'price-asc': sorted.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b)); break;
      case 'price-desc': sorted.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a)); break;
      case 'rating': sorted.sort((a, b) => (getAverageRating(b) ?? 0) - (getAverageRating(a) ?? 0)); break;
      case 'lessons': sorted.sort((a, b) => getLessonCount(b) - getLessonCount(a)); break;
      default: sorted.sort((a, b) => b.id - a.id);
    }
    return sorted;
  }, [courses, activeCategory, query, activeLevels, minPrice, maxPrice, minRating, sort]);

  const activeFilterChips = [
    ...activeLevels.map((level) => ['level', level, translateLevel(level)]),
    ...(minPrice ? [['minPrice', minPrice, `≥ ${minPrice}`]] : []),
    ...(maxPrice ? [['maxPrice', maxPrice, `≤ ${maxPrice}`]] : []),
    ...(Number(minRating) > 0 ? [['rating', minRating, `${minRating}+`]] : []),
  ];

  if (!coursesLoaded) {
    return <div className="panel empty-state"><h2>{t('common.loading')}</h2></div>;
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
      <div className="chips">
        {categories.map((category) => (
          <button
            key={category}
            className={activeCategory === category ? 'active' : ''}
            onClick={() => setActiveCategory(category)}
          >
            {translateCategory(category)}
          </button>
        ))}
      </div>

      <div className="catalog-layout">
        <aside className="catalog-sidebar">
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
            <div className="filter-range">
              <input type="number" min="0" placeholder={t('catalog.priceFrom')} value={minPrice} onChange={(event) => setMinPrice(event.target.value)} />
              <input type="number" min="0" placeholder={t('catalog.priceTo')} value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
            </div>
          </div>
          <div className="filter-group">
            <h3>{t('catalog.ratingHeading')}</h3>
            <select value={minRating} onChange={(event) => setMinRating(event.target.value)}>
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
                      else if (kind === 'minPrice') setMinPrice('');
                      else if (kind === 'maxPrice') setMaxPrice('');
                      else if (kind === 'rating') setMinRating('0');
                    }}
                  >
                    {label} ✕
                  </button>
                ))}
                <button onClick={resetFilters}>{t('catalog.resetFilters')}</button>
              </div>
            ) : <span />}
            <label className="filter-field">{t('catalog.sortLabel')}
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </div>

          {filteredCourses.length === 0 ? (
            <div className="panel empty-state">
              <h2>{courses.length === 0 ? t('home.noCourses') : t('catalog.nothingFound')}</h2>
              <p>{courses.length === 0 ? t('home.beFirstInstructor') : t('catalog.tryDifferentFilters')}</p>
              {courses.length === 0 && <Link className="button button--primary" to="/instructor/create">{t('common.createCourse')}</Link>}
            </div>
          ) : (
            <div className="panel table-wrap">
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
                  {filteredCourses.map((course) => <CatalogRow key={course.id} course={course} />)}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
