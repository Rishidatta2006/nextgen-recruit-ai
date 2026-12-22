import React from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ApplicantLayout } from '../components/applicant/ApplicantLayout';
import { RecruiterLayout } from '../components/recruiter/RecruiterLayout';
import { AdminLayout } from '../components/admin/AdminLayout';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { ParticleBackground } from '../components/ParticleBackground';
import { isPublicPortfolioDemoEnabled } from '../lib/demoMode';

const PREVIEW_PREFIXES = ['/applicant/', '/recruiter/', '/admin/'];

function PreviewBanner() {
  const isPortfolioDemo = isPublicPortfolioDemoEnabled();
  return (
    <div
      role="status"
      className="mb-6 rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs text-text-main flex flex-wrap items-center justify-between gap-3"
    >
      <span>
        {isPortfolioDemo ? (
          <>
            <strong>Public Portfolio Demo (Synthetic Data):</strong> Interactive UI demonstration
            with synthetic sample records. Read-only mode — no live backend, personal data collection,
            authentication, or real database mutations.
          </>
        ) : (
          <>
            <strong>Development visual preview only:</strong> Displaying synthetic sample records.
            This route is unauthenticated, excluded from production builds, and does not call backend APIs.
          </>
        )}
      </span>
      <Link
        to="/__preview"
        className="font-medium text-primary hover:underline whitespace-nowrap shrink-0"
      >
        Switch preview
      </Link>
    </div>
  );
}

function PreviewIndex() {
  const portals = [
    {
      title: 'Applicant preview',
      description: 'Visual layout preview for dashboard, jobs, applications, interviews, and profile.',
      to: '/__preview/applicant/dashboard',
    },
    {
      title: 'Recruiter preview',
      description: 'Visual layout preview for dashboard, applicants, job management, post job, and review.',
      to: '/__preview/recruiter/dashboard',
    },
    {
      title: 'Admin preview',
      description: 'Visual layout preview for overview, approvals, question banks, users, and analytics.',
      to: '/__preview/admin/dashboard',
    },
  ];

  return (
    <div className="min-h-screen bg-bg text-text-main flex flex-col relative">
      <ParticleBackground />
      <header className="h-16 px-4 sm:px-6 border-b border-border bg-surface/95 backdrop-blur-sm flex items-center justify-between relative z-10">
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
          <Logo className="h-8 w-auto" />
          <span className="text-base font-bold tracking-tight text-text-main">
            NEXTGEN<span className="text-primary">-RECRUIT</span>
          </span>
        </Link>
        <ThemeToggle />
      </header>
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-12 relative z-10">
        <PreviewBanner />
        <h1 className="text-2xl font-bold tracking-tight text-text-main">
          {isPublicPortfolioDemoEnabled() ? 'Interactive Portfolio Demo' : 'Development Visual Preview'}
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          {isPublicPortfolioDemoEnabled()
            ? 'Explore all three role-based portals with synthetic sample data. No live backend or account sign-in required.'
            : 'Choose a workspace layout to inspect with synthetic data. Production routes remain strictly protected.'}
        </p>
        <div className="mt-8 border-t border-border divide-y divide-border">
          {portals.map((item) => (
            <div key={item.to} className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-text-main">{item.title}</h2>
                <p className="mt-1 text-sm text-text-muted">{item.description}</p>
              </div>
              <Link
                to={item.to}
                className="inline-flex items-center justify-center h-10 px-4 text-sm font-medium rounded-lg bg-primary text-primary-fg hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0 w-fit"
              >
                Open preview
              </Link>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

/**
 * Isolated preview / portfolio-demo router mounted ONLY when
 * `(import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true')`
 * or `import.meta.env.VITE_PUBLIC_PORTFOLIO_DEMO === 'true'`.
 * Never reads/writes AuthContext or calls backend mutation endpoints.
 */
export default function PreviewRoutes() {
  const navigate = useNavigate();

  const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    if (!href) return;

    if (PREVIEW_PREFIXES.some((prefix) => href.startsWith(prefix))) {
      event.preventDefault();
      event.stopPropagation();
      navigate(`/__preview${href}`);
    }
  };

  const exitPreview = () => navigate('/');

  return (
    <div onClickCapture={handleClickCapture}>
      <Routes>
        <Route index element={<PreviewIndex />} />
        <Route
          path="applicant/*"
          element={
            <ApplicantLayout
              basePath="/__preview/applicant"
              banner={<PreviewBanner />}
              onSignOut={exitPreview}
            />
          }
        />
        <Route
          path="recruiter/*"
          element={
            <RecruiterLayout
              basePath="/__preview/recruiter"
              banner={<PreviewBanner />}
              onSignOut={exitPreview}
            />
          }
        />
        <Route
          path="admin/*"
          element={
            <AdminLayout
              basePath="/__preview/admin"
              banner={<PreviewBanner />}
              onSignOut={exitPreview}
            />
          }
        />
        <Route path="*" element={<Navigate to="/__preview" replace />} />
      </Routes>
    </div>
  );
}
