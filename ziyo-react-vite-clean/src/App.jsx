import { useApp } from './store/appStore.js';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import MainLayout from './layouts/MainLayout.jsx';
import { PageSkeleton } from './components/Skeleton.jsx';
import { useLanguage } from './context/LanguageContext.jsx';
import { supabase } from './lib/supabaseClient.js';
import { initAnalytics, trackPageView } from './lib/analytics.js';

const HomePage = lazy(() => import('./pages/HomePage.jsx'));
const CatalogPage = lazy(() => import('./pages/CatalogPage.jsx'));
const CoursePage = lazy(() => import('./pages/CoursePage.jsx'));
const AuthPage = lazy(() => import('./pages/AuthPages.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));

const InstructorsPage = lazy(() => import('./pages/PublicPages.jsx').then((m) => ({ default: m.InstructorsPage })));
const InstructorProfilePage = lazy(() => import('./pages/PublicPages.jsx').then((m) => ({ default: m.InstructorProfilePage })));
const MarketingPage = lazy(() => import('./pages/PublicPages.jsx').then((m) => ({ default: m.MarketingPage })));
const BlogPage = lazy(() => import('./pages/PublicPages.jsx').then((m) => ({ default: m.BlogPage })));
const HelpCenterPage = lazy(() => import('./pages/PublicPages.jsx').then((m) => ({ default: m.HelpCenterPage })));
const ContactPage = lazy(() => import('./pages/PublicPages.jsx').then((m) => ({ default: m.ContactPage })));
const LegalPage = lazy(() => import('./pages/PublicPages.jsx').then((m) => ({ default: m.LegalPage })));

const StudentDashboardPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.StudentDashboardPage })));
const MyCoursesPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.MyCoursesPage })));
const WishlistPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.WishlistPage })));
const LessonPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.LessonPage })));
const CertificatesPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.CertificatesPage })));
const StudentOrdersPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.StudentOrdersPage })));
const StudentProfilePage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.StudentProfilePage })));
const StudentSettingsPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.StudentSettingsPage })));
const StudentNotificationsPage = lazy(() => import('./pages/StudentPages.jsx').then((m) => ({ default: m.StudentNotificationsPage })));

const InstructorDashboardPage = lazy(() => import('./pages/InstructorPages.jsx').then((m) => ({ default: m.InstructorDashboardPage })));
const CreateCoursePage = lazy(() => import('./pages/InstructorPages.jsx').then((m) => ({ default: m.CreateCoursePage })));
const EditCoursePage = lazy(() => import('./pages/InstructorPages.jsx').then((m) => ({ default: m.EditCoursePage })));
const InstructorCoursesPage = lazy(() => import('./pages/InstructorPages.jsx').then((m) => ({ default: m.InstructorCoursesPage })));
const InstructorStudentsPage = lazy(() => import('./pages/InstructorPages.jsx').then((m) => ({ default: m.InstructorStudentsPage })));
const InstructorReviewsPage = lazy(() => import('./pages/InstructorPages.jsx').then((m) => ({ default: m.InstructorReviewsPage })));

const CartPage = lazy(() => import('./pages/CommercePages.jsx').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/CommercePages.jsx').then((m) => ({ default: m.CheckoutPage })));
const PaymentSuccessPage = lazy(() => import('./pages/CommercePages.jsx').then((m) => ({ default: m.PaymentSuccessPage })));

const AdminCategoriesPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminCategoriesPage })));
const AdminSupportPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminSupportPage })));
const AdminDashboardPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminDashboardPage })));
const AdminUsersPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminUsersPage })));
const AdminCoursesPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminCoursesPage })));
const AdminInstructorsPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminInstructorsPage })));
const AdminOrdersPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminOrdersPage })));
const AdminReviewsPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminReviewsPage })));
const AdminComplaintsPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminComplaintsPage })));
const AdminReportsPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminReportsPage })));
const AdminAuditPage = lazy(() => import('./pages/AdminPages.jsx').then((m) => ({ default: m.AdminAuditPage })));

function AccountRoute({ admin = false }) {
  const { user, loaded, error, retry } = useApp((s) => ({
    user: s.user, loaded: s.userDataLoaded, error: s.userDataError, retry: s.reloadUser,
  }));
  const { t } = useLanguage();
  const location = useLocation();
  if (!loaded) return <PageSkeleton />;
  if (error) return <p role="alert">{error} <button onClick={retry}>{t('common.retry')}</button></p>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (admin && !user.isAdmin) return <Navigate to="/student" replace />;
  return <Outlet />;
}

