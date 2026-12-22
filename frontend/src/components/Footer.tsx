import { Link } from 'react-router-dom';
import { Logo } from './Logo';
import { isPublicPortfolioDemoEnabled } from '../lib/demoMode';

export function Footer() {
  return (
    <footer className="w-full bg-surface border-t border-border">
      <div className="max-w-7xl mx-auto px-6 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 pb-10 border-b border-border">
          <div className="space-y-3">
            <Link to="/" className="inline-flex items-center gap-2.5">
              <Logo className="h-7 w-auto shrink-0" />
              <span className="text-sm font-bold tracking-tight text-text-main">
                NEXTGEN<span className="text-primary">-RECRUIT</span>
              </span>
            </Link>
            <p className="text-sm text-text-muted leading-relaxed max-w-xs">
              Structured hiring workflows connecting candidates, recruiters, and platform administrators in one workspace.
            </p>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-text-main mb-3">Portals</h4>
            <ul className="space-y-2.5 text-sm text-text-muted">
              <li>
                <Link
                  to={isPublicPortfolioDemoEnabled() ? '/__preview/applicant/dashboard' : '/applicant/dashboard'}
                  className="hover:text-text-main transition-colors"
                >
                  Applicant portal
                </Link>
              </li>
              <li>
                <Link
                  to={isPublicPortfolioDemoEnabled() ? '/__preview/recruiter/dashboard' : '/recruiter/dashboard'}
                  className="hover:text-text-main transition-colors"
                >
                  Recruiter portal
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-text-main mb-3">Access</h4>
            <ul className="space-y-2.5 text-sm text-text-muted">
              <li>
                <Link
                  to={isPublicPortfolioDemoEnabled() ? '/__preview' : '/login'}
                  className="hover:text-text-main transition-colors"
                >
                  {isPublicPortfolioDemoEnabled() ? 'Explore demo' : 'Get started'}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-text-main mb-3">Platform</h4>
            <ul className="space-y-2.5 text-sm text-text-muted">
              <li>
                <a href="#overview" className="hover:text-text-main transition-colors">
                  Overview
                </a>
              </li>
              <li>
                <a href="#workflow" className="hover:text-text-main transition-colors">
                  Workflow
                </a>
              </li>
              <li>
                <a href="#portals" className="hover:text-text-main transition-colors">
                  Role workspaces
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-text-muted">
          <p>© {new Date().getFullYear()} NEXTGEN-RECRUIT. All rights reserved.</p>
          <p>Enterprise recruitment and interview management platform.</p>
        </div>
      </div>
    </footer>
  );
}
