import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { ParticleBackground } from '../components/ParticleBackground';

type AccountRole = 'applicant' | 'recruiter';

const MIN_PASSWORD_LENGTH = 8;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface RegisterFieldErrors {
  fullName?: string;
  email?: string;
  company?: string;
  password?: string;
}

function getPasswordFeedback(password: string) {
  if (!password) {
    return {
      filled: 0,
      tone: 'bg-border',
      status: 'Minimum 8 characters required.',
      detail: 'Longer passphrases or mixed character types are recommended.',
    };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    const remaining = MIN_PASSWORD_LENGTH - password.length;
    return {
      filled: 1,
      tone: 'bg-danger',
      status: `${remaining} more character${remaining === 1 ? '' : 's'} required`,
      detail: 'Minimum 8 characters required.',
    };
  }

  const hasMixedCase = /[A-Z]/.test(password) && /[a-z]/.test(password);
  const hasDigitOrSymbol = /\d|[^A-Za-z0-9]/.test(password);

  if (password.length >= 12 || (hasMixedCase && hasDigitOrSymbol)) {
    return {
      filled: 3,
      tone: 'bg-success',
      status: 'Meets requirement (strong)',
      detail: 'Minimum 8 characters met.',
    };
  }

  return {
    filled: 2,
    tone: 'bg-warning',
    status: 'Meets minimum length',
    detail: 'Adding numbers, symbols, or extra length strengthens your password.',
  };
}

