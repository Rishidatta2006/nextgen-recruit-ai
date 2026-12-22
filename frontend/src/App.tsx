import React, { useEffect, useState, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { useAuth } from './context/authContextValue';
import { LoadingScreen } from './components/LoadingScreen';
import { Logo } from './components/Logo';
import { ThemeToggle } from './components/ThemeToggle';
import { ParticleBackground } from './components/ParticleBackground';
import { getRoleDashboardPath, getSafeReturnPath, isVisualPreviewLocation } from './lib/authRouting';
import { isPublicPortfolioDemoEnabled } from './lib/demoMode';
import { readStoredToken } from './services/api';
import type { AuthRole } from './types/auth';

const Home = lazy(() => import('./pages/Home'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const LiveApplicantLayout = lazy(() =>
  import('./components/applicant/ApplicantLayout').then((m) => ({
    default: m.LiveApplicantLayout,
  }))
);
const LiveApplicantDashboard = lazy(() =>
  import('./pages/applicant/Dashboard').then((m) => ({
    default: m.LiveApplicantDashboard,
  }))
);
const LiveApplicantProfile = lazy(() =>
  import('./pages/applicant/Profile').then((m) => ({
    default: m.LiveApplicantProfile,
  }))
);
const LiveApplicantJobs = lazy(() =>
  import('./pages/applicant/Jobs').then((m) => ({
    default: m.LiveApplicantJobs,
  }))
);
const LiveApplicantApplications = lazy(() =>
  import('./pages/applicant/Applications').then((m) => ({
    default: m.LiveApplicantApplications,
  }))
);
const LiveApplicantInterviews = lazy(() =>
  import('./pages/applicant/Interviews').then((m) => ({
    default: m.LiveApplicantInterviews,
  }))
);
const RejectionFeedback = lazy(() => import('./pages/applicant/RejectionFeedback'));
const LiveIntegratedAssessment = lazy(() =>
  import('./pages/applicant/IntegratedAssessment').then((m) => ({
    default: m.LiveIntegratedAssessment,
  }))
);
const LiveAiInterview = lazy(() =>
  import('./pages/applicant/AiInterview').then((m) => ({
    default: m.LiveAiInterview,
  }))
);
const LiveRecruiterLayout = lazy(() =>
  import('./components/recruiter/RecruiterLayout').then((m) => ({
    default: m.LiveRecruiterLayout,
  }))
);
const LiveRecruiterDashboard = lazy(() =>
  import('./pages/recruiter/Dashboard').then((m) => ({
    default: m.LiveRecruiterDashboard,
  }))
);
const LiveRecruiterCompanyProfile = lazy(() =>
  import('./pages/recruiter/CompanyProfile').then((m) => ({
    default: m.LiveRecruiterCompanyProfile,
  }))
);
const LiveRecruiterPostJob = lazy(() =>
  import('./pages/recruiter/PostJob').then((m) => ({
    default: m.LiveRecruiterPostJob,
  }))
);
const LiveRecruiterManageJobs = lazy(() =>
  import('./pages/recruiter/ManageJobs').then((m) => ({
    default: m.LiveRecruiterManageJobs,
  }))
);
const LiveRecruiterApplicants = lazy(() =>
  import('./pages/recruiter/Applicants').then((m) => ({
    default: m.LiveRecruiterApplicants,
  }))
);
const LiveRecruiterCandidatePerformance = lazy(() =>
  import('./pages/recruiter/CandidatePerformance').then((m) => ({
    default: m.LiveRecruiterCandidatePerformance,
  }))
);
const LiveAdminLayout = lazy(() =>
  import('./components/admin/AdminLayout').then((m) => ({
    default: m.LiveAdminLayout,
  }))
);
const LiveAdminDashboard = lazy(() =>
  import('./pages/admin/LiveDashboard').then((m) => ({
    default: m.LiveAdminDashboard,
  }))
);
const LiveAdminAnalytics = lazy(() =>
  import('./pages/admin/LiveAnalytics').then((m) => ({
    default: m.LiveAdminAnalytics,
  }))
);
const LiveRecruiterApprovals = lazy(() =>
  import('./pages/admin/LiveRecruiterApprovals').then((m) => ({
    default: m.LiveRecruiterApprovals,
  }))
);
const LiveCurrentRecruiters = lazy(() =>
  import('./pages/admin/LiveCurrentRecruiters').then((m) => ({
    default: m.LiveCurrentRecruiters,
  }))
);
const LiveJobApprovals = lazy(() =>
  import('./pages/admin/LiveJobApprovals').then((m) => ({
    default: m.LiveJobApprovals,
  }))
);
const LiveUsersManagement = lazy(() =>
  import('./pages/admin/LiveUsersManagement').then((m) => ({
    default: m.LiveUsersManagement,
  }))
);
const LiveQuestionBank = lazy(() =>
  import('./pages/admin/LiveQuestionBank').then((m) => ({
    default: m.LiveQuestionBank,
  }))
);
const LiveCodingQuestions = lazy(() =>
  import('./pages/admin/LiveCodingQuestions').then((m) => ({
    default: m.LiveCodingQuestions,
  }))
);

// Isolated preview routes (dev visual preview OR explicit Vercel public portfolio demo).
const PreviewRoutes =
  (import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true') ||
  isPublicPortfolioDemoEnabled()
    ? lazy(() => import('./preview/PreviewRoutes'))
    : null;

function RouteFallback() {
  return (
    <div className="min-h-screen bg-bg flex items-center justify-center">
      <div
        className="w-6 h-6 rounded-full border-2 border-border border-t-primary animate-spin"
        aria-label="Loading page"
      />
    </div>
  );
}

function SessionUnavailableView() {
  const { errorMessage, retrySessionVerification, logout } = useAuth();
  return (
    <div className="min-h-screen bg-bg text-text-main flex flex-col relative">
      <ParticleBackground />
      <header className="h-16 px-4 sm:px-6 border-b border-border bg-surface/95 backdrop-blur-sm flex items-center justify-between relative z-10">
        <div className="flex items-center gap-2.5 shrink-0">
          <Logo className="h-8 w-auto" />
          <span className="text-base font-bold tracking-tight text-text-main">
            NEXTGEN<span className="text-primary">-RECRUIT</span>
          </span>
        </div>
        <ThemeToggle />
      </header>
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-12 relative z-10">
        <div className="w-full max-w-lg bg-surface border border-border rounded-xl p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-text-main">
              Unable to verify session
            </h1>
            <p className="text-sm text-text-muted leading-relaxed">
              {errorMessage ||
                'The server could not be reached to confirm your session. Protected pages remain hidden until verification succeeds.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void retrySessionVerification()}
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              Retry verification
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

function RouteSessionSync() {
  const location = useLocation();
  const { syncRouteSession } = useAuth();

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      syncRouteSession(location.pathname);
    }, 0);
    return () => window.clearTimeout(timerId);
  }, [location.pathname, syncRouteSession]);

  return null;
}

function GuestOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, status, previewInitSkipped } = useAuth();
  const location = useLocation();

  if (
    status === 'initializing' ||
    (previewInitSkipped &&
      !isVisualPreviewLocation(location.pathname) &&
      Boolean(readStoredToken()))
  ) {
    return <LoadingScreen statusText="Verifying session" />;
  }
  if (status === 'unavailable') {
    return <SessionUnavailableView />;
  }
  if (status === 'authenticated' && user) {
    const rawState = location.state as { from?: unknown } | null;
    const dest = getSafeReturnPath(rawState?.from, user.role);
    return <Navigate to={dest} replace />;
  }
  return <>{children}</>;
}

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles: readonly AuthRole[];
}) {
  const { user, status, previewInitSkipped } = useAuth();
  const location = useLocation();

  if (
    status === 'initializing' ||
    (previewInitSkipped &&
      !isVisualPreviewLocation(location.pathname) &&
      Boolean(readStoredToken()))
  ) {
    return <LoadingScreen statusText="Verifying session" />;
  }

  if (status === 'unavailable') {
    return <SessionUnavailableView />;
  }

  if (status !== 'authenticated' || !user) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to="/login" state={{ from: returnTo }} replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={getRoleDashboardPath(user.role)} replace />;
  }

  return <>{children}</>;
}

