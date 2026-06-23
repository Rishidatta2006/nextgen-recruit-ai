import React, { useContext } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthContext } from './context/AuthContext';
import Layout from './components/Layout';

import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';

// Applicant Pages
import ApplicantDashboard from './pages/applicant/ApplicantDashboard';
import ApplicantProfile from './pages/applicant/ApplicantProfile';
import JobsPage from './pages/applicant/JobsPage';
import ApplicationsPage from './pages/applicant/ApplicationsPage';
import InterviewsPage from './pages/applicant/InterviewsPage';
import AIInterviewPage from './pages/applicant/AIInterviewPage';
import IntegratedExamPage from './pages/applicant/IntegratedExamPage';
import RejectionFeedbackPage from './pages/applicant/RejectionFeedbackPage';

// Recruiter Pages
import RecruiterDashboard from './pages/recruiter/RecruiterDashboard';
import CompanyProfile from './pages/recruiter/CompanyProfile';
import PostJob from './pages/recruiter/PostJob';
import RecruiterJobs from './pages/recruiter/RecruiterJobs';
import ApplicantsPage from './pages/recruiter/ApplicantsPage';
import CandidatePerformance from './pages/recruiter/CandidatePerformance';

// Admin Pages
import AdminDashboard from './pages/admin/AdminDashboard';
import RecruiterApprovals from './pages/admin/RecruiterApprovals';
import CurrentRecruiters from './pages/admin/CurrentRecruiters';
import JobApprovals from './pages/admin/JobApprovals';
import QuestionBank from './pages/admin/QuestionBank';
import UsersManagement from './pages/admin/UsersManagement';
import PlatformAnalytics from './pages/admin/PlatformAnalytics';

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { user, loading } = useContext(AuthContext);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const dest = user.role === 'superadmin' ? '/admin/dashboard' : `/${user.role}/dashboard`;
    return <Navigate to={dest} replace />;
  }

  return children;
};

const RootRedirect = () => {
  const { user, loading } = useContext(AuthContext);
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'superadmin') return <Navigate to="/admin/dashboard" replace />;
  if (user.role === 'recruiter') return <Navigate to="/recruiter/dashboard" replace />;
  return <Navigate to="/applicant/dashboard" replace />;
};

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* ── Applicant ──────────────────────────────────────────────────────── */}
        <Route path="/applicant" element={<ProtectedRoute allowedRoles={['applicant']}><Layout /></ProtectedRoute>}>
          <Route path="dashboard"    element={<ApplicantDashboard />} />
          <Route path="profile"      element={<ApplicantProfile />} />
          <Route path="jobs"         element={<JobsPage />} />
          <Route path="applications" element={<ApplicationsPage />} />
          <Route path="interviews"   element={<InterviewsPage />} />
        </Route>

        {/* AI Interview — full-screen, outside main layout */}
        <Route
          path="/applicant/ai-interview/:applicationId"
          element={<ProtectedRoute allowedRoles={['applicant']}><AIInterviewPage /></ProtectedRoute>}
        />

        {/* Exam — full-screen, outside main layout */}
        <Route
          path="/applicant/exam/:applicationId"
          element={<ProtectedRoute allowedRoles={['applicant']}><IntegratedExamPage /></ProtectedRoute>}
        />

        {/* Rejection Feedback — full-screen, outside main layout */}
        <Route
          path="/applicant/feedback/:applicationId"
          element={<ProtectedRoute allowedRoles={['applicant']}><RejectionFeedbackPage /></ProtectedRoute>}
        />

        {/* ── Recruiter ──────────────────────────────────────────────────────── */}
        <Route path="/recruiter" element={<ProtectedRoute allowedRoles={['recruiter']}><Layout /></ProtectedRoute>}>
          <Route path="dashboard"             element={<RecruiterDashboard />} />
          <Route path="profile"               element={<CompanyProfile />} />
          <Route path="post-job"              element={<PostJob />} />
          <Route path="jobs"                  element={<RecruiterJobs />} />
          <Route path="applicants"            element={<ApplicantsPage />} />
          <Route path="candidate-performance" element={<CandidatePerformance />} />
        </Route>

        {/* ── Admin ──────────────────────────────────────────────────────────── */}
        <Route path="/admin" element={<ProtectedRoute allowedRoles={['superadmin']}><Layout /></ProtectedRoute>}>
          <Route path="dashboard"           element={<AdminDashboard />} />
          <Route path="recruiter-approvals" element={<RecruiterApprovals />} />
          <Route path="current-recruiters"  element={<CurrentRecruiters />} />
          <Route path="job-approvals"       element={<JobApprovals />} />
          <Route path="question-bank"       element={<QuestionBank />} />
          <Route path="users-management"    element={<UsersManagement />} />
          <Route path="analytics"           element={<PlatformAnalytics />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
