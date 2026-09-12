import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as tus from 'tus-js-client';
import PageHeader from '../components/PageHeader.jsx';
import StatCard from '../components/StatCard.jsx';
import Button from '../components/Button.jsx';
import CourseGrid from '../components/CourseGrid.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { supabase } from '../lib/supabaseClient.js';
import { categories, levels } from '../data/courses.js';
import { getAverageRating, getEffectivePrice, getLessonCount } from '../utils/courseHelpers.js';

let localId = 0;
const nextLocalId = () => { localId += 1; return localId; };

function emptyLesson() {
  return { id: nextLocalId(), title: '', type: 'article', content: '', videoUrl: '' };
}

function emptySection() {
  return { id: nextLocalId(), title: '', lessons: [emptyLesson()] };
}

// Illustrative platform commission used only to display an estimated net payout —
// there is no real payments/payout ledger behind this yet.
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
    const diffWeeks = Math.floor((now - new Date(row.enrolled_at)) / (7 * 86400000));
    const idx = weeks - 1 - diffWeeks;
    if (idx >= 0 && idx < weeks) buckets[idx].count += 1;
  });
  return buckets;
}

export function InstructorDashboardPage() {
  const navigate = useNavigate();
  const { courses, instructorCourseIds, enrollmentCounts, fetchInstructorEnrollments } = useApp((state) => ({
    courses: state.courses, instructorCourseIds: state.instructorCourseIds,
    enrollmentCounts: state.enrollmentCounts, fetchInstructorEnrollments: state.fetchInstructorEnrollments,
  }));
  const { t } = useLanguage();
  const myCourses = courses.filter((course) => instructorCourseIds.includes(course.id));
  const myCourseIdsKey = myCourses.map((course) => course.id).join(',');
  const [enrollmentRows, setEnrollmentRows] = useState([]);
  const [statsError, setStatsError] = useState(false);

  useEffect(() => {
    if (!myCourseIdsKey) return;
    fetchInstructorEnrollments(myCourses.map((course) => course.id))
      .then(setEnrollmentRows)
      .catch(() => setStatsError(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myCourseIdsKey]);

  const ratings = myCourses.map(getAverageRating).filter((rating) => rating != null);
  const avgRating = ratings.length > 0 ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null;
  const totalSales = myCourses.reduce((sum, course) => sum + (enrollmentCounts[course.id] ?? 0), 0);
  const grossRevenue = myCourses.reduce((sum, course) => sum + (enrollmentCounts[course.id] ?? 0) * getEffectivePrice(course), 0);
  const netRevenue = Math.round(grossRevenue * (1 - PLATFORM_COMMISSION));
  const weekBuckets = getWeekBuckets(enrollmentRows);
  const maxWeekCount = Math.max(1, ...weekBuckets.map((bucket) => bucket.count));
  const maxSales = Math.max(1, ...myCourses.map((course) => enrollmentCounts[course.id] ?? 0));

  return (
    <>
      <PageHeader eyebrow={t('instructor.studioEyebrow')} title={t('instructor.overview')} description={t('instructor.manageDescription')} action={<Button onClick={() => navigate('/instructor/create')}>{t('common.createCourse')}</Button>} />
      <div className="stats-grid">
        <StatCard value={String(myCourses.length)} label={t('instructor.statCourses')} />
        <StatCard value={String(totalSales)} label={t('instructor.statSales')} />
        <StatCard value={`${netRevenue} TJS`} label={t('instructor.statNetRevenue')} />
        <StatCard value={avgRating != null ? String(avgRating) : '—'} label={t('instructor.statAvgRating')} />
      </div>
      {statsError && <p style={{ color: 'var(--muted)', fontSize: 13 }}>{t('instructor.statsUnavailable')}</p>}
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
          <thead><tr><th>{t('admin.courseColumn')}</th><th>{t('instructor.lessonsColumn')}</th><th>{t('instructor.statSales')}</th><th>{t('admin.ratingColumn')}</th><th>{t('instructor.priceColumn')}</th></tr></thead>
          <tbody>
            {myCourses.length === 0 ? (
              <tr><td colSpan={5}>{t('instructor.noCoursesCreated')}</td></tr>
            ) : myCourses.map((course) => (
              <tr key={course.id}>
                <td>{course.title}</td>
                <td>{getLessonCount(course)}</td>
                <td>{enrollmentCounts[course.id] ?? 0}</td>
                <td>{getAverageRating(course) ?? '—'}</td>
                <td>{course.discountPrice ?? course.price} TJS</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function CreateCoursePage() {
  const navigate = useNavigate();
  const { addCourse } = useApp((state) => ({ addCourse: state.addCourse }));
  const { t, translateCategory, translateLevel } = useLanguage();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(categories[1]);
  const [level, setLevel] = useState(levels[0]);
  const [price, setPrice] = useState('');
  const [discountPrice, setDiscountPrice] = useState('');
  const [description, setDescription] = useState('');
  const [sections, setSections] = useState([emptySection()]);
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

    const { data, error: invokeError } = await supabase.functions.invoke('create-bunny-upload', {
      body: { title: file.name },
    });
    if (invokeError) {
      updateVideoUploadState(lessonId, { uploading: false, error: 'Не удалось загрузить видео' });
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
        updateVideoUploadState(lessonId, { uploading: false, error: 'Не удалось загрузить видео' });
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

  const getCleanSections = () => sections
    .map((section) => ({
      ...section,
      lessons: section.lessons.filter((lesson) => lesson.title.trim()),
    }))
    .filter((section) => section.title.trim() && section.lessons.length > 0);

  const handleNext = () => {
    if (step === 0 && !title.trim()) { setError(t('instructor.errorTitleRequired')); return; }
    if (step === 1 && getCleanSections().length === 0) { setError(t('instructor.errorSectionRequired')); return; }
    if (step === 2 && (!price || Number(price) <= 0)) { setError(t('instructor.errorPriceRequired')); return; }
    setError('');
    setStep((value) => Math.min(value + 1, STEPS.length - 1));
  };

  const handleBack = () => {
    setError('');
    setStep((value) => Math.max(value - 1, 0));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!title.trim()) { setError(t('instructor.errorTitleRequired')); return; }
    if (!price || Number(price) <= 0) { setError(t('instructor.errorPriceRequired')); return; }
    const cleanSections = getCleanSections();
    if (cleanSections.length === 0) {
      setError(t('instructor.errorSectionRequired'));
      return;
    }
    setSubmitting(true);
    try {
      await addCourse({
        title: title.trim(),
        category,
        level,
        price: Number(price),
        discountPrice: discountPrice ? Number(discountPrice) : null,
        description: description.trim(),
        sections: cleanSections,
      });
      navigate('/instructor/courses');
    } catch (err) {
      setError(err.message ?? t('instructor.errorSaveFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow={t('instructor.studioEyebrow')} title={t('instructor.createCourseTitle')} description={t('instructor.createCourseDescription')} />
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
            <label>{t('instructor.descriptionLabel')}<textarea rows="4" value={description} onChange={(event) => setDescription(event.target.value)} /></label>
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
                        {videoUploads[lesson.id]?.uploading && <span>Загрузка… {videoUploads[lesson.id]?.progress ?? 0}%</span>}
                        {videoUploads[lesson.id] && !videoUploads[lesson.id].uploading && !videoUploads[lesson.id].error && lesson.videoUrl && (
                          <span>Готово</span>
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
                  <textarea
                    rows="2"
                    placeholder={t('instructor.lessonContentPlaceholder')}
                    value={lesson.content}
                    onChange={(event) => updateLesson(section.id, lesson.id, { content: event.target.value })}
                  />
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
            <label>{t('instructor.priceLabel')}<input required type="number" min="0" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
            <label>{t('instructor.discountPriceLabel')}<input type="number" min="0" value={discountPrice} onChange={(event) => setDiscountPrice(event.target.value)} /></label>
          </>
        )}

        {step === 3 && (
          <div className="quick-facts" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>
            <div><span>{t('instructor.courseNameLabel')}</span><strong>{title || '—'}</strong></div>
            <div><span>{t('instructor.categoryLabel')}</span><strong>{translateCategory(category)} · {translateLevel(level)}</strong></div>
            <div><span>{t('instructor.curriculumTitle')}</span><strong>{getCleanSections().length} · {totalLessonCount} {t('common.lessonsWord')}</strong></div>
            <div><span>{t('instructor.priceLabel')}</span><strong>{discountPrice || price || '—'} TJS</strong></div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
          {step > 0 ? <Button type="button" variant="secondary" onClick={handleBack}>{t('instructor.stepBack')}</Button> : <span />}
          {step < STEPS.length - 1 ? (
            <Button type="button" onClick={handleNext}>{t('instructor.stepNext')}</Button>
          ) : (
            <Button type="submit" disabled={submitting}>{submitting ? t('instructor.saving') : t('instructor.saveCourse')}</Button>
          )}
        </div>
      </form>
    </>
  );
}

export function InstructorCoursesPage() {
  const { courses, instructorCourseIds } = useApp((state) => ({
    courses: state.courses, instructorCourseIds: state.instructorCourseIds,
  }));
  const { t } = useLanguage();
  const myCourses = courses.filter((course) => instructorCourseIds.includes(course.id));

  return (
    <>
      <PageHeader eyebrow={t('instructor.studioEyebrow')} title={t('instructor.myCoursesTitle')} description={t('instructor.myCoursesDescription')} />
      {myCourses.length > 0 ? (
        <CourseGrid courses={myCourses} />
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

export function SimpleInstructorPage({ title, description }) {
  const { t } = useLanguage();
  return <><PageHeader eyebrow={t('instructor.studioEyebrow')} title={title} description={description} /><div className="panel empty-state"><h2>{title}</h2><p>{description}</p></div></>;
}
