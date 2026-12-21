import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { ParticleBackground } from '../components/ParticleBackground';

export default function ForgotPassword() {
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

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-12 relative z-10">
        <div className="w-full max-w-lg bg-surface border border-border rounded-xl p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-text-main">
              Password recovery unavailable
            </h1>
            <p className="text-sm text-text-muted leading-relaxed">
              Self-service password reset is not yet available in this version of NEXTGEN-RECRUIT.
              No reset email will be sent from this page.
            </p>
            <p className="text-sm text-text-muted leading-relaxed">
              If you need help regaining access to your account, please contact platform support
              or your organization administrator.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              to="/login"
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
            >
              Back to sign in
            </Link>
            <Link
              to="/"
              className="inline-flex items-center justify-center h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              Return home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
