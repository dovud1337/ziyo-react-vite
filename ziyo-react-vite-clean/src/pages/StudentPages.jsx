import { supabase } from '../lib/supabaseClient.js';
import { useRemoteRead } from '../hooks/useRemoteRead.js';
import { useCallback, useEffect, useState } from 'react';
import useCourseDetail from '../hooks/useCourseDetail.js';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import CourseGrid from '../components/CourseGrid.jsx';
import PageHeader from '../components/PageHeader.jsx';
import StatCard from '../components/StatCard.jsx';
import Button from '../components/Button.jsx';
import CancelOrderButton from '../components/CancelOrderButton.jsx';
import LanguageSwitcher from '../components/LanguageSwitcher.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import { PageSkeleton } from '../components/Skeleton.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { getCourseProgress, getLessons, isCourseDetailLoaded } from '../utils/courseHelpers.js';

function EmptyState({ title, description }) {
  const { t } = useLanguage();
  return (
    <div className="panel empty-state">
      <h2>{title}</h2>
      <p>{description}</p>
      <Link className="button button--primary" to="/catalog">{t('common.goToCatalog')}</Link>
    </div>
  );
}

export function StudentDashboardPage() {
  const { user, courses, archivedCourses, enrollments } = useApp((state) => ({
    user: state.user, courses: state.courses, archivedCourses: state.archivedCourses, enrollments: state.enrollments,
  }));
  const { t } = useLanguage();
  const enrolledIds = Object.keys(enrollments).map(Number);
  const activeCourses = [...courses, ...archivedCourses].filter((course) => enrolledIds.includes(course.id));
  const avgProgress = activeCourses.length > 0
    ? Math.round(activeCourses.reduce((sum, course) => sum + getCourseProgress(course, enrollments[course.id]), 0) / activeCourses.length)
    : 0;
  const certificateCount = activeCourses.filter((course) => getCourseProgress(course, enrollments[course.id]) === 100).length;
  const resumeCourse = activeCourses.find((course) => enrollments[course.id]?.lastLessonId);

  return (
    <>
      <PageHeader
        eyebrow={t('student.cabinetEyebrow')}
        title={t('student.greeting', { name: user?.name ?? t('student.guest') })}
        description={t('student.dashboardDescription')}
        action={resumeCourse ? (
          <Link className="button button--primary" to={`/student/lesson/${resumeCourse.id}/${enrollments[resumeCourse.id].lastLessonId}`}>
            {t('platform.resumeLesson')}
          </Link>
        ) : undefined}
      />
      <div className="stats-grid">
        <StatCard value={String(activeCourses.length)} label={t('student.statActiveCourses')} />
        <StatCard value={`${avgProgress}%`} label={t('student.statAvgProgress')} />
        <StatCard value={String(courses.length)} label={t('student.statCoursesOnPlatform')} />
        <StatCard value={String(certificateCount)} label={t('student.statCertificates')} />
      </div>
      <section className="section">
        <div className="section__header"><h2>{t('home.continueLearning')}</h2></div>
        {activeCourses.length > 0 ? (
          <CourseGrid courses={activeCourses} showProgress enrollments={enrollments} limit={4} />
        ) : (
          <EmptyState title={t('student.noActiveCoursesTitle')} description={t('student.noActiveCoursesDescription')} />
        )}
      </section>
    </>
  );
}

