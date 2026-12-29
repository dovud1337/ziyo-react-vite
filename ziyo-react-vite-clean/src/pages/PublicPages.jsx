import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient.js';
import NotFoundPage from './NotFoundPage.jsx';
import CourseGrid from '../components/CourseGrid.jsx';
import PageHeader from '../components/PageHeader.jsx';
import Button from '../components/Button.jsx';
import SeoHead from '../components/SeoHead.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';

function getInstructors(courses) {
  const byName = new Map();
  courses.forEach((course) => {
    if (!byName.has(course.teacherId)) byName.set(course.teacherId, course);
  });
  return [...byName.values()];
}

export function InstructorsPage() {
  const { courses } = useApp((state) => ({ courses: state.courses }));
  const { t } = useLanguage();
  const instructors = getInstructors(courses);

  return (
    <>
      <SeoHead title={t('publicPages.instructorsTitle')} description={t('publicPages.instructorsDescription')} />
      <PageHeader eyebrow={t('publicPages.expertsEyebrow')} title={t('publicPages.instructorsTitle')} description={t('publicPages.instructorsDescription')} />
      {instructors.length === 0 ? (
        <div className="panel empty-state">
          <h2>{t('publicPages.noInstructorsTitle')}</h2>
          <p>{t('publicPages.noInstructorsDescription')}</p>
          <Link className="button button--primary" to="/instructor/create">{t('common.createCourse')}</Link>
        </div>
      ) : (
        <div className="people-grid">
          {instructors.map((course) => (
            <Link key={course.teacherId} to={`/instructors/${course.teacherId}`} className="person-card panel">
              <div className={`person-card__avatar preview--${course.tone}`}>{course.teacher[0]}</div>
              <h3>{course.teacher}</h3><p>{course.category}</p>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

export function InstructorProfilePage() {
  const { instructorId } = useParams();
  const { courses, coursesLoaded, user, subscribedInstructorIds, toggleSubscribe } = useApp((state) => ({
    courses: state.courses, coursesLoaded: state.coursesLoaded, user: state.user, subscribedInstructorIds: state.subscribedInstructorIds, toggleSubscribe: state.toggleSubscribe,
  }));
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const anchorCourse = courses.find((course) => course.teacherId === instructorId);

  if (!coursesLoaded) return <div className="panel empty-state">{t('common.loading')}</div>;

  if (!anchorCourse) {
    return (
      <div className="panel empty-state">
        <h2>{t('publicPages.instructorNotFoundTitle')}</h2>
        <Link className="button button--primary" to="/instructors">{t('publicPages.allInstructors')}</Link>
      </div>
    );
  }

  const id = anchorCourse.teacherId;
  const teacherCourses = courses.filter((course) => course.teacherId === id);
  const subscribed = subscribedInstructorIds.includes(id);
  const handleSubscribe = async () => {
    if (!user) { navigate('/login', { state: { from: `/instructors/${id}` } }); return; }
    setPending(true);
    setError('');
    try { await toggleSubscribe(id); }
    catch (err) { setError(err.message ?? t('auth.genericError')); }
    finally { setPending(false); }
  };

  return (
    <>
      <SeoHead title={anchorCourse.teacher} description={t('publicPages.coursesOnPlatform', { count: teacherCourses.length })} />
      <section className="profile-hero panel">
        <div className={`person-card__avatar preview--${anchorCourse.tone}`}>{anchorCourse.teacher[0]}</div>
        <div><span className="eyebrow">{t('publicPages.instructorEyebrow')}</span><h1>{anchorCourse.teacher}</h1><p>{t('publicPages.coursesOnPlatform', { count: teacherCourses.length })}</p></div>
        <Button disabled={pending} variant={subscribed ? 'secondary' : 'primary'} onClick={handleSubscribe}>{subscribed ? t('publicPages.subscribed') : t('publicPages.subscribe')}</Button>
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="section"><div className="section__header"><h2>{t('publicPages.instructorCoursesTitle')}</h2></div><CourseGrid courses={teacherCourses} /></section>
    </>
  );
}

export function MarketingPage({ title, description, cta, ctaTo = '/register' }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const features = [
    t('publicPages.feature1'), t('publicPages.feature2'), t('publicPages.feature3'),
    t('publicPages.feature4'), t('publicPages.feature5'), t('publicPages.feature6'),
  ];
  return (
    <>
      <SeoHead title={title} description={description} />
      <section className="marketing-hero panel"><span className="eyebrow">{t('publicPages.brandEyebrow')}</span><h1>{title}</h1><p>{description}</p><Button onClick={() => navigate(ctaTo)}>{cta ?? t('publicPages.defaultCta')}</Button></section>
      <section className="section"><div className="feature-grid">{features.map((item) => <div className="panel" key={item}><h3>{item}</h3><p>{t('publicPages.featureCardDescription')}</p></div>)}</div></section>
    </>
  );
}

export function BlogPage() {
  const { articleId } = useParams();
  const { t } = useLanguage();
  if (articleId && articleId !== 'study-plan') return <NotFoundPage />;
  const title = t(articleId ? 'operations.studyGuide' : 'publicPages.blogTitle');
  return (
    <>
      <SeoHead title={title} />
      <PageHeader eyebrow="NOOR" title={title} />
      <article className="panel">
        {articleId ? <>
          <p>{t('operations.studySteps')}</p>
          <Link to="/catalog">{t('common.goToCatalog')}</Link>
        </> : <h2><Link to="/blog/study-plan">{t('operations.studyGuide')}</Link></h2>}
      </article>
    </>
  );
}

export function HelpCenterPage() {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const items = [
    [t('platform.faq1Q'), t('platform.faq1A')],
    [t('platform.faq2Q'), t('platform.faq2A')],
    [t('platform.faq3Q'), t('platform.faq3A')],
    [t('platform.faq4Q'), t('platform.faq4A')],
  ].filter(([q, a]) => !query.trim() || `${q} ${a}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <>
      <SeoHead title={t('platform.helpTitle')} description={t('platform.helpDescription')} />
      <PageHeader
        eyebrow="NOOR"
        title={t('platform.helpTitle')}
        description={t('platform.helpDescription')}
        action={<Link className="button button--primary" to="/contact">{t('footer.supportLink')}</Link>}
      />
      <div className="admin-toolbar">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('platform.helpSearchPlaceholder')} aria-label={t('common.search')} />
      </div>
      {items.length === 0 ? (
        <div className="panel empty-state"><p>{t('catalog.nothingFound')}</p></div>
      ) : (
        <div className="faq-list">
          {items.map(([q, a]) => (
            <details key={q} open>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      )}
    </>
  );
}

export function ContactPage() {
  const { user, notify } = useApp((s) => ({ user: s.user, notify: s.notify }));
  const { t } = useLanguage();
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!name.trim() || !message.trim()) {
      setError(t('operations.required'));
      return;
    }
    setBusy(true);
    try {
      const result = await supabase.from('support_messages').insert({
        name: name.trim(), email: email.trim(), message: message.trim(),
      });
      if (result.error) throw result.error;
      setSent(true);
      setMessage('');
      notify(t('platform.contactSent'), 'success');
    } catch (err) {
      setError(err.message ?? t('auth.genericError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SeoHead title={t('pages.contactTitle')} description={t('pages.contactDescription')} />
      <PageHeader eyebrow="NOOR" title={t('pages.contactTitle')} description={t('pages.contactDescription')} />
      <div className="panel form">
        <h2 style={{ margin: 0 }}>{t('platform.contactFormTitle')}</h2>
        {sent ? (
          <p role="status">{t('platform.contactSent')}</p>
        ) : (
          <form className="form" onSubmit={handleSubmit}>
            <label>{t('auth.name')}<input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>{t('auth.email')}<input required maxLength={254} type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label>{t('platform.contactMessageLabel')}<textarea required maxLength={4000} rows="4" value={message} onChange={(e) => setMessage(e.target.value)} /></label>
            <div>{error && <p role="alert">{error}</p>}<Button type="submit" disabled={busy}>{t('platform.contactSendBtn')}</Button></div>
          </form>
        )}
      </div>
    </>
  );
}

export function LegalPage({ type }) {
  const { t } = useLanguage();
  const isPrivacy = type === 'privacy';
  const title = isPrivacy ? t('platform.privacyTitle') : t('platform.termsTitle');
  const body = isPrivacy ? t('platform.privacyBody') : t('platform.termsBody');
  return (
    <>
      <SeoHead title={title} description={body} />
      <PageHeader eyebrow="NOOR" title={title} />
      <div className="draft-banner" role="note">
        <strong>{t('platform.statusDraft')}:</strong> {t('platform.legalDraftNotice')}
      </div>
      <article className="panel">
        <p style={{ margin: 0, lineHeight: 1.7 }}>{body}</p>
      </article>
    </>
  );
}
