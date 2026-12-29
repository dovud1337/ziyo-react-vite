import { useEffect, useState } from 'react';
import useCourseDetail from '../hooks/useCourseDetail.js';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import Button from '../components/Button.jsx';
import CourseGrid from '../components/CourseGrid.jsx';
import StarRating from '../components/StarRating.jsx';
import SeoHead from '../components/SeoHead.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import { CourseDetailSkeleton } from '../components/Skeleton.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { languageNames } from '../i18n/translations.js';
import CategoryIcon, { getCategoryToneKey } from '../components/icons/CategoryIcon.jsx';
import {
  formatDuration,
  getAverageRating,
  getCourseThumbnail,
  getEffectivePrice,
  getLessonCount,
  getLessons,
  getReviewCount,
  hasDiscount,
  isCourseDetailLoaded,
  parseTextLines,
} from '../utils/courseHelpers.js';

function ReviewForm({ courseId }) {
  const { addReview, notify } = useApp((state) => ({ addReview: state.addReview, notify: state.notify }));
  const { t } = useLanguage();
  const [rating, setRating] = useState(5);
  const [error, setError] = useState('');
  const [text, setText] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    setError('');
    try { await addReview(courseId, { rating, text: text.trim() }); setText(''); notify(t('toast.reviewAdded'), 'success'); }
    catch (err) { setError(err.message); }
  };

  return (
    <form className="form" onSubmit={handleSubmit} style={{ marginTop: 12 }}>
      {error && <p role="alert">{error}</p>}
      <label>{t('course.yourRating')}<StarRating value={rating} interactive onChange={setRating} /></label>
      <label>{t('course.yourReview')}<textarea rows="3" value={text} onChange={(event) => setText(event.target.value)} placeholder={t('course.reviewPlaceholder')} /></label>
      <Button type="submit">{t('course.submitReview')}</Button>
    </form>
  );
}

function QnaThread({ course }) {
  const { user, addQuestion, addReply, notify } = useApp((state) => ({
    user: state.user, addQuestion: state.addQuestion, addReply: state.addReply, notify: state.notify,
  }));
  const { t, dateLocale } = useLanguage();
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [replyDrafts, setReplyDrafts] = useState({});

  const handleAsk = async (event) => {
    event.preventDefault();
    if (!question.trim()) return;
    setError('');
    try { await addQuestion(course.id, question.trim()); setQuestion(''); notify(t('toast.questionAdded'), 'success'); }
    catch (err) { setError(err.message); }
  };

  const handleReply = (questionId) => async (event) => {
    event.preventDefault();
    const text = (replyDrafts[questionId] ?? '').trim();
    if (!text) return;
    setError('');
    try {
      await addReply(course.id, questionId, text);
      setReplyDrafts((prev) => ({ ...prev, [questionId]: '' }));
      notify(t('toast.replyAdded'), 'success');
    } catch (err) { setError(err.message); }
  };

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {course.qna.length === 0 && <p>{t('course.noQuestionsYet')}</p>}
      {course.qna.map((item) => (
        <div className="qna-item" key={item.id}>
          <div className="review-item__meta"><strong>{item.author}</strong><span>{new Date(item.date).toLocaleDateString(dateLocale)}</span></div>
          <p>{item.question}</p>
          {item.replies.map((reply) => (
            <div className="qna-reply" key={reply.id}>
              <strong>{reply.author}: </strong>{reply.text}
            </div>
          ))}
          {user && (
            <form onSubmit={handleReply(item.id)} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input
                placeholder={t('course.replyPlaceholder')}
                value={replyDrafts[item.id] ?? ''}
                onChange={(event) => setReplyDrafts((prev) => ({ ...prev, [item.id]: event.target.value }))}
              />
              <Button type="submit" variant="secondary">{t('course.reply')}</Button>
            </form>
          )}
        </div>
      ))}
      {user ? (
        <form onSubmit={handleAsk} className="form" style={{ marginTop: 14 }}>
          <label>{t('course.askQuestion')}<textarea rows="2" value={question} onChange={(event) => setQuestion(event.target.value)} /></label>
          <Button type="submit">{t('course.ask')}</Button>
        </form>
      ) : (
        <p>{t('course.loginToAsk')}</p>
      )}
    </>
  );
}

