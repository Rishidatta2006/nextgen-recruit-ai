import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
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

const Dashboard = lazy(() => import('../../pages/admin/Dashboard'));
const RecruiterApprovals = lazy(() => import('../../pages/admin/RecruiterApprovals'));
const CurrentRecruiters = lazy(() => import('../../pages/admin/CurrentRecruiters'));
const JobApprovals = lazy(() => import('../../pages/admin/JobApprovals'));
const QuestionBank = lazy(() => import('../../pages/admin/QuestionBank'));
const UsersManagement = lazy(() => import('../../pages/admin/UsersManagement'));
const Analytics = lazy(() => import('../../pages/admin/Analytics'));
const CodingQuestions = lazy(() => import('../../pages/admin/CodingQuestions'));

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

export function AdminLayout({ basePath = '/admin', banner, onSignOut }: LayoutProps) {
  const navItems: PortalNavItem[] = [
    { label: 'Overview', path: `${basePath}/dashboard`, icon: LayoutDashboard },
    { label: 'Recruiter Approvals', path: `${basePath}/recruiter-approvals`, icon: CheckSquare },
    { label: 'Current Recruiters', path: `${basePath}/current-recruiters`, icon: Building },
    { label: 'Job Approvals', path: `${basePath}/job-approvals`, icon: FileCheck },
    { label: 'Question Bank', path: `${basePath}/question-bank`, icon: Database },
    { label: 'Coding Questions', path: `${basePath}/coding-questions`, icon: Code2 },
    { label: 'Users Management', path: `${basePath}/users-management`, icon: Users },
    { label: 'Analytics', path: `${basePath}/analytics`, icon: BarChart3 },
  ];

  return (
    <PortalShell
      portalName="Admin Portal"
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
          <Route path="recruiter-approvals" element={<RecruiterApprovals />} />
          <Route path="current-recruiters" element={<CurrentRecruiters />} />
          <Route path="job-approvals" element={<JobApprovals />} />
          <Route path="question-bank" element={<QuestionBank />} />
          <Route path="users-management" element={<UsersManagement />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="coding-questions" element={<CodingQuestions />} />
          <Route path="*" element={<Navigate to={`${basePath}/dashboard`} replace />} />
        </Routes>
      </Suspense>
    </PortalShell>
  );
}