function AnalyticsTracker() {
  const location = useLocation();
  useEffect(() => {
    initAnalytics();
    trackPageView(location.pathname + location.search);
  }, [location.pathname, location.search]);
  return null;
}

export default function App() {
  const { t } = useLanguage();

  if (!supabase) return (
    <main className="auth-page"><div className="auth-card panel" role="alert">
      <h1>NOOR</h1><h2>{t('common.setupTitle')}</h2><p>{t('common.setupDescription')}</p>
    </div></main>
  );

  return (
    <>
      <AnalyticsTracker />
      <Suspense fallback={<PageSkeleton />}>
      <Routes>
        <Route element={<MainLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/search" element={<CatalogPage />} />
          <Route path="/category/:category" element={<CatalogPage />} />
          <Route path="/courses/:courseId" element={<CoursePage />} />
          <Route path="/instructors" element={<InstructorsPage />} />
          <Route path="/instructors/:instructorId" element={<InstructorProfilePage />} />
          <Route path="/about" element={<MarketingPage title={t('pages.aboutTitle')} description={t('pages.aboutDescription')} ctaTo="/register" />} />
          <Route path="/business" element={<MarketingPage title={t('pages.businessTitle')} description={t('pages.businessDescription')} cta={t('pages.businessCta')} ctaTo="/contact" />} />
          <Route path="/teach" element={<MarketingPage title={t('pages.teachTitle')} description={t('pages.teachDescription')} cta={t('pages.teachCta')} ctaTo="/instructor/create" />} />
          <Route path="/help" element={<HelpCenterPage />} />
          <Route path="/faq" element={<HelpCenterPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/privacy" element={<LegalPage type="privacy" />} />
          <Route path="/terms" element={<LegalPage type="terms" />} />
          <Route path="/blog" element={<BlogPage />} />
          <Route path="/blog/:articleId" element={<BlogPage />} />

          <Route path="/student" element={<StudentDashboardPage />} />
          <Route path="/student/courses" element={<MyCoursesPage />} />
          <Route path="/student/wishlist" element={<WishlistPage />} />
          <Route path="/student/orders" element={<StudentOrdersPage />} />
          <Route path="/student/certificates" element={<CertificatesPage />} />
          <Route path="/student/profile" element={<StudentProfilePage />} />
          <Route path="/student/settings" element={<StudentSettingsPage />} />
          <Route path="/student/notifications" element={<StudentNotificationsPage />} />
          <Route path="/student/lesson/:courseId/:lessonId" element={<LessonPage />} />

          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/payment-success" element={<PaymentSuccessPage />} />

          <Route element={<AccountRoute />}>
            <Route path="/instructor" element={<InstructorDashboardPage />} />
            <Route path="/instructor/create" element={<CreateCoursePage />} />
            <Route path="/instructor/courses" element={<InstructorCoursesPage />} />
            <Route path="/instructor/courses/:courseId/edit" element={<EditCoursePage />} />
            <Route path="/instructor/students" element={<InstructorStudentsPage />} />
            <Route path="/instructor/reviews" element={<InstructorReviewsPage />} />
          </Route>

          <Route element={<AccountRoute admin />}>
            <Route path="/admin" element={<AdminDashboardPage />} />
            <Route path="/admin/categories" element={<AdminCategoriesPage />} />
            <Route path="/admin/support" element={<AdminSupportPage />} />
            <Route path="/admin/users" element={<AdminUsersPage />} />
            <Route path="/admin/courses" element={<AdminCoursesPage />} />
            <Route path="/admin/courses/:courseId/edit" element={<EditCoursePage admin />} />
            <Route path="/admin/instructors" element={<AdminInstructorsPage />} />
            <Route path="/admin/orders" element={<AdminOrdersPage />} />
            <Route path="/admin/reviews" element={<AdminReviewsPage />} />
            <Route path="/admin/complaints" element={<AdminComplaintsPage />} />
            <Route path="/admin/reports" element={<AdminReportsPage />} />
            <Route path="/admin/audit" element={<AdminAuditPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/forgot-password" element={<AuthPage mode="forgot" />} />
        <Route path="/reset-password" element={<AuthPage mode="reset" />} />
      </Routes>
      </Suspense>
    </>
  );
}
