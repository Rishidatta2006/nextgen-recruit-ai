import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/authContextValue';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { ParticleBackground } from '../components/ParticleBackground';

interface ProtectedNoticeProps {
  area: string;
  stageLabel: string;
  description: string;
}

/**
 * Honest transitional screen shown on authenticated production portal routes
 * until backend integration for each portal completes in Steps 6–9.
 * Displays verified session identity only — never fabricated records.
 */
export default function ProtectedNotice({
  area,
  stageLabel,
  description,
}: ProtectedNoticeProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const params = useParams();
  const applicationId = params.applicationId;

  const handleSignOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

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
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <button
            type="button"
            onClick={handleSignOut}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-12 relative z-10">
        <div className="w-full max-w-xl bg-surface border border-border rounded-xl p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-text-main">
              {area}
            </h1>
            <p className="text-sm text-text-muted leading-relaxed">
              {description}
            </p>
            <p className="text-xs font-mono text-text-muted pt-1">
              Planned integration: {stageLabel}
              {applicationId ? ` · Application ID: ${applicationId}` : ''}
            </p>
          </div>
          {user && (
            <div className="rounded-lg border border-border bg-surface-subtle/60 px-4 py-3 text-sm space-y-0.5">
              <div className="text-text-main font-medium">{user.name}</div>
              <div className="text-xs text-text-muted">{user.email}</div>
              <div className="text-xs text-text-muted">Verified role: {user.role}</div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
            >
              Return home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