function ScrollAndRoutes() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);

  if (isPublicPortfolioDemoEnabled()) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Home />} />
          {PreviewRoutes && <Route path="/__preview/*" element={<PreviewRoutes />} />}
          <Route path="/login" element={<Navigate to="/__preview" replace />} />
          <Route path="/register" element={<Navigate to="/__preview" replace />} />
          <Route path="/forgot-password" element={<Navigate to="/__preview" replace />} />
          <Route path="/applicant/*" element={<Navigate to="/__preview/applicant/dashboard" replace />} />
          <Route path="/recruiter/*" element={<Navigate to="/__preview/recruiter/dashboard" replace />} />
          <Route path="/admin/*" element={<Navigate to="/__preview/admin/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <>
      <RouteSessionSync />
      <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* ── Public routes ──────────────────────────────────────────────────── */}
        <Route path="/" element={<Home />} />
        <Route
          path="/login"
          element={
            <GuestOnlyRoute>
              <Login />
            </GuestOnlyRoute>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnlyRoute>
              <Register />
            </GuestOnlyRoute>
          }
        />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* ── Applicant portal routes (protected, live backend) ──────────────── */}
        <Route
          path="/applicant/dashboard"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <LiveApplicantDashboard />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/profile"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <LiveApplicantProfile />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/jobs"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <LiveApplicantJobs />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/applications"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <LiveApplicantApplications />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/interviews"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <LiveApplicantInterviews />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/feedback/:applicationId"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <RejectionFeedback />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />

        {/* Dynamic assessment routes (protected, live backend — default-disabled server-side) */}
        <Route
          path="/applicant/ai-interview/:applicationId"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <LiveAiInterview />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/exam/:applicationId"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <LiveApplicantLayout>
                <LiveIntegratedAssessment />
              </LiveApplicantLayout>
            </ProtectedRoute>
          }
        />

        {/* ── Recruiter portal routes (protected) ────────────────────────────── */}
        <Route
          path="/recruiter/dashboard"
          element={
            <ProtectedRoute allowedRoles={['recruiter']}>
              <LiveRecruiterLayout>
                <LiveRecruiterDashboard />
              </LiveRecruiterLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/recruiter/profile"
          element={
            <ProtectedRoute allowedRoles={['recruiter']}>
              <LiveRecruiterLayout>
                <LiveRecruiterCompanyProfile />
              </LiveRecruiterLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/recruiter/post-job"
          element={
            <ProtectedRoute allowedRoles={['recruiter']}>
              <LiveRecruiterLayout>
                <LiveRecruiterPostJob />
              </LiveRecruiterLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/recruiter/jobs"
          element={
            <ProtectedRoute allowedRoles={['recruiter']}>
              <LiveRecruiterLayout>
                <LiveRecruiterManageJobs />
              </LiveRecruiterLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/recruiter/applicants"
          element={
            <ProtectedRoute allowedRoles={['recruiter']}>
              <LiveRecruiterLayout>
                <LiveRecruiterApplicants />
              </LiveRecruiterLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/recruiter/candidate-performance"
          element={
            <ProtectedRoute allowedRoles={['recruiter']}>
              <LiveRecruiterLayout>
                <LiveRecruiterCandidatePerformance />
              </LiveRecruiterLayout>
            </ProtectedRoute>
          }
        />

        {/* ── Admin portal routes (protected; backend role = 'superadmin') ──── */}
        <Route
          path="/admin/dashboard"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveAdminDashboard />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/analytics"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveAdminAnalytics />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/recruiter-approvals"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveRecruiterApprovals />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/current-recruiters"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveCurrentRecruiters />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/job-approvals"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveJobApprovals />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users-management"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveUsersManagement />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/question-bank"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveQuestionBank />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/coding-questions"
          element={
            <ProtectedRoute allowedRoles={['superadmin']}>
              <LiveAdminLayout>
                <LiveCodingQuestions />
              </LiveAdminLayout>
            </ProtectedRoute>
          }
        />

        {/* ── Development-only visual preview (excluded from production) ─────── */}
        {PreviewRoutes && (
          <Route path="/__preview/*" element={<PreviewRoutes />} />
        )}

        {/* ── Catch-all fallback ─────────────────────────────────────────────── */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </>
  );
}

export default function App() {
  const { status } = useAuth();
  const isPreview =
    isPublicPortfolioDemoEnabled() || isVisualPreviewLocation(window.location.pathname);

  // Show the original LoadingScreen once on initial landing-page load / full refresh
  // in both normal and public portfolio builds while Home & fonts/assets finish loading.
  const [landingLoaderActive, setLandingLoaderActive] = useState<boolean>(
    () => window.location.pathname === '/'
  );

  useEffect(() => {
    if (!landingLoaderActive) return;

    let cancelled = false;
    let rafId = 0;

    const finish = () => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(() => {
        if (!cancelled) {
          setLandingLoaderActive(false);
        }
      });
    };

    const windowLoaded =
      document.readyState === 'complete'
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            window.addEventListener('load', () => resolve(), { once: true });
          });

    const fontsReady =
      typeof document.fonts?.ready?.then === 'function'
        ? document.fonts.ready.then(() => undefined, () => undefined)
        : Promise.resolve();

    const homeChunkReady = import('./pages/Home').then(
      () => undefined,
      () => undefined
    );

    // Fail-open cap ensures the loader can never stall indefinitely if an asset hangs.
    const safetyTimer = window.setTimeout(finish, 2500);

    Promise.all([windowLoaded, fontsReady, homeChunkReady]).then(finish);

    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [landingLoaderActive]);

  const showSessionLoader = !isPreview && status === 'initializing';

  return (
    <MotionConfig reducedMotion="user">
      {showSessionLoader ? (
        <LoadingScreen statusText="Verifying session" />
      ) : (
        <>
          <AnimatePresence>
            {landingLoaderActive && <LoadingScreen key="initial-landing-loader" />}
          </AnimatePresence>
          <BrowserRouter>
            <ScrollAndRoutes />
          </BrowserRouter>
        </>
      )}
    </MotionConfig>
  );
}
