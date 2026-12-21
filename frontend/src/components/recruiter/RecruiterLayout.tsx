import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Building,
  FilePlus2,
  Briefcase,
  Users,
  BarChart3,
} from 'lucide-react';
import { PortalShell, PortalNavItem } from '../PortalShell';
import { RecruiterDataProvider } from '../../context/RecruiterDataContext';

const Dashboard = lazy(() => import('../../pages/recruiter/Dashboard'));
const CompanyProfile = lazy(() => import('../../pages/recruiter/CompanyProfile'));
const PostJob = lazy(() => import('../../pages/recruiter/PostJob'));
const ManageJobs = lazy(() => import('../../pages/recruiter/ManageJobs'));
const Applicants = lazy(() => import('../../pages/recruiter/Applicants'));
const CandidatePerformance = lazy(() => import('../../pages/recruiter/CandidatePerformance'));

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

export function RecruiterLayout({ basePath = '/recruiter', banner, onSignOut }: LayoutProps) {
  const navItems: PortalNavItem[] = [
    { label: 'Dashboard', path: `${basePath}/dashboard`, icon: LayoutDashboard },
    { label: 'Applicants', path: `${basePath}/applicants`, icon: Users },
    { label: 'Manage Jobs', path: `${basePath}/jobs`, icon: Briefcase },
    { label: 'Post Job', path: `${basePath}/post-job`, icon: FilePlus2 },
    { label: 'Candidate Review', path: `${basePath}/candidate-performance`, icon: BarChart3 },
    { label: 'Company Profile', path: `${basePath}/profile`, icon: Building },
  ];

  return (
    <RecruiterDataProvider>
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
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="profile" element={<CompanyProfile />} />
            <Route path="post-job" element={<PostJob />} />
            <Route path="jobs" element={<ManageJobs />} />
            <Route path="applicants" element={<Applicants />} />
            <Route path="candidate-performance" element={<CandidatePerformance />} />
            <Route path="*" element={<Navigate to={`${basePath}/dashboard`} replace />} />
          </Routes>
        </Suspense>
      </PortalShell>
    </RecruiterDataProvider>
  );
}
