import { useMemo, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient.js';
import { useRemoteRead } from '../hooks/useRemoteRead.js';
import PageHeader from '../components/PageHeader.jsx';
import StatCard from '../components/StatCard.jsx';
import Button from '../components/Button.jsx';
import StarRating from '../components/StarRating.jsx';
import CancelOrderButton from '../components/CancelOrderButton.jsx';
import { useCategories } from '../hooks/useCategories.js';
import ConfirmModal from '../components/ConfirmModal.jsx';
import { PageSkeleton } from '../components/Skeleton.jsx';
import { useApp } from '../store/appStore.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { getAverageRating, getLessonCount } from '../utils/courseHelpers.js';

const readCount = () => supabase.rpc('admin_enrollment_count');
const readUsers = () => supabase.rpc('admin_users');
const readCourses = () => supabase.rpc('admin_courses');
const readReviews = () => supabase.rpc('admin_reviews');
const readOrders = () => supabase.rpc('admin_orders');
const readReports = () => supabase.rpc('admin_reports');
const readAudit = () => supabase.rpc('admin_audit_logs');

function AdminNav() {
  const { t } = useLanguage();
  const links = [
    ['/admin', t('admin.overviewLink'), true],
    ['/admin/users', t('pages.adminUsersTitle'), false],
    ['/admin/courses', t('pages.adminCoursesTitle'), false],
    ['/admin/instructors', t('pages.adminInstructorsTitle'), false],
    ['/admin/categories', t('operations.categories'), false],
    ['/admin/support', t('operations.inbox'), false],
    ['/admin/orders', t('pages.adminOrdersTitle'), false],
    ['/admin/reviews', t('platform.adminReviewsTitle'), false],
    ['/admin/complaints', t('platform.adminComplaintsTitle'), false],
    ['/admin/reports', t('pages.adminReportsTitle'), false],
    ['/admin/audit', t('platform.adminAuditTitle'), false],
  ];
  return (
    <nav className="chips admin-nav-grid" aria-label={t('admin.adminPanel')}>
      {links.map(([to, label, end]) => (
        <NavLink key={to} to={to} end={end}>{label}</NavLink>
      ))}
    </nav>
  );
}

export function AdminDashboardPage() {
  const { courses, user } = useApp((state) => ({ courses: state.courses, user: state.user }));
  const { t, translateCategory } = useLanguage();
  const teacherCount = new Set(courses.map((course) => course.teacherId)).size;
  const totalLessons = courses.reduce((sum, course) => sum + getLessonCount(course), 0);
  const count = useRemoteRead(user?.id && `${user.id}/count`, readCount);

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('admin.platformOverview')} description={t('admin.keyMetrics')} />
      <AdminNav />
      {count.error && <p role="alert">{count.error.message} <Button variant="secondary" onClick={count.retry}>{t('common.retry')}</Button></p>}
      <div className="stats-grid">
        <StatCard value={String(courses.length)} label={t('admin.statCourses')} />
        <StatCard value={String(teacherCount)} label={t('admin.statInstructors')} />
        <StatCard value={String(totalLessons)} label={t('admin.statLessons')} />
        <StatCard value={String(count.data ?? '—')} label={t('admin.statEnrollments')} />
      </div>
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>{t('admin.courseColumn')}</th><th>{t('admin.authorColumn')}</th><th>{t('admin.categoryColumn')}</th><th>{t('admin.ratingColumn')}</th></tr></thead>
          <tbody>
            {courses.length === 0 ? (
              <tr><td colSpan={4}>{t('admin.noCoursesYet')}</td></tr>
            ) : courses.map((course) => (
              <tr key={course.id}>
                <td><Link to={`/courses/${course.id}`} style={{ fontWeight: 600 }}>{course.title}</Link></td>
                <td>{course.teacher}</td>
                <td>{translateCategory(course.category)}</td>
                <td>{getAverageRating(course) ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function AdminUsersPage() {
  const { user, notify } = useApp((s) => ({ user: s.user, notify: s.notify }));
  const { t, dateLocale } = useLanguage();
  const [query, setQuery] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const users = useRemoteRead(user?.id && `${user.id}/users`, readUsers);
  const rows = users.data ?? [];
  const filtered = rows.filter((row) => {
    if (!query.trim()) return true;
    const needle = query.trim().toLowerCase();
    return `${row.name} ${row.id}`.toLowerCase().includes(needle);
  });

  const handleConfirmBlock = async () => {
    if (!pendingAction) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_user_blocked', {
        p_user: pendingAction.id,
        p_blocked: !pendingAction.is_blocked,
      });
      if (error) throw error;
      setPendingAction(null);
      notify(t('platform.actionDone'), 'success');
      users.retry();
    } catch (err) {
      notify(err.message ?? t('auth.genericError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('pages.adminUsersTitle')} description={t('admin.manageSectionDescription', { title: t('pages.adminUsersTitle') })} />
      <AdminNav />
      <div className="admin-toolbar">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.searchPlaceholder')} aria-label={t('common.search')} />
      </div>
      {users.loading ? <PageSkeleton /> : users.error ? (
        <div className="panel" role="alert"><p>{users.error.message}</p><Button onClick={users.retry}>{t('common.retry')}</Button></div>
      ) : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('auth.name')}</th>
                <th>{t('profile.roleLabel')}</th>
                <th>{t('pages.adminCoursesTitle')}</th>
                <th>{t('admin.enrollmentsColumn')}</th>
                <th>{t('platform.statusLabel')}</th>
                <th>{t('admin.dateColumn')}</th>
                <th>{t('instructor.actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7}>{t('admin.noRecords')}</td></tr>
              ) : filtered.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>{Number(row.course_count) > 0 ? t('admin.roleAuthor') : t('admin.roleMember')}</td>
                  <td>{row.course_count}</td>
                  <td>{row.enrollment_count}</td>
                  <td>
                    <span className={`tag${row.is_blocked ? '' : ' tag--accent'}`}>
                      {row.is_blocked ? t('platform.blockedBadge') : t('platform.activeBadge')}
                    </span>
                  </td>
                  <td>{new Date(row.created_at).toLocaleDateString(dateLocale)}</td>
                  <td>
                    {row.id !== user?.id && (
                      <Button variant={row.is_blocked ? 'secondary' : 'danger'} onClick={() => setPendingAction(row)}>
                        {row.is_blocked ? t('platform.unblockBtn') : t('platform.blockBtn')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmModal
        open={Boolean(pendingAction)}
        danger={!pendingAction?.is_blocked}
        busy={busy}
        title={t('platform.confirmActionTitle')}
        description={pendingAction ? t(pendingAction.is_blocked ? 'platform.confirmUnblockUser' : 'platform.confirmBlockUser', { name: pendingAction.name }) : ''}
        onCancel={() => setPendingAction(null)}
        onConfirm={handleConfirmBlock}
      />
    </>
  );
}

export function AdminCoursesPage() {
  const { user, courses, refreshCourses, notify } = useApp((s) => ({
    user: s.user, courses: s.courses, refreshCourses: s.refreshCourses, notify: s.notify,
  }));
  const { t, translateCategory } = useLanguage();
  const [query, setQuery] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(null);
  const [busy, setBusy] = useState(false);
  const remote = useRemoteRead(user?.id && `${user.id}/admin-courses`, readCourses);
  const rows = remote.data ?? courses.map((c) => ({
    id: c.id, title: c.title, teacher_name: c.teacher, category: c.category,
    price: c.price, discount_price: c.discountPrice, status: c.status ?? 'published',
    lesson_count: getLessonCount(c), student_count: c.studentCount ?? 0, avg_rating: getAverageRating(c),
  }));

  const filtered = rows.filter((course) => {
    if (!query.trim()) return true;
    const needle = query.trim().toLowerCase();
    return `${course.title} ${course.teacher_name} ${course.category} ${course.status}`.toLowerCase().includes(needle);
  });

  const setCourseStatus = async (courseId, status) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_course_status', { p_course: courseId, p_status: status });
      if (error) throw error;
      setConfirmArchive(null);
      notify(t('platform.actionDone'), 'success');
      remote.retry();
      refreshCourses().catch(() => {});
    } catch (err) {
      notify(err.message ?? t('auth.genericError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('pages.adminCoursesTitle')} description={t('admin.manageSectionDescription', { title: t('pages.adminCoursesTitle') })} />
      <AdminNav />
      <div className="admin-toolbar">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.searchPlaceholder')} aria-label={t('common.search')} />
      </div>
      {remote.error ? <p className="panel" role="alert">{remote.error.message} <Button onClick={remote.retry}>{t('common.retry')}</Button></p> : remote.loading ? <PageSkeleton /> : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('admin.courseColumn')}</th>
                <th>{t('admin.authorColumn')}</th>
                <th>{t('admin.categoryColumn')}</th>
                <th>{t('platform.statusLabel')}</th>
                <th>{t('instructor.lessonsColumn')}</th>
                <th>{t('instructor.priceColumn')}</th>
                <th>{t('instructor.actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7}>{t('admin.noRecords')}</td></tr>
              ) : filtered.map((course) => (
                <tr key={course.id}>
                  <td><Link to={`/courses/${course.id}`} style={{ fontWeight: 600 }}>{course.title}</Link></td>
                  <td>{course.teacher_name}</td>
                  <td>{translateCategory(course.category)}</td>
                  <td>
                    <span className={`tag${course.status === 'published' ? ' tag--accent' : ''}`}>
                      {course.status === 'draft' ? t('platform.statusDraft') : course.status === 'archived' ? t('platform.statusArchived') : t('platform.statusPublished')}
                    </span>
                  </td>
                  <td>{course.lesson_count}</td>
                  <td>{course.discount_price ?? course.price} TJS</td>
                  <td>
                    <Link className="button button--secondary" to={`/admin/courses/${course.id}/edit`}>{t('instructor.editBtn')}</Link>
                    {course.status === 'published' ? (
                      <Button variant="danger" disabled={busy} onClick={() => setConfirmArchive(course)}>{t('platform.archiveBtn')}</Button>
                    ) : (
                      <Button variant="secondary" disabled={busy} onClick={() => setCourseStatus(course.id, 'published')}>{t('platform.publishBtn')}</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmModal
        open={Boolean(confirmArchive)}
        danger
        busy={busy}
        title={t('platform.confirmActionTitle')}
        description={confirmArchive ? t('platform.confirmArchiveCourse', { title: confirmArchive.title }) : ''}
        onCancel={() => setConfirmArchive(null)}
        onConfirm={() => confirmArchive && setCourseStatus(confirmArchive.id, 'archived')}
      />
    </>
  );
}

export function AdminInstructorsPage() {
  const { courses } = useApp((s) => ({ courses: s.courses }));
  const { t } = useLanguage();
  const [query, setQuery] = useState('');

  const instructors = useMemo(() => {
    const map = new Map();
    for (const course of courses) {
      const entry = map.get(course.teacherId) ?? { id: course.teacherId, name: course.teacher, courseCount: 0, lessons: 0, ratings: [] };
      entry.courseCount += 1;
      entry.lessons += getLessonCount(course);
      const rating = getAverageRating(course);
      if (rating != null) entry.ratings.push(rating);
      map.set(course.teacherId, entry);
    }
    return [...map.values()].map((item) => ({
      ...item,
      avgRating: item.ratings.length > 0 ? Math.round((item.ratings.reduce((a, b) => a + b, 0) / item.ratings.length) * 10) / 10 : null,
    }));
  }, [courses]);

  const filtered = instructors.filter((item) => !query.trim() || item.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('pages.adminInstructorsTitle')} description={t('admin.manageSectionDescription', { title: t('pages.adminInstructorsTitle') })} />
      <AdminNav />
      <div className="admin-toolbar">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.searchPlaceholder')} aria-label={t('common.search')} />
      </div>
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('auth.name')}</th>
              <th>{t('pages.adminCoursesTitle')}</th>
              <th>{t('instructor.lessonsColumn')}</th>
              <th>{t('admin.ratingColumn')}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={4}>{t('admin.noRecords')}</td></tr>
            ) : filtered.map((item) => (
              <tr key={item.id}>
                <td><Link to={`/instructors/${item.id}`} style={{ fontWeight: 600 }}>{item.name}</Link></td>
                <td>{item.courseCount}</td>
                <td>{item.lessons}</td>
                <td>{item.avgRating ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function AdminOrdersPage() {
  const { user } = useApp((s) => ({ user: s.user }));
  const { t, dateLocale } = useLanguage();
  const [query, setQuery] = useState('');
  const orders = useRemoteRead(user?.id && `${user.id}/orders`, readOrders);
  const rows = orders.data ?? [];
  const filtered = rows.filter((row) => {
    if (!query.trim()) return true;
    const needle = query.trim().toLowerCase();
    return `${row.id} ${row.buyer_name} ${row.status} ${row.method}`.toLowerCase().includes(needle);
  });

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('pages.adminOrdersTitle')} description={t('admin.manageSectionDescription', { title: t('pages.adminOrdersTitle') })} />
      <AdminNav />
      <div className="admin-toolbar">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.searchPlaceholder')} aria-label={t('common.search')} />
      </div>
      {orders.loading ? <PageSkeleton /> : orders.error ? (
        <div className="panel" role="alert"><p>{orders.error.message}</p><Button onClick={orders.retry}>{t('common.retry')}</Button></div>
      ) : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>{t('pages.adminOrdersColumns')[1]}</th>
                <th>{t('admin.itemsColumn')}</th>
                <th>{t('admin.methodColumn')}</th>
                <th>{t('pages.adminOrdersColumns')[2]}</th>
                <th>{t('pages.adminOrdersColumns')[3]}</th>
                <th>{t('admin.dateColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7}>{t('admin.noRecords')}</td></tr>
              ) : filtered.map((row) => (
                <tr key={row.id}>
                  <td><code>{row.id.slice(0, 8)}</code></td>
                  <td>{row.buyer_name}</td>
                  <td>{row.item_count}</td>
                  <td>{row.method}</td>
                  <td>{row.total} {row.currency}</td>
                  <td>
                    <span className={`tag${row.status === 'confirmed' ? ' tag--accent' : ''}`}>
                      {row.status === 'confirmed' ? t('admin.statusConfirmed') : row.status === 'cancelled' ? t('operations.cancelled') : t('admin.statusPending')}
                    </span>
                    {row.status === 'pending' && <CancelOrderButton orderId={row.id} onCancelled={orders.retry} />}
                  </td>
                  <td>{new Date(row.created_at).toLocaleDateString(dateLocale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function AdminReviewsPage() {
  const { user, notify } = useApp((s) => ({ user: s.user, notify: s.notify }));
  const { t, dateLocale } = useLanguage();
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const reviews = useRemoteRead(user?.id && `${user.id}/admin-reviews`, readReviews);
  const rows = reviews.data ?? [];

  const handleDelete = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_delete_review', { p_review: target.id });
      if (error) throw error;
      setTarget(null);
      notify(t('platform.actionDone'), 'success');
      reviews.retry();
    } catch (err) {
      notify(err.message ?? t('auth.genericError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('platform.adminReviewsTitle')} description={t('admin.manageSectionDescription', { title: t('platform.adminReviewsTitle') })} />
      <AdminNav />
      {reviews.loading ? <PageSkeleton /> : reviews.error ? (
        <div className="panel" role="alert"><p>{reviews.error.message}</p><Button onClick={reviews.retry}>{t('common.retry')}</Button></div>
      ) : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('admin.courseColumn')}</th>
                <th>{t('admin.authorColumn')}</th>
                <th>{t('admin.ratingColumn')}</th>
                <th>{t('course.yourReview')}</th>
                <th>{t('admin.dateColumn')}</th>
                <th>{t('instructor.actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={6}>{t('admin.noRecords')}</td></tr>
              ) : rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.course_title}</td>
                  <td>{row.author_name}</td>
                  <td><StarRating value={row.rating} /></td>
                  <td style={{ whiteSpace: 'normal', minWidth: 220 }}>{row.text}</td>
                  <td>{new Date(row.created_at).toLocaleDateString(dateLocale)}</td>
                  <td><Button variant="danger" onClick={() => setTarget(row)}>{t('platform.deleteBtn')}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmModal
        open={Boolean(target)}
        danger
        busy={busy}
        title={t('platform.confirmActionTitle')}
        description={target ? t('platform.confirmDeleteReview', { author: target.author_name }) : ''}
        onCancel={() => setTarget(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}

export function AdminComplaintsPage() {
  const { user, notify } = useApp((s) => ({ user: s.user, notify: s.notify }));
  const { t, dateLocale } = useLanguage();
  const [busyId, setBusyId] = useState(null);
  const reports = useRemoteRead(user?.id && `${user.id}/admin-reports`, readReports);
  const rows = reports.data ?? [];

  const handleResolve = async (id, status) => {
    setBusyId(id);
    try {
      const { error } = await supabase.rpc('admin_resolve_report', { p_report: id, p_status: status });
      if (error) throw error;
      notify(t('platform.actionDone'), 'success');
      reports.retry();
    } catch (err) {
      notify(err.message ?? t('auth.genericError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('platform.adminComplaintsTitle')} description={t('admin.manageSectionDescription', { title: t('platform.adminComplaintsTitle') })} />
      <AdminNav />
      {reports.loading ? <PageSkeleton /> : reports.error ? (
        <div className="panel" role="alert"><p>{reports.error.message}</p><Button onClick={reports.retry}>{t('common.retry')}</Button></div>
      ) : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>{t('auth.name')}</th>
                <th>{t('admin.courseColumn')}</th>
                <th>{t('course.yourReview')}</th>
                <th>{t('platform.statusLabel')}</th>
                <th>{t('admin.dateColumn')}</th>
                <th>{t('instructor.actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={7}>{t('admin.noRecords')}</td></tr>
              ) : rows.map((row) => (
                <tr key={row.id}>
                  <td>#{row.id}</td>
                  <td>{row.reporter_name}</td>
                  <td>{row.target_type} #{row.target_id}</td>
                  <td style={{ whiteSpace: 'normal', minWidth: 200 }}>{row.reason}</td>
                  <td>
                    <span className={`tag${row.status === 'open' ? '' : ' tag--accent'}`}>
                      {row.status === 'resolved' ? t('platform.statusResolved') : row.status === 'dismissed' ? t('platform.statusDismissed') : t('platform.statusOpen')}
                    </span>
                  </td>
                  <td>{new Date(row.created_at).toLocaleDateString(dateLocale)}</td>
                  <td>
                    {row.status === 'open' && (
                      <div className="inline-actions">
                        <Button variant="secondary" disabled={busyId === row.id} onClick={() => handleResolve(row.id, 'resolved')}>{t('platform.resolveBtn')}</Button>
                        <Button variant="secondary" disabled={busyId === row.id} onClick={() => handleResolve(row.id, 'dismissed')}>{t('platform.dismissBtn')}</Button>
                      </div>
                    )}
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

export function AdminAuditPage() {
  const { user } = useApp((s) => ({ user: s.user }));
  const { t, dateLocale } = useLanguage();
  const audit = useRemoteRead(user?.id && `${user.id}/admin-audit`, readAudit);
  const rows = audit.data ?? [];

  return (
    <>
      <PageHeader eyebrow={t('admin.adminPanel')} title={t('platform.adminAuditTitle')} description={t('admin.manageSectionDescription', { title: t('platform.adminAuditTitle') })} />
      <AdminNav />
      {audit.loading ? <PageSkeleton /> : audit.error ? (
        <div className="panel" role="alert"><p>{audit.error.message}</p><Button onClick={audit.retry}>{t('common.retry')}</Button></div>
      ) : (
        <div className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>{t('auth.name')}</th>
                <th>{t('instructor.actionsColumn')}</th>
                <th>Target</th>
                <th>{t('admin.dateColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={5}>{t('admin.noRecords')}</td></tr>
              ) : rows.map((row) => (
                <tr key={row.id}>
                  <td>#{row.id}</td>
                  <td>{row.admin_name}</td>
                  <td><code>{row.action}</code></td>
                  <td>{row.target_type} #{row.target_id}</td>
                  <td>{new Date(row.created_at).toLocaleString(dateLocale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function AdminReportsPage() {
  const { user, courses, notify } = useApp((s) => ({ user: s.user, courses: s.courses, notify: s.notify }));
  const { t, translateCategory } = useLanguage();
  const orders = useRemoteRead(user?.id && `${user.id}/reports`, readOrders);
  const orderRows = orders.data ?? [];
  const confirmed = orderRows.filter((row) => row.status === 'confirmed');
  const pending = orderRows.filter((row) => row.status === 'pending');
  const totalRevenue = Number(confirmed.reduce((sum, row) => sum + Number(row.total), 0).toFixed(2));

  const byCategory = useMemo(() => {
    const map = new Map();
    for (const course of courses) {
      const entry = map.get(course.category) ?? { category: course.category, courses: 0, lessons: 0, ratings: [] };
      entry.courses += 1;
      entry.lessons += getLessonCount(course);
      const rating = getAverageRating(course);
      if (rating != null) entry.ratings.push(rating);
      map.set(course.category, entry);
    }
    return [...map.values()].map((item) => ({
      ...item,
      avgRating: item.ratings.length > 0 ? Math.round((item.ratings.reduce((a, b) => a + b, 0) / item.ratings.length) * 10) / 10 : '—',
    }));
  }, [courses]);

  const handleExportCsv = () => {
    const escape = (val) => `"${String(val).replaceAll('"', '""')}"`;
    const lines = [
      ['Category', 'Courses', 'Lessons', 'AvgRating'].join(','),
      ...byCategory.map((row) => [escape(row.category), row.courses, row.lessons, row.avgRating].join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'noor-platform-report.csv';
    link.click();
    URL.revokeObjectURL(url);
    notify(t('toast.reportExported'), 'success');
  };

  return (
    <>
      <PageHeader
        eyebrow={t('admin.adminPanel')}
        title={t('pages.adminReportsTitle')}
        description={t('admin.ordersSummary')}
        action={<Button variant="secondary" onClick={handleExportCsv}>{t('admin.exportCsv')}</Button>}
      />
      <AdminNav />
      {orders.error && <p role="alert">{orders.error.message} <Button variant="secondary" onClick={orders.retry}>{t('common.retry')}</Button></p>}
      <div className="stats-grid">
        <StatCard value={orders.loading || orders.error ? '—' : `${totalRevenue} TJS`} label={t('admin.totalRevenue')} />
        <StatCard value={orders.loading || orders.error ? '—' : String(confirmed.length)} label={t('admin.confirmedOrders')} />
        <StatCard value={orders.loading || orders.error ? '—' : String(pending.length)} label={t('admin.pendingOrders')} />
        <StatCard value={String(courses.length)} label={t('admin.statCourses')} />
      </div>
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('admin.categoryColumn')}</th>
              <th>{t('pages.adminCoursesTitle')}</th>
              <th>{t('instructor.lessonsColumn')}</th>
              <th>{t('admin.ratingColumn')}</th>
            </tr>
          </thead>
          <tbody>
            {byCategory.length === 0 ? (
              <tr><td colSpan={4}>{t('admin.noCoursesYet')}</td></tr>
            ) : byCategory.map((row) => (
              <tr key={row.category}>
                <td>{translateCategory(row.category)}</td>
                <td>{row.courses}</td>
                <td>{row.lessons}</td>
                <td>{row.avgRating}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const emptyCategory = { name: '', label_tg: '', label_en: '' };

export function AdminCategoriesPage() {
  const { t } = useLanguage();
  const directory = useCategories();
  const [form, setForm] = useState(emptyCategory);
  const [original, setOriginal] = useState(null);
  const [remove, setRemove] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { refreshCourses } = useApp((s) => ({ refreshCourses: s.refreshCourses }));
  const reset = () => { setOriginal(null); setForm(emptyCategory); };

  async function save(event) {
    event?.preventDefault();
    setError('');
    setBusy(true);
    try {
      const table = supabase.from('course_categories');
      const values = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]));
      if (!remove && (Object.values(values).some((value) => !value) || values.name === 'Все')) {
        setError(t('operations.required'));
        return;
      }
      const query = remove ? table.delete().eq('name', remove)
        : original ? table.update(values).eq('name', original) : table.insert(values);
      const result = await query.select('name').single();
      if (result.error) throw result.error;
      setRemove(null);
      reset();
      directory.retry();
      if (original) await refreshCourses();
    } catch (err) {
      setRemove(null);
      setError(err.code === '23503' ? t('operations.categoryInUse') : err.message ?? t('auth.genericError'));
    } finally {
      setBusy(false);
    }
  }
  return <>
    <PageHeader eyebrow={t('admin.adminPanel')} title={t('operations.categories')} />
    <AdminNav />
    <form className="panel form" onSubmit={save}>
      {Object.entries({ name: 'Русский', label_tg: 'Тоҷикӣ', label_en: 'English' }).map(([field, label]) => (
        <label key={field}>{label}<input required maxLength={100} value={form[field]}
          onChange={(e) => setForm({ ...form, [field]: e.target.value })} /></label>
      ))}
      <div className="inline-actions">
        <Button type="submit" disabled={busy}>{t(original ? 'common.save' : 'operations.addCategory')}</Button>
        {original && <Button variant="secondary" onClick={reset}>{t('common.cancel')}</Button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
    {directory.loading ? <PageSkeleton /> : directory.error ?
      <p role="alert">{directory.error.message} <Button onClick={directory.retry}>{t('common.retry')}</Button></p> :
      <div className="panel table-wrap"><table><thead><tr>
        <th>Русский</th><th>Тоҷикӣ</th><th>English</th><th>{t('instructor.actionsColumn')}</th>
      </tr></thead><tbody>{directory.data.map((row) => <tr key={row.name}>
        <td>{row.name}</td><td>{row.label_tg}</td><td>{row.label_en}</td><td>
          <Button variant="secondary" disabled={busy} onClick={() => {setOriginal(row.name); setForm(row); setError('');}}>{t('instructor.editBtn')}</Button>
          <Button variant="danger" disabled={busy} onClick={() => setRemove(row.name)}>{t('platform.deleteBtn')}</Button>
        </td></tr>)}</tbody></table></div>}
    <ConfirmModal open={Boolean(remove)} danger busy={busy} title={t('operations.removeCategory')} description={remove}
      onCancel={() => setRemove(null)} onConfirm={() => save()} />
  </>;
}

const readSupport = () => supabase.from('support_messages').select('id,name,email,message,created_at').order('created_at', { ascending: false });
export function AdminSupportPage() {
  const { t, dateLocale } = useLanguage();
  const user = useApp((s) => s.user);
  const messages = useRemoteRead(user?.id && user.id + '/support', readSupport);
  return <>
    <PageHeader eyebrow={t('admin.adminPanel')} title={t('operations.inbox')} />
    <AdminNav />
    {messages.loading ? <PageSkeleton /> : messages.error ?
      <p role="alert">{messages.error.message} <Button onClick={messages.retry}>{t('common.retry')}</Button></p> :
      messages.data?.length ? messages.data.map((row) => <article className="panel" key={row.id}>
        <h2>{row.name}</h2>
        <p>{row.email} · {new Date(row.created_at).toLocaleString(dateLocale)}</p>
        <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.message}</p>
      </article>) : <p className="panel">{t('admin.noRecords')}</p>}
  </>;
}
