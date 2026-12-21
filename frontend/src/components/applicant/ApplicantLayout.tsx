import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Briefcase,
  FileText,
  User,
  Video,
} from 'lucide-react';
import { PortalShell, PortalNavItem } from '../PortalShell';
import {
  ApplicantDataProvider,
  getFirstName,
  getInitialsFromName,
  useApplicantData,
} from '../../context/ApplicantDataContext';

const Dashboard = lazy(() => import('../../pages/applicant/Dashboard'));
const Jobs = lazy(() => import('../../pages/applicant/Jobs'));
const Applications = lazy(() => import('../../pages/applicant/Applications'));
const Profile = lazy(() => import('../../pages/applicant/Profile'));
const Interviews = lazy(() => import('../../pages/applicant/Interviews'));

interface LayoutProps {
  basePath?: string;
  banner?: React.ReactNode;
  onSignOut?: () => void;
}

function PageFallback() {
  return (
    <div className="py-16 flex items-center justify-center">
      <div className="w-6 h-6 rounded-full border-2 border-border border-t-primary animate-spin" aria-label="Loading view" />
    </div>
  );
}

function ApplicantShell({ basePath = '/applicant', banner, onSignOut }: LayoutProps) {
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

export function ApplicantLayout(props: LayoutProps) {
  return (
    <ApplicantDataProvider>
      <ApplicantShell {...props} />
    </ApplicantDataProvider>
  );
}
