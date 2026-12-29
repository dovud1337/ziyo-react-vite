import { useRemoteRead } from '../hooks/useRemoteRead.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import * as tus from 'tus-js-client';
import PageHeader from '../components/PageHeader.jsx';
import StatCard from '../components/StatCard.jsx';
import Button from '../components/Button.jsx';
import CourseGrid from '../components/CourseGrid.jsx';
import StarRating from '../components/StarRating.jsx';
import { PageSkeleton } from '../components/Skeleton.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { languageNames, languages } from '../i18n/translations.js';
import { supabase } from '../lib/supabaseClient.js';
import { useCategories } from '../hooks/useCategories.js';
import { levels } from '../data/courses.js';
import { getAverageRating, getLessonCount } from '../utils/courseHelpers.js';

let localId = 0;
const nextLocalId = () => { localId += 1; return `new-${localId}`; };

function emptyLesson() {
  return {
    id: nextLocalId(),
    title: '',
    type: 'article',
    content: '',
    videoUrl: '',
    isPreview: false,
    assignment: '',
    resources: [],
    questions: [],
  };
}

function emptySection() {
  return { id: nextLocalId(), title: '', lessons: [emptyLesson()] };
}

function replaceItem(items, index, value) {
  return items.map((item, i) => i === index ? value : item);
}

function LessonExtras({ lesson, onChange }) {
  const { t } = useLanguage();
  const { questions, resources } = lesson;
  const updateQuestion = (index, patch) => onChange({
    questions: replaceItem(questions, index, { ...questions[index], ...patch }),
  });
  return (
    <>
      <label>{t('learning.assignment')}
        <input maxLength={10000} value={lesson.assignment} onChange={(event) => onChange({ assignment: event.target.value })} />
      </label>
      <details open={resources.length > 0 || undefined}>
        <summary>{t('platform.resourcesTitle')}</summary>
        {resources.map((resource, index) => (
          <div className="form" key={index}>
            <label>{t('learning.resourceTitle')}<input value={resource.title} onChange={(event) =>
              onChange({ resources: replaceItem(resources, index, { ...resource, title: event.target.value }) })} /></label>
            <label>HTTPS URL<input type="url" value={resource.url} onChange={(event) =>
              onChange({ resources: replaceItem(resources, index, { ...resource, url: event.target.value }) })} /></label>
            <Button variant="secondary" onClick={() => onChange({ resources: resources.filter((_, i) => i !== index) })}>{t('learning.removeResource')}</Button>
          </div>
        ))}
        <Button variant="secondary" onClick={() => onChange({ resources: [...resources, { title: '', url: '' }] })}>{t('learning.addResource')}</Button>
      </details>
      <details open={questions.length > 0 || undefined}>
        <summary>{t('platform.quizTitle')}</summary>
        {questions.map((q, index) => (
          <fieldset key={index} className="form quiz-editor-question">
            <legend>{t('learning.questionNumber', { number: index + 1 })}</legend>
            <label>{t('platform.quizPromptPlaceholder')}
              <input value={q.prompt} onChange={(event) => updateQuestion(index, { prompt: event.target.value })} />
            </label>
            {q.options.map((option, optionIndex) => (
              <div key={optionIndex} className="inline-actions">
                <label>{t('learning.optionNumber', { number: optionIndex + 1 })}
                  <input value={option} onChange={(event) => updateQuestion(index, {
                    options: replaceItem(q.options, optionIndex, event.target.value),
                  })} />
                </label>
                {q.options.length > 2 && <Button variant="secondary" onClick={() => updateQuestion(index, {
                  options: q.options.filter((_, i) => i !== optionIndex),
                  correctIndex: q.correctIndex === optionIndex ? 0 : q.correctIndex - Number(q.correctIndex > optionIndex),
                })}>{t('learning.removeOption')}</Button>}
              </div>
            ))}
            <Button variant="secondary" onClick={() => updateQuestion(index, { options: [...q.options, ''] })}>{t('learning.addOption')}</Button>
            <label>{t('platform.quizCorrectLabel')}
              <select value={q.correctIndex} onChange={(event) => updateQuestion(index, { correctIndex: Number(event.target.value) })}>
                {q.options.map((option, i) => <option key={i} value={i}>{i + 1}{option && ` · ${option}`}</option>)}
              </select>
            </label>
            <Button variant="secondary" onClick={() => onChange({ questions: questions.filter((_, i) => i !== index) })}>{t('learning.removeQuestion')}</Button>
          </fieldset>
        ))}
        <Button variant="secondary" onClick={() => onChange({ questions: [...questions, { prompt: '', options: ['', ''], correctIndex: 0 }] })}>{t('learning.addQuestion')}</Button>
      </details>
    </>
  );
}

