import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import StarRating from './StarRating.jsx';
import CategoryIcon, { getCategoryToneKey } from './icons/CategoryIcon.jsx';
import { getAverageRating, getCourseThumbnail, getEffectivePrice, getLessonCount, getReviewCount, hasDiscount } from '../utils/courseHelpers.js';

export default function CourseCard({ course, showProgress = false, progress = 0 }) {
  const navigate = useNavigate();
  const { user, wishlistIds, toggleWishlist, cartIds, addToCart, enrollments, notify } = useApp((state) => ({
    user: state.user,
    wishlistIds: state.wishlistIds,
    toggleWishlist: state.toggleWishlist,
    cartIds: state.cartIds,
    addToCart: state.addToCart,
    enrollments: state.enrollments,
    notify: state.notify,
  }));
  const { t, translateCategory, translateLevel } = useLanguage();
  const [error, setError] = useState('');
  const saved = wishlistIds.includes(course.id);
  const rating = getAverageRating(course);
  const reviewCount = getReviewCount(course);
  const cover = getCourseThumbnail(course);
  const [coverLoaded, setCoverLoaded] = useState(false);
  const [addingToCart, setAddingToCart] = useState(false);
  const isEnrolled = Boolean(enrollments[course.id]);
  const isInCart = cartIds.includes(course.id);

  const handleWishlistClick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!user) { navigate('/login', { state: { from: `/courses/${course.id}` } }); return; }
    setError('');
    toggleWishlist(course.id)
      .then(() => notify(t(saved ? 'toast.removedFromWishlist' : 'toast.addedToWishlist'), 'info'))
      .catch((err) => setError(err.message));
  };

  const handleCartClick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isEnrolled) return;
    if (isInCart) { navigate('/cart'); return; }
    if (!user) { navigate('/login', { state: { from: `/courses/${course.id}` } }); return; }
    setError('');
    setAddingToCart(true);
    addToCart(course.id)
      .then(() => notify(t('toast.addedToCart'), 'success'))
      .catch((err) => setError(err.message))
      .finally(() => setAddingToCart(false));
  };

  return (
    <article className="course-card">
      <div className={`course-card__preview ${!cover ? `category-tile--${getCategoryToneKey(course.category)}` : ''}`}>
        {!cover && <CategoryIcon category={course.category} />}
        {cover && (
          <img
            src={cover}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setCoverLoaded(true)}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity: coverLoaded ? 1 : 0,
              transition: 'opacity .3s ease',
            }}
          />
        )}
        <span className="course-card__badge">{getLessonCount(course)} {t('common.lessonsWord')}</span>
        <button
          type="button"
          className={`course-card__wishlist${saved ? ' active' : ''}`}
          onClick={handleWishlistClick}
          aria-label={saved ? t('courseCard.removeFromWishlist') : t('courseCard.addToWishlist')}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill={saved ? 'oklch(62% 0.19 20)' : 'none'} stroke={saved ? 'oklch(62% 0.19 20)' : 'var(--ink-faint)'} strokeWidth="1.7">
            <path d="M12 20s-7-4.3-9.5-8.4C.6 8.1 2 4.6 5.5 4.6c2 0 3.3 1.1 4 2.2.7-1.1 2-2.2 4-2.2 3.5 0 4.9 3.5 3 7C19 15.7 12 20 12 20z" />
          </svg>
        </button>
      </div>
      <div className="course-card__content">
        <div className="tag-row">
          <span className="tag">{translateCategory(course.category)}</span>
          <span className="tag">{translateLevel(course.level)}</span>
        </div>
        <h3><Link className="course-card__link" to={`/courses/${course.id}`}>{course.title}</Link></h3>
        {error && <p role="alert">{error}</p>}
        <div className="course-card__teacher">
          <span className="course-card__teacher-avatar">{course.teacher?.[0]?.toUpperCase() ?? '?'}</span>
          <span>{course.teacher}</span>
        </div>
        <div className="course-card__meta">
          {rating != null ? (
            <span><StarRating value={rating} /> {rating} ({reviewCount})</span>
          ) : (
            <span>{t('common.noReviews')}</span>
          )}
        </div>
        {showProgress ? (
          <div className="progress">
            <div className="progress__bar" style={{ width: `${progress}%` }} />
          </div>
        ) : (
          <div className="course-card__footer">
            <strong>
              {hasDiscount(course) && <span className="price-original">{course.price} TJS</span>}
              <span className="course-card__price">{getEffectivePrice(course)} TJS</span>
            </strong>
            {isEnrolled ? (
              <span className="tag tag--accent">{t('course.alreadyEnrolled')}</span>
            ) : (
              <button
                type="button"
                className={`course-card__cart-btn${isInCart ? ' course-card__cart-btn--in' : ''}`}
                onClick={handleCartClick}
                disabled={addingToCart}
              >
                {isInCart ? t('course.inCartGoTo') : t('common.addToCart')}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