export default function Register() {
  const fullNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [role, setRole] = useState<AccountRole>('applicant');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const passwordFeedback = useMemo(() => getPasswordFeedback(password), [password]);

  const handleRoleChange = (nextRole: AccountRole) => {
    setRole(nextRole);
    if (nextRole === 'applicant' && fieldErrors.company) {
      setFieldErrors((prev) => ({ ...prev, company: undefined }));
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    setFormError(null);
    const nextErrors: RegisterFieldErrors = {};

    if (!fullName.trim()) {
      nextErrors.fullName = 'Enter your full name.';
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      nextErrors.email = 'Enter your email address.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }

    if (role === 'recruiter' && !company.trim()) {
      nextErrors.company = 'Enter your company name.';
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.fullName) {
        fullNameRef.current?.focus();
      } else if (nextErrors.email) {
        emailRef.current?.focus();
      } else if (nextErrors.company) {
        companyRef.current?.focus();
      } else if (nextErrors.password) {
        passwordRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    // Simulated registration success and redirect have been removed.
    // Real POST /auth/register integration is scheduled for Step 5.
    setFormError(
      'Account registration is not yet connected to the backend authentication API in this migration step (scheduled for Step 5).'
    );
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
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12 relative z-10">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-surface border border-border rounded-xl overflow-hidden">
          <div className="order-2 lg:order-1 lg:col-span-5 bg-surface-subtle/60 border-t lg:border-t-0 lg:border-r border-border p-6 sm:p-8 lg:p-10 flex flex-col justify-center gap-6">
            <div className="space-y-3">
              <h1 className="text-2xl font-bold tracking-tight text-text-main">
                Create an account
              </h1>
              <p className="text-sm text-text-muted leading-relaxed">
                Register as an applicant to manage applications, or as a recruiter to submit your company profile and coordinate hiring.
              </p>
            </div>
            <ul className="space-y-2.5 text-xs text-text-muted border-t border-border pt-5 leading-relaxed">
              <li>Applicants can upload resumes, apply to open roles, and review interview feedback.</li>
              <li>Recruiters can set up a company profile for review, publish approved roles, and evaluate applicants.</li>
              <li className="text-text-main/90">Administrator accounts are provisioned internally.</li>
            </ul>
          </div>

          <div className="order-1 lg:order-2 lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                <div className="space-y-2">
                  <span id="account-type-label" className="block text-sm font-medium text-text-main">
                    Account type
                  </span>
                  <div
                    role="radiogroup"
                    aria-labelledby="account-type-label"
                    className="grid grid-cols-2 gap-2.5"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={role === 'applicant'}
                      onClick={() => handleRoleChange('applicant')}
                      className={`h-10 px-3 rounded-lg text-sm font-medium border transition-colors cursor-pointer ${
                        role === 'applicant'
                          ? 'bg-primary text-primary-fg border-primary'
                          : 'bg-bg border-border text-text-main hover:bg-surface-hover hover:border-text-muted/40'
                      }`}
                    >
                      Applicant
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={role === 'recruiter'}
                      onClick={() => handleRoleChange('recruiter')}
                      className={`h-10 px-3 rounded-lg text-sm font-medium border transition-colors cursor-pointer ${
                        role === 'recruiter'
                          ? 'bg-primary text-primary-fg border-primary'
                          : 'bg-bg border-border text-text-main hover:bg-surface-hover hover:border-text-muted/40'
                      }`}
                    >
                      Recruiter
                    </button>
                  </div>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border border-danger/30 bg-danger/10 text-sm text-danger"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="reg-name" className="block text-sm font-medium text-text-main">
                    Full name
                  </label>
                  <input
                    ref={fullNameRef}
                    id="reg-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    aria-describedby={fieldErrors.fullName ? 'reg-name-error' : undefined}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.fullName) {
                        setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                      }
                    }}
                    placeholder="Alex Morgan"
                    className={`w-full h-11 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary transition-colors ${
                      fieldErrors.fullName ? 'border-danger' : 'border-border'
                    }`}
                  />
                  {fieldErrors.fullName && (
                    <p id="reg-name-error" role="alert" className="text-xs text-danger">
                      {fieldErrors.fullName}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-email" className="block text-sm font-medium text-text-main">
                    Email address
                  </label>
                  <input
                    ref={emailRef}
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? 'reg-email-error' : undefined}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (fieldErrors.email) {
                        setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                    placeholder="alex@company.com"
                    className={`w-full h-11 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary transition-colors ${
                      fieldErrors.email ? 'border-danger' : 'border-border'
                    }`}
                  />
                  {fieldErrors.email && (
                    <p id="reg-email-error" role="alert" className="text-xs text-danger">
                      {fieldErrors.email}
                    </p>
                  )}
                </div>

                {role === 'recruiter' && (
                  <div className="space-y-1.5">
                    <label htmlFor="reg-company" className="block text-sm font-medium text-text-main">
                      Company name
                    </label>
                    <input
                      ref={companyRef}
                      id="reg-company"
                      type="text"
                      autoComplete="organization"
                      required
                      value={company}
                      aria-invalid={Boolean(fieldErrors.company)}
                      aria-describedby={fieldErrors.company ? 'reg-company-error' : undefined}
                      onChange={(e) => {
                        setCompany(e.target.value);
                        if (fieldErrors.company) {
                          setFieldErrors((prev) => ({ ...prev, company: undefined }));
                        }
                      }}
                      placeholder="Northwind Engineering"
                      className={`w-full h-11 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary transition-colors ${
                        fieldErrors.company ? 'border-danger' : 'border-border'
                      }`}
                    />
                    {fieldErrors.company && (
                      <p id="reg-company-error" role="alert" className="text-xs text-danger">
                        {fieldErrors.company}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="reg-password" className="block text-sm font-medium text-text-main">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      ref={passwordRef}
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={password}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={
                        fieldErrors.password
                          ? 'reg-password-error reg-password-hint'
                          : 'reg-password-hint'
                      }
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (fieldErrors.password) {
                          setFieldErrors((prev) => ({ ...prev, password: undefined }));
                        }
                      }}
                      placeholder="Minimum 8 characters"
                      className={`w-full h-11 pl-3.5 pr-11 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary transition-colors ${
                        fieldErrors.password ? 'border-danger' : 'border-border'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-text-muted hover:text-text-main rounded-md transition-colors cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div id="reg-password-hint" className="space-y-1.5 pt-1" aria-live="polite">
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 grid grid-cols-3 gap-1" aria-hidden="true">
                        {[1, 2, 3].map((step) => (
                          <div
                            key={step}
                            className={`h-1 rounded-full transition-colors ${
                              passwordFeedback.filled >= step ? passwordFeedback.tone : 'bg-border'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-xs font-medium text-text-muted whitespace-nowrap">
                        {passwordFeedback.status}
                      </span>
                    </div>
                    {password && password.length >= MIN_PASSWORD_LENGTH && passwordFeedback.filled === 2 && (
                      <p className="text-xs text-text-muted">{passwordFeedback.detail}</p>
                    )}
                  </div>
                  {fieldErrors.password && (
                    <p id="reg-password-error" role="alert" className="text-xs text-danger">
                      {fieldErrors.password}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  className="w-full h-11 mt-1 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap"
                >
                  Create account
                </button>

                <p className="pt-2 text-center text-sm text-text-muted">
                  Already have an account?{' '}
                  <Link to="/login" className="font-medium text-primary hover:underline">
                    Sign in
                  </Link>
                </p>
              </form>
          </div>
        </div>
      </main>
    </div>
  );
}
