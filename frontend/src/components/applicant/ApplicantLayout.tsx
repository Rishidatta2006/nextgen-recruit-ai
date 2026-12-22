import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Briefcase,
  FileText,
  User,
  Video,
} from 'lucide-react';
import { PortalShell, PortalNavItem } from '../PortalShell';
import { useAuth } from '../../context/authContextValue';
import {
  getFirstName,
  getInitialsFromName,
  useApplicantData,
} from '../../context/applicantDataContextValue';

interface LayoutProps {
  basePath?: string;
  banner?: React.ReactNode;
  onSignOut?: () => void;
  children?: React.ReactNode;
}

function PageFallback() {
  return (
    <div className="py-16 flex items-center justify-center">
      <div
        className="w-6 h-6 rounded-full border-2 border-border border-t-primary animate-spin"
        aria-label="Loading view"
      />
    </div>
  );
}

// Statically gated preview modules — excluded completely from production bundles.
const PreviewApplicantBundle =
  (import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true') ||
  import.meta.env.VITE_PUBLIC_PORTFOLIO_DEMO === 'true'
    ? lazy(async () => {
        const [ctxMod, dashMod, jobsMod, appsMod, profMod, ivMod] = await Promise.all([
          import('../../context/ApplicantDataContext'),
          import('../../pages/applicant/Dashboard'),
          import('../../pages/applicant/Jobs'),
          import('../../pages/applicant/Applications'),
          import('../../pages/applicant/Profile'),
          import('../../pages/applicant/Interviews'),
        ]);
        return {
          default: function PreviewApplicantShell({
            basePath = '/__preview/applicant',
            banner,
            onSignOut,
          }: LayoutProps) {
            return (
              <ctxMod.ApplicantDataProvider>
                <PreviewShellInner
                  basePath={basePath}
                  banner={banner}
                  onSignOut={onSignOut}
                  Dashboard={dashMod.default}
                  Jobs={jobsMod.default}
                  Applications={appsMod.default}
                  Profile={profMod.default}
                  Interviews={ivMod.default}
                />
              </ctxMod.ApplicantDataProvider>
            );
          },
        };
      })
    : null;

function PreviewShellInner({
  basePath,
  banner,
  onSignOut,
  Dashboard,
  Jobs,
  Applications,
  Profile,
  Interviews,
}: {
  basePath: string;
  banner?: React.ReactNode;
  onSignOut?: () => void;
  Dashboard: React.ComponentType;
  Jobs: React.ComponentType;
  Applications: React.ComponentType;
  Profile: React.ComponentType;
  Interviews: React.ComponentType;
}) {
  const { profile } = useApplicantData();
  const navItems: PortalNavItem[] = [
    { label: 'Dashboard', path: `${basePath}/dashboard`, icon: LayoutDashboard },
    { label: 'Jobs', path: `${basePath}/jobs`, icon: Briefcase },
    { label: 'Applications', path: `${basePath}/applications`, icon: FileText },
    { label: 'Interviews', path: `${basePath}/interviews`, icon: Video },
    { label: 'Profile', path: `${basePath}/profile`, icon: User },
  ];

  return (
    <PortalShell
      portalName="Applicant Portal"
      userLabel={getFirstName(profile.name)}
      userInitials={getInitialsFromName(profile.name)}
      homePath={`${basePath}/dashboard`}
      navItems={navItems}
      banner={banner}
      onSignOut={onSignOut}
    >
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route index element={<Navigate to={`${basePath}/dashboard`} replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="jobs" element={<Jobs />} />
          <Route path="applications" element={<Applications />} />
          <Route path="profile" element={<Profile />} />
          <Route path="interviews" element={<Interviews />} />
          <Route path="*" element={<Navigate to={`${basePath}/dashboard`} replace />} />
        </Routes>
      </Suspense>
    </PortalShell>
  );
}

/**
 * Authenticated production Applicant Portal shell.
 * Never mounts synthetic preview fixtures; displays verified AuthProvider identity only.
 */
export function LiveApplicantLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const navItems: PortalNavItem[] = [
    { label: 'Dashboard', path: '/applicant/dashboard', icon: LayoutDashboard },
    { label: 'Jobs', path: '/applicant/jobs', icon: Briefcase },
    { label: 'Applications', path: '/applicant/applications', icon: FileText },
    { label: 'Interviews', path: '/applicant/interviews', icon: Video },
    { label: 'Profile', path: '/applicant/profile', icon: User },
  ];

  const isFeedbackRoute = /^\/applicant\/feedback\/[^/]+$/.test(location.pathname);
  const isExamRoute = /^\/applicant\/exam\/[^/]+$/.test(location.pathname);
  const isAiInterviewRoute = /^\/applicant\/ai-interview\/[^/]+$/.test(location.pathname);
  const isApplicationChildRoute = isFeedbackRoute || isExamRoute || isAiInterviewRoute;

  const headerTitle = isFeedbackRoute
    ? 'My Applications / Rejection feedback'
    : isExamRoute
    ? 'My Applications / Integrated assessment'
    : isAiInterviewRoute
    ? 'My Applications / AI interview'
    : undefined;

  const handleSignOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const displayName = user?.name || 'Applicant';

  return (
    <PortalShell
      portalName="Applicant Portal"
      userLabel={getFirstName(displayName)}
      userInitials={getInitialsFromName(displayName)}
      homePath="/applicant/dashboard"
      navItems={navItems}
      headerTitle={headerTitle}
      activePathOverride={isApplicationChildRoute ? '/applicant/applications' : undefined}
      onSignOut={handleSignOut}
    >
      <div key={user?.user_id ?? 'anon'}>{children}</div>
    </PortalShell>
  );
}

/**
 * Development preview entrypoint preserved for PreviewRoutes.tsx.
 * In production builds this returns null because PreviewApplicantBundle is statically null.
 */
export function ApplicantLayout(props: LayoutProps) {
  if (props.basePath?.startsWith('/__preview')) {
    if (!PreviewApplicantBundle) return null;
    return (
      <Suspense fallback={<PageFallback />}>
        <PreviewApplicantBundle {...props} />
      </Suspense>
    );
  }
  return <LiveApplicantLayout>{props.children}</LiveApplicantLayout>;
}