export default function CoursePage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const { courses, cartIds, enrollments, addToCart, enrollFree, recordCourseView, submitReport, notify, user, coursesLoaded } = useApp((state) => ({
    courses: state.courses,
    cartIds: state.cartIds,
    enrollments: state.enrollments,
    addToCart: state.addToCart,
    enrollFree: state.enrollFree,
    recordCourseView: state.recordCourseView,
    submitReport: state.submitReport,
    notify: state.notify,
    user: state.user,
    coursesLoaded: state.coursesLoaded,
  }));
  const { t, translateCategory, translateLevel, dateLocale } = useLanguage();
  const [coverLoaded, setCoverLoaded] = useState(false);

  const { course, loading, error, retry } = useCourseDetail(courseId);
  const [enrollError, setEnrollError] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);
  const cover = course ? getCourseThumbnail(course) : null;

  useEffect(() => {
    setCoverLoaded(false);
  }, [cover]);

  useEffect(() => {
    if (course?.id) recordCourseView(course.id);
  }, [course?.id, recordCourseView]);

  if (error) return <div className="panel empty-state" role="alert"><h2>{t('common.loadErrorTitle')}</h2><p>{error.message}</p><Button onClick={retry}>{t('common.retry')}</Button></div>;
  if (loading) return <CourseDetailSkeleton />;

  if (!course) return coursesLoaded ? <Navigate to="/catalog" replace /> : null;
  if (!isCourseDetailLoaded(course)) return <CourseDetailSkeleton />;

  const enrollment = enrollments[course.id];
  const isEnrolled = Boolean(enrollment);
  const isInCart = cartIds.includes(course.id);
  const rating = getAverageRating(course);
  const reviewCount = getReviewCount(course);
  const lessons = getLessons(course);
  const hasVideo = lessons.some((lesson) => lesson.type === 'video');
  const alreadyReviewed = user && course.reviews.some((review) => review.authorId === user.id);
  const price = getEffectivePrice(course);
  const durationText = formatDuration(course.durationMinutes, t);
  const requirementItems = parseTextLines(course.requirements);
  const outcomeItems = parseTextLines(course.outcomes);
  const resumeLessonId = enrollment?.lastLessonId && lessons.some((l) => l.id === enrollment.lastLessonId)
    ? enrollment.lastLessonId
    : lessons[0]?.id;

  const handleEnroll = async () => {
    if (!user) { navigate('/login', { state: { from: `/courses/${course.id}` } }); return; }
    setEnrolling(true);
    setEnrollError('');
    try {
      if (price === 0) {
        await enrollFree(course.id);
        notify(t('platform.enrolledSuccess'), 'success');
        if (lessons.length > 0) navigate(`/student/lesson/${course.id}/${lessons[0].id}`);
      } else {
        await addToCart(course.id);
        navigate('/cart');
      }
    } catch (err) {
      setEnrollError(err.message ?? t('auth.genericError'));
    } finally {
      setEnrolling(false);
    }
  };

  const handleShare = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: course.title, url });
        return;
      }
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        notify(t('platform.linkCopied'), 'info');
      } else {
        setShareUrl(url);
      }
    } catch (err) {
      if (err.name !== 'AbortError') setShareUrl(url);
    }
  };

  const handleReportSubmit = async () => {
    if (!reportReason.trim()) return;
    setReporting(true);
    try {
      await submitReport({ targetType: 'course', targetId: course.id, reason: reportReason });
      setReportOpen(false);
      setReportReason('');
      notify(t('platform.reportSent'), 'success');
    } catch (err) {
      notify(err.message ?? t('auth.genericError'), 'error');
    } finally {
      setReporting(false);
    }
  };

  return (
    <>
      <SeoHead title={course.title} description={course.description} />
      <section className="course-hero">
        <div>
          <div className="inline-actions" style={{ marginBottom: 8 }}>
            <span className="eyebrow">{translateCategory(course.category)}</span>
            <span className="eyebrow">{translateLevel(course.level)}</span>
            <span className="tag">{languageNames[course.language ?? 'ru'] ?? course.language}</span>
          </div>
          <h1>{course.title}</h1>
          <p>{course.description}</p>
          <div className="course-facts">
            {rating != null ? (
              <span><StarRating value={rating} /> {rating} ({reviewCount} {t('common.reviewsSuffix')})</span>
            ) : <span>{t('common.noReviews')}</span>}
            <span>{getLessonCount(course)} {t('common.lessonsWord')}</span>
            {course.studentCount > 0 && <span>{t('platform.studentsCount', { count: course.studentCount })}</span>}
            <Link to={`/instructors/${course.teacherId}`}>{t('course.teacherLabel', { name: course.teacher })}</Link>
          </div>
          <div className="quick-facts">
            <div><span>{t('course.factLevel')}</span><strong>{translateLevel(course.level)}</strong></div>
            <div><span>{t('course.factFormat')}</span><strong>{hasVideo ? t('course.formatVideo') : t('course.formatText')}</strong></div>
            <div><span>{durationText ? t('platform.durationLabel') : t('course.factAccess')}</span><strong>{durationText ?? t('course.accessForever')}</strong></div>
            <div><span>{t('course.factCertificate')}</span><strong>{t('course.certificateOnCompletion')}</strong></div>
          </div>
        </div>
        <aside className="purchase-card">
          <div className={`purchase-card__preview ${!cover ? `category-tile--${getCategoryToneKey(course.category)}` : ''}`} style={{ position: 'relative' }}>
            {!cover && <CategoryIcon category={course.category} size={40} />}
            {cover && (
              <img
                key={cover}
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
          </div>
          <strong>
            {hasDiscount(course) && <span className="price-original">{course.price} TJS</span>}
            {price === 0 ? t('common.free') : `${price} TJS`}
          </strong>
          <ul className="feature-checklist">
            <li>{t('course.featureLessons', { count: getLessonCount(course) })}</li>
            <li>{t('course.featureCertificate')}</li>
            <li>{t('course.featureQna')}</li>
          </ul>
          {isEnrolled ? (
            resumeLessonId ? (
              <Button variant="secondary" onClick={() => navigate(`/student/lesson/${course.id}/${resumeLessonId}`)}>{t('platform.resumeLesson')}</Button>
            ) : (
              <span className="tag">{t('course.alreadyEnrolled')}</span>
            )
          ) : course.status !== 'published' ? (
            <span className="tag">{t(course.status === 'draft' ? 'platform.statusDraft' : 'platform.statusArchived')}</span>
          ) : isInCart ? (
            <Button variant="secondary" onClick={() => navigate('/cart')}>{t('course.inCartGoTo')}</Button>
          ) : (
            <Button disabled={enrolling} onClick={handleEnroll}>
              {price === 0 ? t('platform.enrollFree') : t('course.enroll')}
            </Button>
          )}
          <div className="inline-actions">
            <Button variant="secondary" onClick={handleShare}>{t('platform.shareCourse')}</Button>
            {user && (
              <Button variant="secondary" onClick={() => setReportOpen(true)}>{t('platform.reportCourse')}</Button>
            )}
          </div>
          {shareUrl === window.location.href && <input aria-label={t('platform.shareCourse')} value={shareUrl} readOnly onFocus={(event) => event.target.select()} />}
          {enrollError && <p role="alert">{enrollError}</p>}
        </aside>
      </section>

      {(outcomeItems.length > 0 || requirementItems.length > 0) && (
        <section className="section course-outcomes">
          {outcomeItems.length > 0 && (
            <div className="panel">
              <h2 style={{ marginTop: 0 }}>{t('platform.outcomesTitle')}</h2>
              <ul className="feature-checklist">
                {outcomeItems.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          )}
          {requirementItems.length > 0 && (
            <div className="panel">
              <h2 style={{ marginTop: 0 }}>{t('platform.requirementsTitle')}</h2>
              <ul className="feature-checklist">
                {requirementItems.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          )}
        </section>
      )}

      <section className="section panel">
        <h2>{t('course.curriculum')}</h2>
        <div className="curriculum-outline">
          {course.sections.map((section) => (
            <details key={section.id}>
              <summary>{section.title} ({section.lessons.length})</summary>
              <ul>
                {section.lessons.map((lesson) => (
                  <li key={lesson.id}>{lesson.type === 'video' ? '▶' : '📄'} {lesson.isPreview || isEnrolled || user?.id === course.teacherId ? <Link to={`/student/lesson/${course.id}/${lesson.id}`}>{lesson.title}</Link> : lesson.title}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>

      <section className="section panel">
        <h2>{t('course.reviews')} {reviewCount > 0 && `(${reviewCount})`}</h2>
        {course.reviews.length === 0 && <p>{t('course.noReviewsYet')}</p>}
        {course.reviews.map((review) => (
          <div className="review-item" key={review.id}>
            <div className="review-item__meta">
              <strong>{review.author}</strong>
              <StarRating value={review.rating} />
              <span>{new Date(review.date).toLocaleDateString(dateLocale)}</span>
            </div>
            <p>{review.text}</p>
          </div>
        ))}
        {isEnrolled && !alreadyReviewed && <ReviewForm courseId={course.id} />}
      </section>

      <section className="section panel">
        <h2>{t('course.qna')}</h2>
        <QnaThread course={course} />
      </section>

      <section className="section">
        <div className="section__header"><h2>{t('course.similarCourses')}</h2></div>
        <CourseGrid courses={courses.filter((item) => item.id !== course.id && item.category === course.category)} limit={4} />
      </section>

      <ConfirmModal
        open={reportOpen}
        title={t('platform.reportTitle')}
        confirmLabel={t('platform.reportCourse')}
        busy={reporting}
        onCancel={() => setReportOpen(false)}
        onConfirm={handleReportSubmit}
      >
        <textarea
          rows="3"
          value={reportReason}
          onChange={(e) => setReportReason(e.target.value)}
          placeholder={t('platform.reportPlaceholder')}
        />
      </ConfirmModal>
    </>
  );
}
