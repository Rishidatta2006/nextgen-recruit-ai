import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Building,
  FilePlus2,
  Briefcase,
  Users,
  BarChart3,
} from 'lucide-react';
import { PortalShell, PortalNavItem } from '../PortalShell';
import { useAuth } from '../../context/authContextValue';
import { getFirstName, getInitialsFromName } from '../../context/applicantDataContextValue';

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
const PreviewRecruiterBundle =
  (import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true') ||
  import.meta.env.VITE_PUBLIC_PORTFOLIO_DEMO === 'true'
    ? lazy(async () => {
        const [ctxMod, dashMod, profMod, postMod, jobsMod, appsMod, perfMod] = await Promise.all([
          import('../../context/RecruiterDataContext'),
          import('../../pages/recruiter/Dashboard'),
          import('../../pages/recruiter/CompanyProfile'),
          import('../../pages/recruiter/PostJob'),
          import('../../pages/recruiter/ManageJobs'),
          import('../../pages/recruiter/Applicants'),
          import('../../pages/recruiter/CandidatePerformancePreview'),
        ]);
        return {
          default: function PreviewRecruiterShell({
            basePath = '/__preview/recruiter',
            banner,
            onSignOut,
          }: LayoutProps) {
            const navItems: PortalNavItem[] = [
              { label: 'Dashboard', path: `${basePath}/dashboard`, icon: LayoutDashboard },
              { label: 'Applicants', path: `${basePath}/applicants`, icon: Users },
              { label: 'Manage Jobs', path: `${basePath}/jobs`, icon: Briefcase },
              { label: 'Post Job', path: `${basePath}/post-job`, icon: FilePlus2 },
              { label: 'Candidate Review', path: `${basePath}/candidate-performance`, icon: BarChart3 },
              { label: 'Company Profile', path: `${basePath}/profile`, icon: Building },
            ];
            return (
              <ctxMod.RecruiterDataProvider>
                <PortalShell
                  portalName="Recruiter Portal"
                  userLabel="Preview"
                  userInitials="PR"
                  homePath={`${basePath}/dashboard`}
                  navItems={navItems}
                  banner={banner}
                  onSignOut={onSignOut}
                >
                  <Suspense fallback={<PageFallback />}>
                    <Routes>
                      <Route index element={<Navigate to={`${basePath}/dashboard`} replace />} />
                      <Route path="dashboard" element={<dashMod.default />} />
                      <Route path="profile" element={<profMod.default />} />
                      <Route path="post-job" element={<postMod.default />} />
                      <Route path="jobs" element={<jobsMod.default />} />
                      <Route path="applicants" element={<appsMod.default />} />
                      <Route path="candidate-performance" element={<perfMod.default />} />
                      <Route path="*" element={<Navigate to={`${basePath}/dashboard`} replace />} />
                    </Routes>
                  </Suspense>
                </PortalShell>
              </ctxMod.RecruiterDataProvider>
            );
          },
        };
      })
    : null;

/**
 * Authenticated production Recruiter Portal shell.
 * Never mounts synthetic preview fixtures; displays verified AuthProvider identity only.
 */
export function LiveRecruiterLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const navItems: PortalNavItem[] = [
    { label: 'Dashboard', path: '/recruiter/dashboard', icon: LayoutDashboard },
    { label: 'Applicants', path: '/recruiter/applicants', icon: Users },
    { label: 'Manage Jobs', path: '/recruiter/jobs', icon: Briefcase },
    { label: 'Post Job', path: '/recruiter/post-job', icon: FilePlus2 },
    { label: 'Candidate Review', path: '/recruiter/candidate-performance', icon: BarChart3 },
    { label: 'Company Profile', path: '/recruiter/profile', icon: Building },
  ];

  const handleSignOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const displayName = user?.name || 'Recruiter';

  return (
    <PortalShell
      portalName="Recruiter Portal"
      userLabel={getFirstName(displayName)}
      userInitials={getInitialsFromName(displayName)}
      homePath="/recruiter/dashboard"
      navItems={navItems}
      onSignOut={handleSignOut}
    >
      <div key={user?.user_id ?? 'anon'}>{children}</div>
    </PortalShell>
  );
}

/**
 * Development preview entrypoint preserved for PreviewRoutes.tsx.
 * In production builds this returns null because PreviewRecruiterBundle is statically null.
 */
export function RecruiterLayout(props: LayoutProps) {
  if (props.basePath?.startsWith('/__preview')) {
    if (!PreviewRecruiterBundle) return null;
    return (
      <Suspense fallback={<PageFallback />}>
        <PreviewRecruiterBundle {...props} />
      </Suspense>
    );
  }
  return <LiveRecruiterLayout>{props.children}</LiveRecruiterLayout>;
}
