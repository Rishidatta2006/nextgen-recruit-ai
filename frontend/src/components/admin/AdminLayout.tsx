import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  CheckSquare,
  Building,
  FileCheck,
  Database,
  Users,
  BarChart3,
  Code2,
} from 'lucide-react';
import { PortalShell, PortalNavItem } from '../PortalShell';
import { useAuth } from '../../context/authContextValue';
import { getFirstName, getInitialsFromName } from '../../context/applicantDataContextValue';

interface LayoutProps {
  basePath?: string;
  banner?: React.ReactNode;
  onSignOut?: () => void;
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

function buildAdminNavItems(basePath: string): PortalNavItem[] {
  return [
    { label: 'Overview', path: `${basePath}/dashboard`, icon: LayoutDashboard },
    { label: 'Recruiter Approvals', path: `${basePath}/recruiter-approvals`, icon: CheckSquare },
    { label: 'Current Recruiters', path: `${basePath}/current-recruiters`, icon: Building },
    { label: 'Job Approvals', path: `${basePath}/job-approvals`, icon: FileCheck },
    { label: 'Question Bank', path: `${basePath}/question-bank`, icon: Database },
    { label: 'Coding Questions', path: `${basePath}/coding-questions`, icon: Code2 },
    { label: 'Users Management', path: `${basePath}/users-management`, icon: Users },
    { label: 'Analytics', path: `${basePath}/analytics`, icon: BarChart3 },
  ];
}

// Statically gated preview modules — excluded completely from production bundles.
const PreviewAdminBundle =
  (import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true') ||
  import.meta.env.VITE_PUBLIC_PORTFOLIO_DEMO === 'true'
    ? lazy(async () => {
        const [
          dashMod,
          recAppMod,
          curRecMod,
          jobAppMod,
          qBankMod,
          usersMod,
          analyticsMod,
          codingMod,
        ] = await Promise.all([
          import('../../pages/admin/Dashboard'),
          import('../../pages/admin/RecruiterApprovals'),
          import('../../pages/admin/CurrentRecruiters'),
          import('../../pages/admin/JobApprovals'),
          import('../../pages/admin/QuestionBank'),
          import('../../pages/admin/UsersManagement'),
          import('../../pages/admin/Analytics'),
          import('../../pages/admin/CodingQuestions'),
        ]);
        return {
          default: function PreviewAdminShell({
            basePath = '/__preview/admin',
            banner,
            onSignOut,
          }: LayoutProps) {
            return (
              <PortalShell
                portalName="Admin Portal"
                userLabel="Preview"
                userInitials="PR"
                homePath={`${basePath}/dashboard`}
                navItems={buildAdminNavItems(basePath)}
                banner={banner}
                onSignOut={onSignOut}
              >
                <Suspense fallback={<PageFallback />}>
                  <Routes>
                    <Route index element={<Navigate to={`${basePath}/dashboard`} replace />} />
                    <Route path="dashboard" element={<dashMod.default />} />
                    <Route path="recruiter-approvals" element={<recAppMod.default />} />
                    <Route path="current-recruiters" element={<curRecMod.default />} />
                    <Route path="job-approvals" element={<jobAppMod.default />} />
                    <Route path="question-bank" element={<qBankMod.default />} />
                    <Route path="users-management" element={<usersMod.default />} />
                    <Route path="analytics" element={<analyticsMod.default />} />
                    <Route path="coding-questions" element={<codingMod.default />} />
                    <Route path="*" element={<Navigate to={`${basePath}/dashboard`} replace />} />
                  </Routes>
                </Suspense>
              </PortalShell>
            );
          },
        };
      })
    : null;

/**
 * Authenticated production Admin Portal shell.
 * Never imports synthetic preview fixtures; displays verified AuthProvider identity only.
 */
export function LiveAdminLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <PortalShell
      portalName="Admin Portal"
      userLabel={getFirstName(user?.name || 'Admin')}
      userInitials={getInitialsFromName(user?.name || 'Admin')}
      homePath="/admin/dashboard"
      navItems={buildAdminNavItems('/admin')}
      onSignOut={handleSignOut}
    >
      {children}
    </PortalShell>
  );
}

/**
 * Development-only visual preview layout.
 * Returns null in production builds so preview fixtures are statically excluded.
 */
export function AdminLayout(props: LayoutProps) {
  if (!PreviewAdminBundle) {
    return null;
  }
  return (
    <Suspense fallback={<PageFallback />}>
      <PreviewAdminBundle {...props} />
    </Suspense>
  );
}