function InstructorNav() {
  const { t } = useLanguage();
  const links = [
    ['/instructor', t('instructor.overview'), true],
    ['/instructor/courses', t('instructor.myCoursesTitle'), false],
    ['/instructor/students', t('platform.studentsTab'), false],
    ['/instructor/reviews', t('platform.reviewsTab'), false],
    ['/instructor/create', t('common.createCourse'), false],
  ];
  return (
    <nav className="chips admin-nav-grid" aria-label={t('instructor.studioEyebrow')}>
      {links.map(([to, label, end]) => (
        <NavLink key={to} to={to} end={end}>{label}</NavLink>
      ))}
    </nav>
  );
}

function StatusTag({ status }) {
  const { t } = useLanguage();
  if (status === 'draft') return <span className="tag">{t('platform.statusDraft')}</span>;
  if (status === 'archived') return <span className="tag">{t('platform.statusArchived')}</span>;
  return <span className="tag tag--accent">{t('platform.statusPublished')}</span>;
}

const PLATFORM_COMMISSION = 0.2;
const WEEKS_IN_CHART = 12;

function getWeekBuckets(rows, weeks = WEEKS_IN_CHART) {
  const now = new Date();
  const buckets = Array.from({ length: weeks }, (_, i) => {
    const start = new Date(now);
    start.setDate(now.getDate() - (weeks - 1 - i) * 7);
    return { label: `${start.getMonth() + 1}/${start.getDate()}`, count: 0 };
  });
  rows.forEach((row) => {
    const diffWeeks = Math.floor((now - new Date(row.sale_day)) / (7 * 86400000));
    const idx = weeks - 1 - diffWeeks;
    if (idx >= 0 && idx < weeks) buckets[idx].count += Number(row.sales);
  });
  return buckets;
}

const readSales = () => supabase.rpc('instructor_sales');
const readOwnCourses = () => supabase.rpc('instructor_courses');
const readStudents = () => supabase.rpc('instructor_students');
const readSubmissions = () => supabase.rpc('instructor_submissions');
const readReviews = () => supabase.rpc('instructor_reviews');

function mapInstructorCourse(row) {
  return {
    id: row.id,
    teacher: row.teacher_name,
    teacherId: row.teacher_id,
    title: row.title,
    category: row.category,
    level: row.level,
    language: row.language ?? 'ru',
    durationMinutes: row.duration_minutes ?? 0,
    status: row.status ?? 'published',
    studentCount: Number(row.student_count ?? 0),
    price: Number(row.price),
    discountPrice: row.discount_price != null ? Number(row.discount_price) : null,
    tone: row.tone,
    lessonCount: Number(row.lesson_count ?? 0),
    reviewCount: Number(row.review_count ?? 0),
    avgRating: row.avg_rating != null ? Number(row.avg_rating) : null,
    previewVideoUrl: row.first_video_url ?? null,
  };
}

