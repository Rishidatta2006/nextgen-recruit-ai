import React, { useContext, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { AuthContext } from './context/authContext';
import { LoadingScreen } from './components/LoadingScreen';

const Home = lazy(() => import('./pages/Home'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ProtectedNotice = lazy(() => import('./pages/ProtectedNotice'));

// Isolated development-only preview routes (statically false in production builds).
const PreviewRoutes =
  import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true'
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

function getRoleDashboardPath(role?: string) {
  if (role === 'superadmin') return '/admin/dashboard';
  if (role === 'recruiter') return '/recruiter/dashboard';
  return '/applicant/dashboard';
}

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles: string[];
}) {
  const { user, loading } = useContext(AuthContext);

  if (loading) {
    return <LoadingScreen statusText="Verifying session" />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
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

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* ── Public routes ──────────────────────────────────────────────────── */}
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* ── Applicant portal routes (protected) ────────────────────────────── */}
        {[
          { path: '/applicant/dashboard', area: 'Applicant Dashboard' },
          { path: '/applicant/profile', area: 'Applicant Profile' },
          { path: '/applicant/jobs', area: 'Available Jobs' },
          { path: '/applicant/applications', area: 'My Applications' },
          { path: '/applicant/interviews', area: 'My Interviews' },
        ].map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={
              <ProtectedRoute allowedRoles={['applicant']}>
                <ProtectedNotice
                  area={route.area}
                  stageLabel="Step 6 — Applicant portal integration"
                  description="Your session is authenticated. Live applicant portal views are being connected to the FastAPI backend and are not displaying sample records here."
                />
              </ProtectedRoute>
            }
          />
        ))}

        {/* Preserved dynamic assessment & feedback routes (protected) */}
        <Route
          path="/applicant/ai-interview/:applicationId"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <ProtectedNotice
                area="AI Interview"
                stageLabel="Step 9 — Assessments and AI interviews"
                description="This route is preserved and protected. AI interview workflows will be connected after the dedicated assessment, privacy, consent, and accessibility review."
              />
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/exam/:applicationId"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <ProtectedNotice
                area="Integrated Assessment"
                stageLabel="Step 9 — Assessments and AI interviews"
                description="This route is preserved and protected. Exam and coding assessment workflows will be enabled during the dedicated assessment stage."
              />
            </ProtectedRoute>
          }
        />
        <Route
          path="/applicant/feedback/:applicationId"
          element={
            <ProtectedRoute allowedRoles={['applicant']}>
              <ProtectedNotice
                area="Application Feedback"
                stageLabel="Step 6 — Applicant portal integration"
                description="This route is preserved and protected. Application feedback will be wired to the backend endpoint in Step 6."
              />
            </ProtectedRoute>
          }
        />

        {/* ── Recruiter portal routes (protected) ────────────────────────────── */}
        {[
          { path: '/recruiter/dashboard', area: 'Recruiter Dashboard' },
          { path: '/recruiter/profile', area: 'Company Profile' },
          { path: '/recruiter/post-job', area: 'Post Job' },
          { path: '/recruiter/jobs', area: 'Manage Jobs' },
          { path: '/recruiter/applicants', area: 'Applicants' },
          { path: '/recruiter/candidate-performance', area: 'Candidate Performance' },
        ].map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={
              <ProtectedRoute allowedRoles={['recruiter']}>
                <ProtectedNotice
                  area={route.area}
                  stageLabel="Step 7 — Recruiter portal integration"
                  description="Your session is authenticated. Live recruiter portal views are being connected to the FastAPI backend and are not displaying sample records here."
                />
              </ProtectedRoute>
            }
          />
        ))}

        {/* ── Admin portal routes (protected; backend role = 'superadmin') ──── */}
        {[
          { path: '/admin/dashboard', area: 'Admin Dashboard' },
          { path: '/admin/recruiter-approvals', area: 'Recruiter Approvals' },
          { path: '/admin/current-recruiters', area: 'Current Recruiters' },
          { path: '/admin/job-approvals', area: 'Job Approvals' },
          { path: '/admin/question-bank', area: 'Question Bank' },
          { path: '/admin/coding-questions', area: 'Coding Questions' },
          { path: '/admin/users-management', area: 'Users Management' },
          { path: '/admin/analytics', area: 'Platform Analytics' },
        ].map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <ProtectedNotice
                  area={route.area}
                  stageLabel="Step 8 — Admin portal integration"
                  description="Your superadmin session is authenticated. Live administration views are being connected to the FastAPI backend and are not displaying sample records here."
                />
              </ProtectedRoute>
            }
          />
        ))}

        {/* ── Development-only visual preview (excluded from production) ─────── */}
        {PreviewRoutes && (
          <Route path="/__preview/*" element={<PreviewRoutes />} />
        )}

        {/* ── Catch-all fallback ─────────────────────────────────────────────── */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  const { loading } = useContext(AuthContext);

  return (
    <MotionConfig reducedMotion="user">
      {loading ? (
        <LoadingScreen statusText="Verifying session" />
      ) : (
        <BrowserRouter>
          <ScrollAndRoutes />
        </BrowserRouter>
      )}
    </MotionConfig>
  );
}