export function MyCoursesPage() {
  const { courses, archivedCourses, enrollments } = useApp((state) => ({ courses: state.courses, archivedCourses: state.archivedCourses, enrollments: state.enrollments }));
  const { t } = useLanguage();
  const [filter, setFilter] = useState('all');
  const enrolledIds = Object.keys(enrollments).map(Number);
  const myCourses = [...courses, ...archivedCourses].filter((course) => enrolledIds.includes(course.id));
  const visibleCourses = myCourses.filter((course) => {
    if (filter === 'all') return true;
    const progress = getCourseProgress(course, enrollments[course.id]);
    return filter === 'done' ? progress === 100 : progress < 100;
  });
  const FILTERS = [
    ['all', t('student.filterAll')],
    ['progress', t('student.filterInProgress')],
    ['done', t('student.filterCompleted')],
  ];

  return (
    <>
      <PageHeader eyebrow={t('sidebar.learning')} title={t('student.myCoursesTitle')} description={t('student.myCoursesDescription')} />
      {myCourses.length > 0 && (
        <div className="chips">
          {FILTERS.map(([value, label]) => (
            <button key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
      )}
      {myCourses.length === 0 ? (
        <EmptyState title={t('student.emptyHereTitle')} description={t('student.emptyHereDescription')} />
      ) : visibleCourses.length > 0 ? (
        <CourseGrid courses={visibleCourses} showProgress enrollments={enrollments} />
      ) : (
        <EmptyState title={t('catalog.nothingFound')} description={t('catalog.tryDifferentFilters')} />
      )}
    </>
  );
}

export function WishlistPage() {
  const { courses, wishlistIds } = useApp((state) => ({ courses: state.courses, wishlistIds: state.wishlistIds }));
  const { t } = useLanguage();
  const savedCourses = courses.filter((course) => wishlistIds.includes(course.id));

  return (
    <>
      <PageHeader eyebrow={t('student.savedEyebrow')} title={t('student.wishlistTitle')} description={t('student.wishlistDescription')} />
      {savedCourses.length > 0 ? (
        <CourseGrid courses={savedCourses} />
      ) : (
        <EmptyState title={t('student.wishlistEmptyTitle')} description={t('student.wishlistEmptyDescription')} />
      )}
    </>
  );
}

export function CertificatesPage() {
  const { user, courses, archivedCourses, enrollments } = useApp((state) => ({
    user: state.user, courses: state.courses, archivedCourses: state.archivedCourses, enrollments: state.enrollments,
  }));
  const { t, dateLocale } = useLanguage();
  const completedCourses = [...courses, ...archivedCourses].filter((course) => {
    const enrollment = enrollments[course.id];
    return enrollment && getCourseProgress(course, enrollment) === 100;
  });

  return (
    <>
      <PageHeader eyebrow={t('student.cabinetEyebrow')} title={t('student.certificatesTitle')} description={t('student.certificatesDescription')} />
      {completedCourses.length > 0 ? (
        completedCourses.map((course) => {
          const enrollment = enrollments[course.id];
          const dates = Object.values(enrollment.completionDates ?? {}).map(Date.parse).filter(Number.isFinite);
          const date = dates.length ? new Date(Math.max(...dates)).toLocaleDateString(dateLocale) : null;
          return (
            <div className="certificate-card" key={course.id}>
              <span className="eyebrow">{t('student.certificateBadge')}</span>
              <h2>{course.title}</h2>
              <p>{t(date ? 'student.issuedTo' : 'learning.issuedToName', { name: user?.name ?? t('student.guest'), date })}</p>
              <Button onClick={() => window.print()}>{t('common.print')}</Button>
            </div>
          );
        })
      ) : (
        <EmptyState title={t('student.noCertificatesTitle')} description={t('student.noCertificatesDescription')} />
      )}
    </>
  );
}

function LessonQuiz({ lessonId, quiz, enrolled, onPassed }) {
  const { user, notify } = useApp((s) => ({ user: s.user, notify: s.notify }));
  const { t } = useLanguage();
  const questions = quiz?.questions ?? [];
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const readAttempt = useCallback(
    () => supabase.from('quiz_attempts').select('score,total,passed').eq('verified', true).eq('user_id', user.id).eq('lesson_id', lessonId).maybeSingle(),
    [user?.id, lessonId],
  );
  const savedAttempt = useRemoteRead(enrolled && user && questions.length > 0 && `quiz/${user.id}/${lessonId}`, readAttempt);

  const shown = result ?? savedAttempt.data;
  const passed = Boolean(shown?.passed);
  useEffect(() => { onPassed(passed); }, [passed, onPassed]);

  if (!questions.length) return null;
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!enrolled || submitting) return;
    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('submit_lesson_quiz', {
        p_lesson: lessonId,
        p_answers: questions.map((_, index) => answers[index]),
      });
      if (error) throw error;
      setResult(data);
    } catch (err) {
      notify(err.message ?? t('auth.genericError'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="panel quiz-box">
      <h3 style={{ margin: 0 }}>{t('platform.quizTitle')}</h3>
      <form className="form" onSubmit={handleSubmit}>
        {questions.map((q, qIdx) => (
          <fieldset className="quiz-question" key={qIdx} disabled={!enrolled || submitting}>
            <legend>{qIdx + 1}. {q.prompt}</legend>
            {(q.options ?? []).map((opt, oIdx) => (
              <label className="quiz-option" key={oIdx}>
                <input
                  type="radio"
                  name={`quiz-${lessonId}-${qIdx}`}
                  required
                  checked={answers[qIdx] === oIdx}
                  onChange={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                />
                <span>{opt}</span>
              </label>
            ))}
          </fieldset>
        ))}
        {savedAttempt.error && <p role="alert">{savedAttempt.error.message} <Button onClick={savedAttempt.retry}>{t('common.retry')}</Button></p>}
        <div className="inline-actions">
          {enrolled
            ? <Button type="submit" disabled={submitting || savedAttempt.loading}>{t('platform.quizSubmit')}</Button>
            : <p>{t('learning.enrollToSubmit')}</p>}
          {shown && (
            <span role="status" className={`tag${shown.passed ? ' tag--accent' : ''}`}>
              {t('platform.quizResult', { score: shown.score, total: shown.total })}
              {shown.passed ? ` · ${t('platform.quizPassed')}` : ''}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}

function LessonNotes({ courseId, lessonId, enrolled }) {
  const { user, notify } = useApp((s) => ({ user: s.user, notify: s.notify }));
  const { t } = useLanguage();
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const readNote = useCallback(
    () => supabase.from('lesson_notes').select('content').eq('user_id', user.id).eq('lesson_id', lessonId).maybeSingle(),
    [user?.id, lessonId],
  );
  const note = useRemoteRead(enrolled && user && `note/${user.id}/${lessonId}`, readNote);

  useEffect(() => {
    setContent(note.data?.content ?? '');
  }, [note.data, lessonId]);

  if (!enrolled || !user) return null;
  if (note.loading) return <PageSkeleton />;
  if (note.error) return <p role="alert">{note.error.message} <Button onClick={note.retry}>{t('common.retry')}</Button></p>;

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { error } = await supabase.from('lesson_notes').upsert({
        user_id: user.id,
        course_id: courseId,
        lesson_id: lessonId,
        content,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      notify(t('platform.notesSaved'), 'success');
    } catch (err) {
      notify(err.message ?? t('auth.genericError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel notes-box" onSubmit={handleSave}>
      <h3 style={{ margin: 0 }}>{t('platform.notesTitle')}</h3>
      <textarea
        rows="3"
        aria-label={t('platform.notesTitle')}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder={t('platform.notesPlaceholder')}
      />
      <div>
        <Button type="submit" variant="secondary" disabled={saving}>{saving ? t('common.saving') : t('common.save')}</Button>
      </div>
    </form>
  );
}

function LessonAssignment({ courseId, lessonId, prompt, enrolled, onSubmitted }) {
  const { user, notify } = useApp((s) => ({ user: s.user, notify: s.notify }));
  const { t } = useLanguage();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorText, setErrorText] = useState('');
  const read = useCallback(() => supabase.from('lesson_submissions').select('body')
    .eq('user_id', user.id).eq('lesson_id', lessonId).maybeSingle(), [user?.id, lessonId]);
  const submission = useRemoteRead(prompt && enrolled && user && `assignment/${user.id}/${lessonId}`, read);
  const submitted = saved || Boolean(submission.data);
  useEffect(() => { onSubmitted(submitted); }, [submitted, onSubmitted]);

  if (!prompt) return null;
  const submit = async (event) => {
    event.preventDefault();
    const body = new FormData(event.currentTarget).get('answer').trim();
    if (!body) { setErrorText(t('learning.answerRequired')); return; }
    setSaving(true);
    setErrorText('');
    try {
      const { error } = await supabase.from('lesson_submissions').upsert({
        user_id: user.id, course_id: courseId, lesson_id: lessonId, body,
      }, { onConflict: 'user_id,lesson_id' });
      if (error) throw error;
      setSaved(true);
      notify(t('learning.submissionSaved'), 'success');
    } catch (err) {
      setErrorText(err.message ?? t('auth.genericError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel assignment-box">
      <h3>{t('learning.assignment')}</h3>
      <p style={{ whiteSpace: 'pre-wrap' }}>{prompt}</p>
      {!enrolled ? <p>{t('learning.enrollToSubmit')}</p> : submission.loading ? <PageSkeleton /> : submission.error ? (
        <p role="alert">{submission.error.message} <Button onClick={submission.retry}>{t('common.retry')}</Button></p>
      ) : (
        <form className="form" onSubmit={submit}>
          <label>{t('learning.yourAnswer')}<textarea name="answer" defaultValue={submission.data?.body ?? ''} rows="4" maxLength={10000} required /></label>
          {errorText && <p role="alert">{errorText}</p>}
          <div className="inline-actions">
            <Button type="submit" disabled={saving}>{t('learning.submitAnswer')}</Button>
            {submitted && <span role="status">{t('learning.submissionSaved')}</span>}
          </div>
        </form>
      )}
    </section>
  );
}

function LessonActivities({ course, lesson, material, enrollment, progress, completed }) {
  const { t } = useLanguage();
  const toggleLessonComplete = useApp((state) => state.toggleLessonComplete);
  const [quizPassed, setQuizPassed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const needsQuiz = Boolean(material.quiz?.questions?.length) && !quizPassed;
  const needsAnswer = Boolean(material.assignment) && !submitted;
  const blocked = !completed && (needsQuiz || needsAnswer);
  const enrolled = Boolean(enrollment);

  return (
    <>
      <LessonQuiz lessonId={lesson.id} quiz={material.quiz} enrolled={enrolled} onPassed={setQuizPassed} />
      <LessonAssignment courseId={course.id} lessonId={lesson.id} prompt={material.assignment} enrolled={enrolled} onSubmitted={setSubmitted} />
      <LessonNotes courseId={course.id} lessonId={lesson.id} enrolled={enrolled} />
      <div className="progress"><div className="progress__bar" style={{ width: `${progress}%` }} /></div>
      {enrolled && blocked && <p>{t('learning.finishActivities')}</p>}
      <Button variant={completed ? 'secondary' : 'primary'} disabled={saving || !enrolled || blocked}
        onClick={async () => {
          setSaving(true); setSaveError('');
          try { await toggleLessonComplete(course.id, lesson.id); }
          catch (err) { setSaveError(err.message ?? t('auth.genericError')); }
          finally { setSaving(false); }
        }}>
        {completed ? t('student.lessonCompleted') : t('student.markComplete')}
      </Button>
      {saveError && <p role="alert">{saveError}</p>}
    </>
  );
}

export function LessonPage() {
  const { courseId, lessonId } = useParams();
  const { enrollments, saveLastLesson, coursesLoaded, user, userDataLoaded } = useApp((state) => ({
    enrollments: state.enrollments,
    saveLastLesson: state.saveLastLesson,
    coursesLoaded: state.coursesLoaded,
    user: state.user,
    userDataLoaded: state.userDataLoaded,
  }));
  const { t } = useLanguage();
  const enrollment = enrollments[Number(courseId)];

  const { course, loading, error, retry } = useCourseDetail(courseId);
  const read = useCallback(() => supabase.rpc('lesson_material', { p_lesson: Number(lessonId) }).maybeSingle(), [lessonId]);
  const material = useRemoteRead(userDataLoaded && Number(lessonId) > 0 && `${user?.id ?? 'guest'}/${lessonId}`, read);

  useEffect(() => {
    if (enrollment && material.data && Number(courseId) > 0 && Number(lessonId) > 0) {
      saveLastLesson(Number(courseId), Number(lessonId));
    }
  }, [enrollment, material.data, courseId, lessonId, saveLastLesson]);

  if (error) return <div className="panel empty-state" role="alert"><h2>{t('common.loadErrorTitle')}</h2><p>{error.message}</p><Button onClick={retry}>{t('common.retry')}</Button></div>;
  if (loading) return <PageSkeleton />;

  if (!course) return coursesLoaded ? <Navigate to="/student/courses" replace /> : null;
  if (!isCourseDetailLoaded(course)) return <PageSkeleton />;

  const lessons = getLessons(course);
  const activeId = Number(lessonId);
  const activeIndex = lessons.findIndex((lesson) => lesson.id === activeId);
  const lesson = activeIndex >= 0 ? lessons[activeIndex] : lessons[0];
  const completed = enrollment?.completedLessonIds.includes(lesson?.id) ?? false;
  const progress = getCourseProgress(course, enrollment);
  const prevLesson = activeIndex > 0 ? lessons[activeIndex - 1] : null;
  const nextLesson = activeIndex >= 0 && activeIndex < lessons.length - 1 ? lessons[activeIndex + 1] : null;

  if (!lesson) {
    return (
      <div className="panel empty-state">
        <h2>{t('student.noLessonsTitle')}</h2>
        <p>{t('student.noLessonsDescription')}</p>
      </div>
    );
  }

  if (activeIndex < 0) return <Navigate to={`/student/lesson/${course.id}/${lessons[0].id}`} replace />;

  if (!userDataLoaded || material.loading) return <PageSkeleton />;
  if (material.error) return <div role="alert">{material.error.message} <Button onClick={material.retry}>{t('common.retry')}</Button></div>;
  if (!material.data) return <div className="panel"><h1>{t('release.locked')}</h1><Link to={`/courses/${course.id}`}>{course.title}</Link></div>;
  const videoUrl = material.data.video_url;
  const resources = Array.isArray(material.data.resources) ? material.data.resources : [];

  return (
    <div className="lesson-layout">
      <section className="video-column">
        {lesson.type === 'video' && /^https:\/\//i.test(videoUrl ?? '') ? (
          <div className="video-placeholder" style={{ padding: 0, overflow: 'hidden' }}>
            <iframe
              title={lesson.title}
              src={videoUrl}
              style={{ width: '100%', height: '100%', border: 0 }}
              allowFullScreen
            />
          </div>
        ) : (
          <div className="video-placeholder">{lesson.type === 'video' ? '▶' : '📄'}</div>
        )}
        <span className="eyebrow">{lesson.sectionTitle}</span>
        <h1>{lesson.title}</h1>
        <p style={{ whiteSpace: 'pre-line' }}>{material.data.content || t('student.lessonMaterialsSoon')}</p>

        {resources.length > 0 && (
          <div className="panel resource-box">
            <h3 style={{ margin: 0 }}>{t('platform.resourcesTitle')}</h3>
            <ul className="resource-list">
              {resources.map((res, idx) => (
                <li key={idx}>
                  <a href={res.url} target="_blank" rel="noopener noreferrer">↗ {res.title}</a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <LessonActivities key={`${user?.id ?? 'guest'}/${lesson.id}`} course={course} lesson={lesson}
          enrollment={enrollment} completed={completed} progress={progress} material={material.data} />
        {progress === 100 && (
          <div className="panel" style={{ marginTop: 12 }}>
            <strong>{t('student.courseCompleted')}</strong>
            <Link to="/student/certificates">{t('student.getCertificate')}</Link>
          </div>
        )}
        <div className="lesson-nav">
          {prevLesson ? <Link to={`/student/lesson/${course.id}/${prevLesson.id}`}>{t('student.prevLesson')}</Link> : <span />}
          {nextLesson ? <Link to={`/student/lesson/${course.id}/${nextLesson.id}`}>{t('student.nextLesson')}</Link> : <span />}
        </div>
      </section>
      <aside className="lesson-sidebar panel">
        <h3>{course.title}</h3>
        {course.sections.map((section) => (
          <div key={section.id} style={{ display: 'grid', gap: 4, marginBottom: 8 }}>
            <span className="eyebrow" style={{ fontSize: 11 }}>{section.title}</span>
            {section.lessons.map((item) => (
              <Link
                key={item.id}
                to={`/student/lesson/${course.id}/${item.id}`}
                className={[
                  item.id === lesson.id ? 'active' : '',
                  enrollment?.completedLessonIds.includes(item.id) ? 'done' : '',
                ].filter(Boolean).join(' ')}
              >
                {item.title}
              </Link>
            ))}
          </div>
        ))}
      </aside>
    </div>
  );
}

export function StudentOrdersPage() {
  const { user, userDataLoaded } = useApp((s) => ({ user: s.user, userDataLoaded: s.userDataLoaded }));
  const { t, dateLocale } = useLanguage();
  const readOrders = useCallback(
    () => supabase.from('orders').select('id,status,method,coupon,total,currency,created_at,order_items(course_id,title,amount)').eq('user_id', user.id).order('created_at', { ascending: false }),
    [user?.id],
  );
  const orders = useRemoteRead(user && `my-orders/${user.id}`, readOrders);

  if (!userDataLoaded) return <PageSkeleton />;
  if (!user) {
    return (
      <>
        <PageHeader eyebrow={t('student.cabinetEyebrow')} title={t('platform.orderHistoryTitle')} description={t('platform.orderHistoryDescription')} />
        <div className="panel empty-state">
          <h2>{t('platform.orderHistoryTitle')}</h2>
          <p>{t('profile.loginPrompt')}</p>
          <Link className="button button--primary" to="/login" state={{ from: '/student/orders' }}>{t('nav.login')}</Link>
        </div>
      </>
    );
  }

  if (orders.loading) return <PageSkeleton />;
  if (orders.error) return <div className="panel" role="alert"><p>{orders.error.message}</p><Button onClick={orders.retry}>{t('common.retry')}</Button></div>;
  const rows = orders.data ?? [];

  return (
    <>
      <PageHeader eyebrow={t('student.cabinetEyebrow')} title={t('platform.orderHistoryTitle')} description={t('platform.orderHistoryDescription')} />
      {rows.length === 0 ? (
        <EmptyState title={t('platform.noOrdersYet')} description={t('platform.noOrdersDescription')} />
      ) : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>{t('pages.adminCoursesTitle')}</th>
                <th>{t('admin.methodColumn')}</th>
                <th>{t('pages.adminOrdersColumns')[2]}</th>
                <th>{t('pages.adminOrdersColumns')[3]}</th>
                <th>{t('admin.dateColumn')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((order) => (
                <tr key={order.id}>
                  <td><code>{order.id.slice(0, 8)}</code></td>
                  <td style={{ whiteSpace: 'normal', minWidth: 180 }}>
                    {(order.order_items ?? []).map((item) => item.title).join(', ') || '—'}
                  </td>
                  <td>{order.method}</td>
                  <td>{order.total} {order.currency}</td>
                  <td>
                    <span className={`tag${order.status === 'confirmed' ? ' tag--accent' : ''}`}>
                      {t(order.status === 'cancelled' ? 'operations.cancelled' : order.status === 'confirmed' ? 'admin.statusConfirmed' : 'admin.statusPending')}
                    </span>
                  </td>
                  <td>{new Date(order.created_at).toLocaleDateString(dateLocale)}</td>
                  <td>
                    <Link className="button button--secondary" to={`/payment-success?order=${order.id}`}>
                      {t('platform.openReceipt')}
                    </Link>
                    {order.status === 'pending' && <CancelOrderButton orderId={order.id} onCancelled={orders.retry} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function StudentProfilePage() {
  const { user, userDataLoaded, courses, archivedCourses, enrollments, instructorCourseIds, updateProfileName, notify } = useApp((s) => ({
    user: s.user, userDataLoaded: s.userDataLoaded, courses: s.courses, archivedCourses: s.archivedCourses, enrollments: s.enrollments,
    instructorCourseIds: s.instructorCourseIds, updateProfileName: s.updateProfileName, notify: s.notify,
  }));
  const { t } = useLanguage();
  const [name, setName] = useState(user?.name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setName(user?.name ?? '');
    setBio(user?.bio ?? '');
  }, [user?.name, user?.bio]);

  if (!userDataLoaded) return <PageSkeleton />;
  if (!user) {
    return (
      <>
        <PageHeader eyebrow={t('student.cabinetEyebrow')} title={t('profile.title')} description={t('profile.description')} />
        <div className="panel empty-state">
          <h2>{t('profile.title')}</h2>
          <p>{t('profile.loginPrompt')}</p>
          <Link className="button button--primary" to="/login" state={{ from: '/student/profile' }}>{t('nav.login')}</Link>
        </div>
      </>
    );
  }

  const enrolledIds = Object.keys(enrollments).map(Number);
  const activeCourses = [...courses, ...archivedCourses].filter((course) => enrolledIds.includes(course.id));
  const completedLessonsCount = Object.values(enrollments).reduce((sum, entry) => sum + (entry.completedLessonIds?.length ?? 0), 0);
  const certificateCount = activeCourses.filter((course) => getCourseProgress(course, enrollments[course.id]) === 100).length;
  const roleLabel = user.isAdmin
    ? t('profile.roleAdmin')
    : instructorCourseIds.length > 0 ? t('profile.roleInstructor') : t('profile.roleStudent');

  const handleSave = async (event) => {
    event.preventDefault();
    if (!name.trim()) { setError(t('profile.nameRequired')); return; }
    setError('');
    setSaving(true);
    try {
      await updateProfileName(name.trim(), bio);
      notify(t('toast.profileSaved'), 'success');
    } catch (err) {
      setError(err.message ?? t('auth.genericError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow={t('student.cabinetEyebrow')} title={t('profile.title')} description={t('profile.description')} />
      <section className="profile-hero panel" style={{ marginBottom: 18 }}>
        <div className="person-card__avatar preview--green">{user.name?.[0]?.toUpperCase() ?? '?'}</div>
        <div>
          <span className="tag tag--accent">{roleLabel}</span>
          <h2 style={{ margin: '8px 0 4px' }}>{user.name}</h2>
          <p style={{ margin: 0, color: 'var(--muted)' }}>{user.email}</p>
        </div>
        <div className="inline-actions">
          <Link className="button button--secondary" to="/student/orders">{t('platform.orderHistoryTitle')}</Link>
          <Link className="button button--secondary" to="/student/settings">{t('sidebar.settings')}</Link>
        </div>
      </section>
      <div className="stats-grid">
        <StatCard value={String(activeCourses.length)} label={t('student.statActiveCourses')} />
        <StatCard value={String(completedLessonsCount)} label={t('profile.completedLessons')} />
        <StatCard value={String(certificateCount)} label={t('student.statCertificates')} />
        <StatCard value={String(instructorCourseIds.length)} label={t('profile.authoredCourses')} />
      </div>
      <form className="panel form" onSubmit={handleSave}>
        <label>
          {t('profile.displayName')}
          <input required value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          {t('platform.bioLabel')}
          <textarea rows="3" value={bio} onChange={(event) => setBio(event.target.value)} placeholder={t('platform.bioPlaceholder')} />
        </label>
        <label>
          {t('profile.emailLabel')}
          <input value={user.email ?? ''} disabled readOnly />
        </label>
        {error && <p className="error-message" role="alert">{error}</p>}
        <div>
          <Button type="submit" disabled={saving}>{saving ? t('common.saving') : t('common.save')}</Button>
        </div>
      </form>
    </>
  );
}

export function StudentSettingsPage() {
  const { user, userDataLoaded, updatePassword, logout, notify } = useApp((s) => ({
    user: s.user, userDataLoaded: s.userDataLoaded, updatePassword: s.updatePassword, logout: s.logout, notify: s.notify,
  }));
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!userDataLoaded) return <PageSkeleton />;

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    if (password.length < 6) { setError(t('settings.passwordTooShort')); return; }
    if (password !== confirm) { setError(t('settings.passwordMismatch')); return; }
    setError('');
    setSaving(true);
    try {
      await updatePassword(password);
      setPassword('');
      setConfirm('');
      notify(t('toast.passwordUpdated'), 'success');
    } catch (err) {
      setError(err.message ?? t('auth.genericError'));
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/');
    } catch (err) {
      setError(err.message ?? t('auth.genericError'));
    }
  };

  return (
    <>
      <PageHeader eyebrow={t('student.cabinetEyebrow')} title={t('settings.title')} description={t('settings.description')} />
      <div className="settings-grid">
        <section className="panel form">
          <h2 style={{ margin: 0 }}>{t('settings.appearanceTitle')}</h2>
          <div className="inline-actions">
            <span>{t('settings.languageLabel')}</span>
            <LanguageSwitcher />
          </div>
          <div className="inline-actions">
            <span>{t('settings.themeLabel')}</span>
            <ThemeToggle />
          </div>
        </section>

        <section className="panel form">
          <h2 style={{ margin: 0 }}>{t('settings.securityTitle')}</h2>
          {user ? (
            <form className="form" onSubmit={handlePasswordSubmit}>
              <label>
                {t('settings.newPasswordLabel')}
                <input required type="password" minLength={6} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <label>
                {t('settings.confirmPasswordLabel')}
                <input required type="password" minLength={6} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </label>
              {error && <p className="error-message" role="alert">{error}</p>}
              <div>
                <Button type="submit" disabled={saving}>{saving ? t('common.saving') : t('settings.updatePasswordBtn')}</Button>
              </div>
            </form>
          ) : (
            <div>
              <p style={{ color: 'var(--muted)' }}>{t('settings.loginPrompt')}</p>
              <Link className="button button--primary" to="/login" state={{ from: '/student/settings' }}>{t('nav.login')}</Link>
            </div>
          )}
        </section>
      </div>

      {user && (
        <section className="section panel notification-item">
          <div>
            <strong>{t('settings.sessionTitle')}</strong>
            <p>{t('settings.sessionDescription')}</p>
          </div>
          <Button variant="secondary" onClick={handleLogout}>{t('nav.logout')}</Button>
        </section>
      )}
    </>
  );
}

export function StudentNotificationsPage() {
  const { user, userDataLoaded, courses, archivedCourses, enrollments, pendingOrder } = useApp((s) => ({
    user: s.user, userDataLoaded: s.userDataLoaded, courses: s.courses, archivedCourses: s.archivedCourses, enrollments: s.enrollments, pendingOrder: s.pendingOrder,
  }));
  const { t } = useLanguage();

  if (!userDataLoaded) return <PageSkeleton />;
  if (!user) {
    return (
      <>
        <PageHeader eyebrow={t('sidebar.account')} title={t('notifications.title')} description={t('notifications.description')} />
        <div className="panel empty-state">
          <h2>{t('notifications.title')}</h2>
          <p>{t('notifications.loginPrompt')}</p>
          <Link className="button button--primary" to="/login" state={{ from: '/student/notifications' }}>{t('nav.login')}</Link>
        </div>
      </>
    );
  }

  const items = [];
  if (pendingOrder) {
    items.push({
      id: `order-${pendingOrder}`,
      title: t('notifications.pendingOrderTitle'),
      text: t('notifications.pendingOrderText'),
      to: `/payment-success?order=${pendingOrder}`,
      action: t('notifications.pendingOrderAction'),
    });
  }

  const enrolledIds = Object.keys(enrollments).map(Number);
  const enrolledCourses = [...courses, ...archivedCourses].filter((course) => enrolledIds.includes(course.id));
  for (const course of enrolledCourses) {
    const progress = getCourseProgress(course, enrollments[course.id]);
    if (progress === 100) {
      items.push({
        id: `cert-${course.id}`,
        title: t('notifications.certificateReadyTitle', { title: course.title }),
        text: t('notifications.certificateReadyText'),
        to: '/student/certificates',
        action: t('notifications.certificateAction'),
      });
    } else {
      items.push({
        id: `course-${course.id}`,
        title: t('notifications.enrolledTitle', { title: course.title }),
        text: t('notifications.enrolledText', { progress }),
        to: enrollments[course.id]?.lastLessonId
          ? `/student/lesson/${course.id}/${enrollments[course.id].lastLessonId}`
          : `/courses/${course.id}`,
        action: t('notifications.continueAction'),
      });
    }
  }

  return (
    <>
      <PageHeader eyebrow={t('sidebar.account')} title={t('notifications.title')} description={t('notifications.description')} />
      {items.length === 0 ? (
        <EmptyState title={t('notifications.emptyTitle')} description={t('notifications.emptyDescription')} />
      ) : (
        <div className="notification-list">
          {items.map((item) => (
            <div className="panel notification-item" key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <p>{item.text}</p>
              </div>
              <Link className="button button--secondary" to={item.to}>{item.action}</Link>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