export function InstructorDashboardPage() {
  const navigate = useNavigate();
  const { courses, instructorCourseIds, user } = useApp((state) => ({
    courses: state.courses, instructorCourseIds: state.instructorCourseIds, user: state.user,
  }));
  const { t } = useLanguage();
  const own = useRemoteRead(user?.id && `own-courses/${user.id}`, readOwnCourses);
  const myCourses = own.data ? own.data.map(mapInstructorCourse) : courses.filter((course) => instructorCourseIds.includes(course.id));
  const stats = useRemoteRead(user?.id && `sales/${user.id}`, readSales);
  const enrollmentRows = stats.data ?? [];
  const enrollmentCounts = {};
  for (const row of enrollmentRows) {
    enrollmentCounts[row.course_id] = (enrollmentCounts[row.course_id] ?? 0) + Number(row.sales);
  }
  const ratings = myCourses.map(getAverageRating).filter((rating) => rating != null);
  const avgRating = ratings.length > 0 ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null;
  const totalSales = myCourses.reduce((sum, course) => sum + (enrollmentCounts[course.id] ?? 0), 0);
  const grossRevenue = enrollmentRows.reduce((sum, row) => sum + Number(row.revenue), 0);
  const netRevenue = Number((grossRevenue * (1 - PLATFORM_COMMISSION)).toFixed(2));
  const weekBuckets = getWeekBuckets(enrollmentRows);
  const maxWeekCount = Math.max(1, ...weekBuckets.map((bucket) => bucket.count));
  const maxSales = Math.max(1, ...myCourses.map((course) => enrollmentCounts[course.id] ?? 0));

  return (
    <>
      <PageHeader eyebrow={t('instructor.studioEyebrow')} title={t('instructor.overview')} description={t('instructor.manageDescription')} action={<Button onClick={() => navigate('/instructor/create')}>{t('common.createCourse')}</Button>} />
      <InstructorNav />
      <div className="stats-grid">
        <StatCard value={String(myCourses.length)} label={t('instructor.statCourses')} />
        <StatCard value={stats.loading || stats.error ? '—' : String(totalSales)} label={t('instructor.statSales')} />
        <StatCard value={stats.loading || stats.error ? '—' : `${netRevenue} TJS`} label={t('instructor.statNetRevenue')} />
        <StatCard value={avgRating != null ? String(avgRating) : '—'} label={t('instructor.statAvgRating')} />
      </div>
      {stats.error && <p style={{ color: 'var(--muted)', fontSize: 13 }}>{t('instructor.statsUnavailable')} <Button onClick={stats.retry}>{t('common.retry')}</Button></p>}
      <p style={{ color: 'var(--muted)', fontSize: 12.5, marginTop: -8 }}>{t('instructor.commissionNote', { percent: PLATFORM_COMMISSION * 100 })}</p>
      {myCourses.length > 0 && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>{t('instructor.salesByWeek')}</h3>
          <div className="chart-bars">
            {weekBuckets.map((bucket, index) => (
              <div
                key={bucket.label + index}
                className={`chart-bars__bar${bucket.count === maxWeekCount && maxWeekCount > 0 ? ' chart-bars__bar--peak' : ''}`}
                style={{ height: `${Math.max(4, (bucket.count / maxWeekCount) * 100)}%` }}
                title={`${bucket.label}: ${bucket.count}`}
              />
            ))}
          </div>
          <h3>{t('instructor.salesByCourse')}</h3>
          <div className="compare-bars">
            {myCourses.map((course) => (
              <div className="compare-bars__row" key={course.id}>
                <span>{course.title}</span>
                <div className="compare-bars__track"><div className="compare-bars__fill" style={{ width: `${((enrollmentCounts[course.id] ?? 0) / maxSales) * 100}%` }} /></div>
                <span>{enrollmentCounts[course.id] ?? 0}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>{t('admin.courseColumn')}</th><th>{t('platform.statusLabel')}</th><th>{t('instructor.lessonsColumn')}</th><th>{t('instructor.statSales')}</th><th>{t('admin.ratingColumn')}</th><th>{t('instructor.priceColumn')}</th><th>{t('instructor.actionsColumn')}</th></tr></thead>
          <tbody>
            {myCourses.length === 0 ? (
              <tr><td colSpan={7}>{t('instructor.noCoursesCreated')}</td></tr>
            ) : myCourses.map((course) => (
              <tr key={course.id}>
                <td><Link to={`/courses/${course.id}`} style={{ fontWeight: 600 }}>{course.title}</Link></td>
                <td><StatusTag status={course.status} /></td>
                <td>{getLessonCount(course)}</td>
                <td>{enrollmentCounts[course.id] ?? 0}</td>
                <td>{getAverageRating(course) ?? '—'}</td>
                <td>{course.discountPrice ?? course.price} TJS</td>
                <td><Link className="button button--secondary" to={`/instructor/courses/${course.id}/edit`}>{t('instructor.editBtn')}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CourseEditorForm({ mode = 'create', admin = false, initialCourse = null, onSubmitCourse }) {
  const navigate = useNavigate();
  const { notify } = useApp((state) => ({ notify: state.notify }));
  const { t, translateCategory, translateLevel } = useLanguage();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState(initialCourse?.title ?? '');
  const { categories } = useCategories();
  const [selectedCategory, setCategory] = useState(initialCourse?.category ?? '');
  const category = categories.includes(selectedCategory) ? selectedCategory : categories[1] ?? '';
  const [level, setLevel] = useState(initialCourse?.level ?? levels[0]);
  const [courseLang, setCourseLang] = useState(initialCourse?.language ?? 'ru');
  const [durationMinutes, setDurationMinutes] = useState(initialCourse?.durationMinutes ? String(initialCourse.durationMinutes) : '');
  const [requirements, setRequirements] = useState(initialCourse?.requirements ?? '');
  const [outcomes, setOutcomes] = useState(initialCourse?.outcomes ?? '');
  const [status, setStatus] = useState(initialCourse?.status ?? 'published');
  const [price, setPrice] = useState(initialCourse?.price != null ? String(initialCourse.price) : '');
  const [discountPrice, setDiscountPrice] = useState(initialCourse?.discountPrice != null ? String(initialCourse.discountPrice) : '');
  const [description, setDescription] = useState(initialCourse?.description ?? '');
  const [sections, setSections] = useState(() => (
    initialCourse?.sections?.length > 0
      ? initialCourse.sections.map((section) => ({
        id: section.id,
        title: section.title ?? '',
        lessons: section.lessons?.length > 0
          ? section.lessons.map((lesson) => {
            return {
              id: lesson.id,
              title: lesson.title ?? '',
              type: lesson.type ?? 'article',
              content: lesson.content ?? '',
              videoUrl: lesson.videoUrl ?? '',
              isPreview: Boolean(lesson.isPreview),
              assignment: lesson.assignment ?? '',
              resources: lesson.resources ?? [],
              questions: lesson.quiz?.questions ?? [],
            };
          })
          : [emptyLesson()],
      }))
      : [emptySection()]
  ));
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const STEPS = [t('instructor.stepBasics'), t('instructor.stepCurriculum'), t('instructor.stepPricing'), t('instructor.stepReview')];
  const totalLessonCount = sections.reduce((sum, section) => sum + section.lessons.filter((lesson) => lesson.title.trim()).length, 0);
  const [videoUploads, setVideoUploads] = useState({});
  const videoUploadsRef = useRef(videoUploads);
  videoUploadsRef.current = videoUploads;

  useEffect(() => () => {
    Object.values(videoUploadsRef.current).forEach((upload) => {
      if (upload?.previewUrl) URL.revokeObjectURL(upload.previewUrl);
    });
  }, []);

  const updateVideoUploadState = (lessonId, patch) => {
    setVideoUploads((prev) => ({ ...prev, [lessonId]: { ...prev[lessonId], ...patch } }));
  };

  const updateSection = (sectionId, patch) => {
    setSections((prev) => prev.map((section) => (section.id === sectionId ? { ...section, ...patch } : section)));
  };

  const updateLesson = (sectionId, lessonId, patch) => {
    setSections((prev) => prev.map((section) => (
      section.id !== sectionId ? section : {
        ...section,
        lessons: section.lessons.map((lesson) => (lesson.id === lessonId ? { ...lesson, ...patch } : lesson)),
      }
    )));
  };

  const addSection = () => setSections((prev) => [...prev, emptySection()]);
  const removeSection = (sectionId) => setSections((prev) => prev.filter((section) => section.id !== sectionId));
  const addLesson = (sectionId) => setSections((prev) => prev.map((section) => (
    section.id === sectionId ? { ...section, lessons: [...section.lessons, emptyLesson()] } : section
  )));
  const removeLesson = (sectionId, lessonId) => setSections((prev) => prev.map((section) => (
    section.id === sectionId ? { ...section, lessons: section.lessons.filter((lesson) => lesson.id !== lessonId) } : section
  )));

  const handleVideoUpload = async (sectionId, lessonId, file) => {
    const previewUrl = URL.createObjectURL(file);
    const oldPreviewUrl = videoUploadsRef.current[lessonId]?.previewUrl;
    if (oldPreviewUrl) URL.revokeObjectURL(oldPreviewUrl);
    updateVideoUploadState(lessonId, { uploading: true, progress: 0, error: null, previewUrl });

    let data;
    try {
      const result = await supabase.functions.invoke('create-bunny-upload', {
        body: { title: file.name },
      });
      if (result.error || !result.data?.videoGuid || !result.data?.signature || !result.data?.libraryId) {
        updateVideoUploadState(lessonId, { uploading: false, error: t('instructor.videoUploadFailed') });
        return;
      }
      data = result.data;
    } catch {
      updateVideoUploadState(lessonId, { uploading: false, error: t('instructor.videoUploadFailed') });
      return;
    }

    const upload = new tus.Upload(file, {
      endpoint: 'https://video.bunnycdn.com/tusupload',
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        AuthorizationSignature: data.signature,
        AuthorizationExpire: data.expiration,
        VideoId: data.videoGuid,
        LibraryId: data.libraryId,
      },
      metadata: { filetype: file.type, title: file.name },
      onError: () => {
        updateVideoUploadState(lessonId, { uploading: false, error: t('instructor.videoUploadFailed') });
      },
      onProgress: (sent, total) => {
        updateVideoUploadState(lessonId, { progress: Math.round((sent / total) * 100) });
      },
      onSuccess: () => {
        const embed = `https://iframe.mediadelivery.net/embed/${data.libraryId}/${data.videoGuid}`;
        updateLesson(sectionId, lessonId, { videoUrl: embed });
        updateVideoUploadState(lessonId, { uploading: false });
      },
    });
    upload.start();
  };

  const getCleanSections = () => sections.map((section) => ({
    id: section.id,
    title: section.title.trim(),
    lessons: section.lessons.map((lesson) => ({
      id: lesson.id,
      title: lesson.title.trim(),
      type: lesson.type,
      content: lesson.content,
      videoUrl: lesson.videoUrl.trim(),
      isPreview: Boolean(lesson.isPreview),
      assignment: lesson.assignment.trim(),
      resources: lesson.resources.map((res) => ({ title: res.title.trim(), url: res.url.trim() })),
      quiz: lesson.questions.length ? { questions: lesson.questions } : null,
    })),
  }));

  const validateCurriculum = () => {
    if (!sections.length || sections.some((section) => !section.title.trim() || !section.lessons.length)) return t('instructor.errorSectionRequired');
    for (const section of sections) {
      for (const lesson of section.lessons) {
        if (!lesson.title.trim()) return t('learning.lessonTitleRequired');
        if (lesson.type === 'video' ? !/^https:\/\/[^/\s]+\//i.test(lesson.videoUrl.trim()) : !lesson.content.trim()) return t('release.materialRequired');
        if (lesson.resources.some((res) => !res.title.trim() || !/^https:\/\/[^/\s]+\//i.test(res.url.trim()))) return t('learning.invalidResource');
        if (lesson.questions.some((q) => !q.prompt.trim() || q.options.some((option) => !option.trim()))) return t('learning.invalidQuiz');
      }
    }
    return '';
  };

  const validatePricing = () => {
    const moneyPattern = /^\d+(?:\.\d{1,2})?$/;
    const rawPrice = String(price).trim();
    const parsedPrice = Number(rawPrice);
    if (!moneyPattern.test(rawPrice) || !Number.isFinite(parsedPrice)) {
      return t('instructor.errorPriceRequired');
    }
    const rawDiscount = String(discountPrice).trim();
    if (rawDiscount !== '') {
      const parsedDiscount = Number(rawDiscount);
      if (!moneyPattern.test(rawDiscount) || !Number.isFinite(parsedDiscount) || parsedDiscount > parsedPrice) {
        return t('instructor.errorDiscountInvalid');
      }
    }
    return '';
  };

  const handleNext = (event) => {
    event?.preventDefault();
    if (step === 0 && !title.trim()) { setError(t('instructor.errorTitleRequired')); return; }
    if (step === 0 && !category) { setError(t('learning.categoryRequired')); return; }
    if (step === 1) {
      const curriculumError = validateCurriculum();
      if (curriculumError) { setError(curriculumError); return; }
    }
    if (step === 2) {
      const pricingError = validatePricing();
      if (pricingError) { setError(pricingError); return; }
    }
    setError('');
    setStep((value) => Math.min(value + 1, STEPS.length - 1));
  };

  const handleBack = () => {
    setError('');
    setStep((value) => Math.max(value - 1, 0));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (step < STEPS.length - 1) { handleNext(event); return; }
    if (submitting) return;
    setError('');
    if (!title.trim()) { setError(t('instructor.errorTitleRequired')); return; }
    const pricingError = validatePricing();
    if (pricingError) { setError(pricingError); return; }
    const cleanSections = getCleanSections();
    if (cleanSections.length === 0) {
      setError(t('instructor.errorSectionRequired'));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitCourse({
        title: title.trim(),
        category,
        level,
        language: courseLang,
        durationMinutes: Math.max(0, Math.round(Number(durationMinutes) || 0)),
        requirements: requirements.trim(),
        outcomes: outcomes.trim(),
        status,
        price: Number(String(price).trim()),
        discountPrice: String(discountPrice).trim() !== '' ? Number(String(discountPrice).trim()) : null,
        description: description.trim(),
        sections: cleanSections,
      });
      notify(t(mode === 'edit' ? 'toast.courseUpdated' : 'toast.coursePublished'), 'success');
      navigate(admin ? '/admin/courses' : '/instructor/courses');
    } catch (err) {
      setError(err.message ?? t('instructor.errorSaveFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow={t('instructor.studioEyebrow')}
        title={t(mode === 'edit' ? 'instructor.editCourseTitle' : 'instructor.createCourseTitle')}
        description={t(mode === 'edit' ? 'instructor.editCourseDescription' : 'instructor.createCourseDescription')}
      />
      {admin ? <Link to="/admin/courses">{t('pages.adminCoursesTitle')}</Link> : <InstructorNav />}
      <div className="checkout-stepper">
        {STEPS.map((label, index) => (
          <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, flex: index < STEPS.length - 1 ? '0 0 auto' : undefined }}>
            <span className={`checkout-stepper__step${index === step ? ' checkout-stepper__step--active' : ''}${index < step ? ' checkout-stepper__step--done' : ''}`}>
              <span className="checkout-stepper__num">{index < step ? '✓' : index + 1}</span>
              {label}
            </span>
            {index < STEPS.length - 1 && <span className="checkout-stepper__line" />}
          </span>
        ))}
      </div>
      <form className="panel form" onSubmit={handleSubmit}>
        {error && <p className="error-message">{error}</p>}

        {step === 0 && (
          <>
            <label>{t('instructor.courseNameLabel')}<input required placeholder={t('instructor.courseNamePlaceholder')} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
            <label>{t('instructor.categoryLabel')}<select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.filter((c) => c !== 'Все').map((c) => <option key={c} value={c}>{translateCategory(c)}</option>)}</select></label>
            <label>{t('instructor.levelLabel')}<select value={level} onChange={(event) => setLevel(event.target.value)}>{levels.map((l) => <option key={l} value={l}>{translateLevel(l)}</option>)}</select></label>
            <label>{t('platform.courseLanguageLabel')}<select value={courseLang} onChange={(event) => setCourseLang(event.target.value)}>{languages.map((code) => <option key={code} value={code}>{languageNames[code]}</option>)}</select></label>
            <label>{t('platform.durationMinutesLabel')}<input type="number" min="0" value={durationMinutes} onChange={(event) => setDurationMinutes(event.target.value)} /></label>
            <label>{t('instructor.descriptionLabel')}<textarea rows="3" value={description} onChange={(event) => setDescription(event.target.value)} /></label>
            <label>{t('platform.outcomesLabel')}<textarea rows="2" value={outcomes} onChange={(event) => setOutcomes(event.target.value)} /></label>
            <label>{t('platform.requirementsLabel')}<textarea rows="2" value={requirements} onChange={(event) => setRequirements(event.target.value)} /></label>
          </>
        )}

        {step === 1 && (
        <div className="curriculum-editor">
          {sections.map((section) => (
            <div className="curriculum-section" key={section.id}>
              <div className="curriculum-section__header">
                <input
                  placeholder={t('instructor.sectionNamePlaceholder')}
                  value={section.title}
                  onChange={(event) => updateSection(section.id, { title: event.target.value })}
                />
                <Button type="button" variant="secondary" onClick={() => removeSection(section.id)}>{t('instructor.removeSection')}</Button>
              </div>
              {section.lessons.map((lesson) => (
                <div className="curriculum-lesson" key={lesson.id}>
                  <div className="curriculum-lesson__row">
                    <input
                      type="text"
                      placeholder={t('instructor.lessonNamePlaceholder')}
                      value={lesson.title}
                      onChange={(event) => updateLesson(section.id, lesson.id, { title: event.target.value })}
                    />
                    <Button type="button" variant="secondary" onClick={() => removeLesson(section.id, lesson.id)}>{t('instructor.removeLesson')}</Button>
                  </div>
                  <div className="curriculum-lesson__type">
                    <label><input type="radio" checked={lesson.type === 'article'} onChange={() => updateLesson(section.id, lesson.id, { type: 'article' })} /> {t('instructor.article')}</label>
                    <label><input type="radio" checked={lesson.type === 'video'} onChange={() => updateLesson(section.id, lesson.id, { type: 'video' })} /> {t('instructor.video')}</label>
                  </div>
                  {lesson.type === 'video' && (
                    <>
                      <div className="video-upload">
                        <input
                          type="file"
                          accept="video/*"
                          disabled={videoUploads[lesson.id]?.uploading}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) handleVideoUpload(section.id, lesson.id, file);
                            event.target.value = '';
                          }}
                        />
                        {videoUploads[lesson.id]?.uploading && (
                          <div className="progress">
                            <div className="progress__bar" style={{ width: `${videoUploads[lesson.id]?.progress ?? 0}%` }} />
                          </div>
                        )}
                        {videoUploads[lesson.id]?.uploading && <span>{t('instructor.videoUploading', { progress: videoUploads[lesson.id]?.progress ?? 0 })}</span>}
                        {videoUploads[lesson.id] && !videoUploads[lesson.id].uploading && !videoUploads[lesson.id].error && lesson.videoUrl && (
                          <span>{t('instructor.videoUploadReady')}</span>
                        )}
                        {videoUploads[lesson.id]?.error && <span className="error-message">{videoUploads[lesson.id].error}</span>}
                        {videoUploads[lesson.id]?.previewUrl && (
                          <video
                            src={videoUploads[lesson.id].previewUrl}
                            controls
                            style={{ display: 'block', maxWidth: '100%', maxHeight: 220, marginTop: 8, borderRadius: 8 }}
                          />
                        )}
                      </div>
                      <input
                        placeholder={t('instructor.videoLinkPlaceholder')}
                        value={lesson.videoUrl}
                        onChange={(event) => updateLesson(section.id, lesson.id, { videoUrl: event.target.value })}
                      />
                    </>
                  )}
                  <label><input type="checkbox" checked={Boolean(lesson.isPreview)}
                    onChange={(event) => updateLesson(section.id, lesson.id, { isPreview: event.target.checked })} />
                    {t('release.publicPreview')}</label>
                  <textarea
                    rows="2"
                    placeholder={t('instructor.lessonContentPlaceholder')}
                    value={lesson.content}
                    onChange={(event) => updateLesson(section.id, lesson.id, { content: event.target.value })}
                  />
                  <LessonExtras lesson={lesson} onChange={(patch) => updateLesson(section.id, lesson.id, patch)} />
                </div>
              ))}
              <Button type="button" variant="secondary" onClick={() => addLesson(section.id)}>{t('instructor.addLesson')}</Button>
            </div>
          ))}
          <Button type="button" variant="secondary" onClick={addSection}>{t('instructor.addSection')}</Button>
        </div>
        )}

        {step === 2 && (
          <>
            <label>{t('instructor.priceLabel')}<input required type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
            <label>{t('instructor.discountPriceLabel')}<input type="number" min="0" step="0.01" value={discountPrice} onChange={(event) => setDiscountPrice(event.target.value)} /></label>
            <label>{t('platform.statusLabel')}
              <select value={status} disabled={status === 'archived'} onChange={(event) => setStatus(event.target.value)}>
                <option value="published">{t('platform.statusPublished')}</option>
                 {status === 'archived' && <option value="archived">{t('platform.statusArchived')}</option>}
                <option value="draft">{t('platform.statusDraft')}</option>
              </select>
            </label>
          </>
        )}

        {step === 3 && (
          <div className="quick-facts" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>
            <div><span>{t('instructor.courseNameLabel')}</span><strong>{title || '—'}</strong></div>
            <div><span>{t('instructor.categoryLabel')}</span><strong>{translateCategory(category)} · {translateLevel(level)} · {languageNames[courseLang]}</strong></div>
            <div><span>{t('instructor.curriculumTitle')}</span><strong>{getCleanSections().length} · {totalLessonCount} {t('common.lessonsWord')}</strong></div>
            <div><span>{t('instructor.priceLabel')}</span><strong>{discountPrice || price || '—'} TJS · {t(status === 'archived' ? 'platform.statusArchived' : status === 'draft' ? 'platform.statusDraft' : 'platform.statusPublished')}</strong></div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
          {step > 0 ? <Button type="button" variant="secondary" onClick={handleBack}>{t('instructor.stepBack')}</Button> : <span />}
          {step < STEPS.length - 1 ? (
            <Button key="next" type="button" onClick={handleNext}>{t('instructor.stepNext')}</Button>
          ) : (
            <Button key="publish" type="submit" disabled={submitting || Object.values(videoUploads).some((v) => v.uploading)}>
              {submitting ? t('instructor.saving') : t(mode === 'edit' ? 'instructor.saveChanges' : status === 'draft' ? 'platform.saveDraftBtn' : 'instructor.saveCourse')}
            </Button>
          )}
        </div>
      </form>
    </>
  );
}

export function CreateCoursePage() {
  const { addCourse } = useApp((state) => ({ addCourse: state.addCourse }));
  return <CourseEditorForm mode="create" onSubmitCourse={addCourse} />;
}

export function EditCoursePage({ admin = false }) {
  const { courseId } = useParams();
  const { user, updateCourse } = useApp((state) => ({ user: state.user, updateCourse: state.updateCourse }));
  const { t } = useLanguage();
  const numericId = Number(courseId);
  const read = useCallback(() => supabase.rpc('course_for_edit', { p_course: numericId }), [numericId]);
  const draft = useRemoteRead(user && numericId > 0 && `${user.id}/edit/${numericId}`, read);

  if (draft.loading) return <PageSkeleton />;
  if (draft.error || !draft.data) {
    return (
      <div className="panel empty-state" role="alert">
        <h2>{t('common.loadErrorTitle')}</h2>
        <p>{draft.error?.message ?? t('auth.genericError')}</p>
        <div className="error-actions">
          <Button onClick={draft.retry}>{t('common.retry')}</Button>
          <Link className="button button--secondary" to={admin ? '/admin/courses' : '/instructor/courses'}>{t('instructor.myCoursesTitle')}</Link>
        </div>
      </div>
    );
  }
  return (
    <CourseEditorForm
      key={draft.data.id}
      mode="edit"
      admin={admin}
      initialCourse={draft.data}
      onSubmitCourse={(payload) => updateCourse(numericId, payload)}
    />
  );
}

export function InstructorCoursesPage() {
  const { courses, instructorCourseIds, user } = useApp((state) => ({
    courses: state.courses, instructorCourseIds: state.instructorCourseIds, user: state.user,
  }));
  const { t } = useLanguage();
  const own = useRemoteRead(user?.id && `own-courses-list/${user.id}`, readOwnCourses);
  const myCourses = own.data ? own.data.map(mapInstructorCourse) : courses.filter((course) => instructorCourseIds.includes(course.id));

  return (
    <>
      <PageHeader
        eyebrow={t('instructor.studioEyebrow')}
        title={t('instructor.myCoursesTitle')}
        description={t('instructor.myCoursesDescription')}
        action={<Link className="button button--primary" to="/instructor/create">{t('common.createCourse')}</Link>}
      />
      <InstructorNav />
      {myCourses.length > 0 ? (
        <>
          <div className="panel table-wrap" style={{ marginBottom: 20 }}>
            <table>
              <thead><tr><th>{t('admin.courseColumn')}</th><th>{t('platform.statusLabel')}</th><th>{t('instructor.lessonsColumn')}</th><th>{t('instructor.priceColumn')}</th><th>{t('instructor.actionsColumn')}</th></tr></thead>
              <tbody>
                {myCourses.map((course) => (
                  <tr key={course.id}>
                    <td><Link to={`/courses/${course.id}`} style={{ fontWeight: 600 }}>{course.title}</Link></td>
                    <td><StatusTag status={course.status} /></td>
                    <td>{getLessonCount(course)}</td>
                    <td>{course.discountPrice ?? course.price} TJS</td>
                    <td><Link className="button button--secondary" to={`/instructor/courses/${course.id}/edit`}>{t('instructor.editBtn')}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <CourseGrid courses={myCourses.filter((c) => c.status === 'published')} />
        </>
      ) : (
        <div className="panel empty-state">
          <h2>{t('instructor.noCoursesCreatedTitle')}</h2>
          <p>{t('instructor.noCoursesCreatedDescription')}</p>
          <Link className="button button--primary" to="/instructor/create">{t('common.createCourse')}</Link>
        </div>
      )}
    </>
  );
}

export function InstructorStudentsPage() {
  const { user } = useApp((s) => ({ user: s.user }));
  const { t, dateLocale } = useLanguage();
  const submissions = useRemoteRead(user?.id && `instructor-submissions/${user.id}`, readSubmissions);
  const data = useRemoteRead(user?.id && `inst-students/${user.id}`, readStudents);
  const rows = data.data ?? [];

  return (
    <>
      <PageHeader eyebrow={t('instructor.studioEyebrow')} title={t('pages.instructorStudentsTitle')} description={t('pages.instructorStudentsDescription')} />
      <InstructorNav />
      {data.loading ? <PageSkeleton /> : data.error ? (
        <div className="panel" role="alert"><p>{data.error.message}</p><Button onClick={data.retry}>{t('common.retry')}</Button></div>
      ) : rows.length === 0 ? (
        <div className="panel empty-state"><p>{t('platform.noStudentsYet')}</p></div>
      ) : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('admin.courseColumn')}</th>
                <th>{t('platform.studentsTab')}</th>
                <th>{t('platform.completedStudentsCol')}</th>
                <th>{t('platform.avgProgressCol')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.course_id}>
                  <td><Link to={`/courses/${row.course_id}`} style={{ fontWeight: 600 }}>{row.course_title}</Link></td>
                  <td>{row.student_count}</td>
                  <td>{row.completed_students}</td>
                  <td>{row.avg_progress}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="section">
        <h2>{t('learning.studentAnswers')}</h2>
        {submissions.loading ? <PageSkeleton /> : submissions.error ? (
          <p role="alert">{submissions.error.message} <Button onClick={submissions.retry}>{t('common.retry')}</Button></p>
        ) : submissions.data?.length ? submissions.data.map((answer) => (
          <article className="panel" key={`${answer.user_id}/${answer.lesson_id}`}>
            <h3>{answer.course_title} · {answer.lesson_title}</h3>
            <p>{answer.student_name} · {new Date(answer.updated_at).toLocaleString(dateLocale)}</p>
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{answer.body}</p>
          </article>
        )) : <p>{t('learning.noAnswers')}</p>}
      </section>
    </>
  );
}

export function InstructorReviewsPage() {
  const { user } = useApp((s) => ({ user: s.user }));
  const { t, dateLocale } = useLanguage();
  const data = useRemoteRead(user?.id && `inst-reviews/${user.id}`, readReviews);
  const rows = data.data ?? [];

  return (
    <>
      <PageHeader eyebrow={t('instructor.studioEyebrow')} title={t('pages.instructorReviewsTitle')} description={t('pages.instructorReviewsDescription')} />
      <InstructorNav />
      {data.loading ? <PageSkeleton /> : data.error ? (
        <div className="panel" role="alert"><p>{data.error.message}</p><Button onClick={data.retry}>{t('common.retry')}</Button></div>
      ) : rows.length === 0 ? (
        <div className="panel empty-state"><p>{t('platform.noAuthorReviewsYet')}</p></div>
      ) : (
        <div className="panel">
          {rows.map((review) => (
            <div className="review-item" key={review.id}>
              <div className="review-item__meta">
                <strong>{review.author_name}</strong>
                <StarRating value={review.rating} />
                <span>{review.course_title}</span>
                <span>{new Date(review.created_at).toLocaleDateString(dateLocale)}</span>
              </div>
              <p>{review.text}</p>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
