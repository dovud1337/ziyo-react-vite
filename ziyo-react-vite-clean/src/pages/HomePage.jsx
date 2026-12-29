import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import CourseGrid from '../components/CourseGrid.jsx';
import SeoHead from '../components/SeoHead.jsx';
import Footer from '../components/Footer.jsx';
import { CourseGridSkeleton } from '../components/Skeleton.jsx';
import CategoryIcon from '../components/icons/CategoryIcon.jsx';
import { useCategories } from '../hooks/useCategories.js';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { getAverageRating, getEffectivePrice, getLessonCount } from '../utils/courseHelpers.js';

export default function HomePage() {
  const { courses, enrollments, coursesLoaded, coursesError, refreshCourses } = useApp((state) => ({
    courses: state.courses,
    enrollments: state.enrollments,
    coursesLoaded: state.coursesLoaded,
    coursesError: state.coursesError,
    refreshCourses: state.refreshCourses,
  }));
  const { t, translateCategory } = useLanguage();
  const { categories } = useCategories();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const glowRef = useRef(null);
  const reduceMotionRef = useRef(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const handleHeroMouseMove = (event) => {
    if (reduceMotionRef.current || !glowRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const mx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    const my = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    glowRef.current.style.setProperty('--mx', mx.toFixed(3));
    glowRef.current.style.setProperty('--my', my.toFixed(3));
  };

  const handleHeroMouseLeave = () => {
    if (!glowRef.current) return;
    glowRef.current.style.setProperty('--mx', 0);
    glowRef.current.style.setProperty('--my', 0);
  };

  const enrolledIds = Object.keys(enrollments).map(Number);
  const activeCourses = courses.filter((course) => enrolledIds.includes(course.id));
  const teacherCount = new Set(courses.map((course) => course.teacherId)).size;
  const lessonCount = courses.reduce((sum, course) => sum + getLessonCount(course), 0);

  const popularCourses = useMemo(() => (
    [...courses].sort((a, b) => (b.studentCount ?? 0) - (a.studentCount ?? 0) || (getAverageRating(b) ?? 0) - (getAverageRating(a) ?? 0) || b.id - a.id)
  ), [courses]);

  const newestCourses = useMemo(() => (
    [...courses].sort((a, b) => b.id - a.id)
  ), [courses]);

  const recommendedCourses = useMemo(() => (
    [...courses]
      .filter((course) => !enrolledIds.includes(course.id))
      .sort((a, b) => (getAverageRating(b) ?? 0) - (getAverageRating(a) ?? 0) || Number(getEffectivePrice(b) === 0) - Number(getEffectivePrice(a) === 0) || b.id - a.id)
  ), [courses, enrolledIds]);

  const featuredInstructors = useMemo(() => {
    const byTeacher = new Map();
    for (const course of courses) {
      if (!byTeacher.has(course.teacherId)) byTeacher.set(course.teacherId, course);
    }
    return [...byTeacher.values()].slice(0, 4);
  }, [courses]);

  const benefits = [
    t('publicPages.feature1'),
    t('publicPages.feature2'),
    t('publicPages.feature3'),
    t('publicPages.feature4'),
    t('publicPages.feature5'),
    t('publicPages.feature6'),
  ];

  const faqs = [
    [t('platform.faq1Q'), t('platform.faq1A')],
    [t('platform.faq2Q'), t('platform.faq2A')],
    [t('platform.faq3Q'), t('platform.faq3A')],
    [t('platform.faq4Q'), t('platform.faq4A')],
  ];

  if (!coursesLoaded) {
    return <CourseGridSkeleton count={4} />;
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
      <SeoHead />
      <section className="compact-hero" onMouseMove={handleHeroMouseMove} onMouseLeave={handleHeroMouseLeave}>
        <div className="hero-glow" ref={glowRef} aria-hidden="true">
          <span className="hero-glow__blob hero-glow__blob--violet" />
          <span className="hero-glow__blob hero-glow__blob--ember" />
          <span className="hero-glow__blob hero-glow__blob--soft" />
        </div>
        <div className="hero-copy">
          <span className="eyebrow">{t('home.badge')}</span>
          <h1>{t('home.title')}</h1>
          <p>{t('home.subtitle')}</p>
          <form
            className="hero-search-form"
            onSubmit={(event) => {
              event.preventDefault();
              navigate(query.trim() ? `/catalog?q=${encodeURIComponent(query.trim())}` : '/catalog');
            }}
          >
            <input
              aria-label={t('nav.searchPlaceholder')}
              placeholder={t('nav.searchPlaceholder')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button type="submit" className="button button--primary">{t('home.viewCourses')}</button>
          </form>
          <div className="hero-actions">
            <Link className="button button--secondary" to="/teach">{t('home.becomeInstructor')}</Link>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="learning-tile learning-tile--code"><span>01 / {translateCategory('Программирование')}</span><CategoryIcon category="Программирование" size={40} /></div>
          <div className="learning-tile learning-tile--design"><span>02 / {translateCategory('Дизайн')}</span><CategoryIcon category="Дизайн" size={40} /></div>
          <div className="learning-tile learning-tile--language"><span>03 / {translateCategory('Языки')}</span><strong>Салом<span> / Hello</span></strong></div>
          <span className="art-signature">NOOR — {t('home.badge')}</span>
        </div>
      </section>
      <div className="hero-metrics">
        <div><strong>{courses.length}</strong><span>{t('home.metricCourses')}</span></div>
        <div><strong>{teacherCount}</strong><span>{t('home.metricInstructors')}</span></div>
        <div><strong>{lessonCount}</strong><span>{t('home.metricLessons')}</span></div>
        <div><strong>{activeCourses.length}</strong><span>{t('home.metricYourCourses')}</span></div>
      </div>

      <div className="chips">
        {categories.map((category, index) => (
          <Link className={index === 0 ? 'active' : ''} key={category} to={category === 'Все' ? '/catalog' : `/category/${encodeURIComponent(category)}`}>
            {translateCategory(category)}
          </Link>
        ))}
      </div>

      <section className="section">
        <div className="section__header">
          <div><span className="eyebrow">NOOR / {t('nav.catalog')}</span><h2>{t('platform.popularCourses')}</h2></div>
          <Link to="/catalog">{t('home.openCatalog')}</Link>
        </div>
        {popularCourses.length > 0 ? (
          <CourseGrid courses={popularCourses} limit={4} />
        ) : (
          <div className="panel empty-state">
            <h2>{t('home.noCourses')}</h2>
            <p>{t('home.beFirstInstructor')}</p>
            <Link className="button button--primary" to="/instructor/create">{t('common.createCourse')}</Link>
          </div>
        )}
      </section>

      {newestCourses.length > 1 && (
        <section className="section">
          <div className="section__header">
            <h2>{t('platform.newCourses')}</h2>
            <Link to="/catalog">{t('home.openCatalog')}</Link>
          </div>
          <CourseGrid courses={newestCourses} limit={4} />
        </section>
      )}

      {recommendedCourses.length > 0 && (
        <section className="section">
          <div className="section__header">
            <h2>{t('platform.recommendedCourses')}</h2>
            <Link to="/catalog">{t('home.openCatalog')}</Link>
          </div>
          <CourseGrid courses={recommendedCourses} limit={4} />
        </section>
      )}

      {activeCourses.length > 0 && (
        <section className="section">
          <div className="section__header"><h2>{t('home.continueLearning')}</h2></div>
          <CourseGrid courses={activeCourses} showProgress enrollments={enrollments} limit={4} />
        </section>
      )}

      {featuredInstructors.length > 0 && (
        <section className="section">
          <div className="section__header">
            <h2>{t('platform.featuredInstructors')}</h2>
            <Link to="/instructors">{t('publicPages.allInstructors')}</Link>
          </div>
          <div className="people-grid">
            {featuredInstructors.map((course) => (
              <Link key={course.teacherId} to={`/instructors/${course.teacherId}`} className="person-card panel">
                <div className={`person-card__avatar preview--${course.tone}`}>{course.teacher?.[0]?.toUpperCase() ?? '?'}</div>
                <h3>{course.teacher}</h3>
                <p>{translateCategory(course.category)}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section__header"><h2>{t('platform.whyNoorTitle')}</h2></div>
        <div className="feature-grid">
          {benefits.map((item) => (
            <div className="panel" key={item}>
              <h3 style={{ marginTop: 0 }}>{item}</h3>
              <p style={{ marginBottom: 0, color: 'var(--muted)' }}>{t('publicPages.featureCardDescription')}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section__header">
          <h2>{t('platform.faqTitle')}</h2>
          <Link to="/help">{t('platform.helpTitle')}</Link>
        </div>
        <div className="faq-list">
          {faqs.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="instructor-cta">
        <div>
          <h2>{t('home.instructorCtaTitle')}</h2>
          <p>{t('home.instructorCtaText')}</p>
        </div>
        <Link className="button button--primary" to="/teach">{t('home.instructorCtaButton')}</Link>
      </section>

      <Footer />
    </>
  );
}
