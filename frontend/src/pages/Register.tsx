import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { ParticleBackground } from '../components/ParticleBackground';
import { useAuth } from '../context/authContextValue';
import { normalizeApiError } from '../services/apiErrors';
import type { PublicRegisterRole } from '../types/auth';

const MIN_PASSWORD_LENGTH = 8;
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 100;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface RegisterFieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
}

function validatePasswordRules(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter.';
  }
  if (!/\d/.test(password)) {
    return 'Password must contain at least one digit.';
  }
  return null;
}

function getPasswordFeedback(password: string) {
  if (!password) {
    return {
      filled: 0,
      tone: 'bg-border',
      status: 'Minimum 8 characters required.',
      detail: 'Must include uppercase, lowercase, and a digit.',
    };
  }

  const ruleError = validatePasswordRules(password);
  if (ruleError) {
    const metCount =
      Number(password.length >= MIN_PASSWORD_LENGTH) +
      Number(/[A-Z]/.test(password)) +
      Number(/[a-z]/.test(password)) +
      Number(/\d/.test(password));
    return {
      filled: metCount >= 3 ? 2 : 1,
      tone: metCount >= 3 ? 'bg-warning' : 'bg-danger',
      status: ruleError,
      detail: 'Must include uppercase, lowercase, and a digit.',
    };
  }

  return {
    filled: 3,
    tone: 'bg-success',
    status: 'Meets all requirements',
    detail: 'Uppercase, lowercase, digit, and minimum length met.',
  };
}

export default function Register() {
  const { register } = useAuth();
  const fullNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const [role, setRole] = useState<PublicRegisterRole>('applicant');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdRole, setCreatedRole] = useState<PublicRegisterRole | null>(null);

  const passwordFeedback = useMemo(() => getPasswordFeedback(password), [password]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setFormError(null);
    const nextErrors: RegisterFieldErrors = {};

    const trimmedName = fullName.trim();
    if (trimmedName.length < MIN_NAME_LENGTH) {
      nextErrors.fullName = 'Name must be at least 2 characters.';
    } else if (trimmedName.length > MAX_NAME_LENGTH) {
      nextErrors.fullName = 'Name must be 100 characters or fewer.';
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      nextErrors.email = 'Enter your email address.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }

    const pwdError = validatePasswordRules(password);
    if (pwdError) {
      nextErrors.password = pwdError;
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.fullName) {
        fullNameRef.current?.focus();
      } else if (nextErrors.email) {
        emailRef.current?.focus();
      } else if (nextErrors.password) {
        passwordRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setSubmitting(true);

    try {
      const result = await register({
        name: trimmedName,
        email: trimmedEmail,
        password,
        role,
      });
      setCreatedRole(result.role);
    } catch (err) {
      const normalized = normalizeApiError(err, 'register');
      if (Object.keys(normalized.fieldErrors).length > 0) {
        setFieldErrors({
          fullName: normalized.fieldErrors.fullName,
          email: normalized.fieldErrors.email,
          password: normalized.fieldErrors.password,
        });
      }
      setFormError(normalized.message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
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
              <li>Applicants can upload resumes, apply to open roles, and review interview feedback once portal integration is complete.</li>
              <li>Recruiters complete their company profile after signing in. Admin verification is required before posting jobs.</li>
              <li className="text-text-main/90">Administrator accounts are provisioned internally.</li>
            </ul>
          </div>

          <div className="order-1 lg:order-2 lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
            {createdRole ? (
              <div className="py-6 space-y-5 text-center">
                <div className="w-12 h-12 rounded-full bg-success/10 text-success flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold text-text-main">Account created</h2>
                  <p className="text-sm text-text-muted max-w-sm mx-auto leading-relaxed">
                    Your {createdRole} account has been registered. Sign in to continue.
                  </p>
                  {createdRole === 'recruiter' && (
                    <p className="text-xs text-text-muted max-w-sm mx-auto leading-relaxed">
                      After signing in, you will need to complete your company profile and await administrator verification before restricted recruiter actions become available. Company profile management is scheduled for Step 7.
                    </p>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                  <Link
                    to="/login"
                    className="w-full sm:w-auto inline-flex items-center justify-center px-5 h-11 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
                  >
                    Continue to sign in
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} noValidate aria-busy={submitting} className="space-y-4">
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
                      onClick={() => setRole('applicant')}
                      className={`h-10 px-3 rounded-lg text-sm font-medium border transition-colors cursor-pointer whitespace-nowrap ${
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
                      onClick={() => setRole('recruiter')}
                      className={`h-10 px-3 rounded-lg text-sm font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                        role === 'recruiter'
                          ? 'bg-primary text-primary-fg border-primary'
                          : 'bg-bg border-border text-text-main hover:bg-surface-hover hover:border-text-muted/40'
                      }`}
                    >
                      Recruiter
                    </button>
                  </div>
                  {role === 'recruiter' && (
                    <p className="text-xs text-text-muted leading-relaxed pt-0.5">
                      Company details are not collected during signup. After signing in, recruiters complete their company profile and undergo verification before posting jobs (Recruiter Portal integration is scheduled for Step 7).
                    </p>
                  )}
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
                    minLength={MIN_NAME_LENGTH}
                    maxLength={MAX_NAME_LENGTH}
                    value={fullName}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    aria-describedby={fieldErrors.fullName ? 'reg-name-error' : undefined}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.fullName) {
                        setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                      }
                      if (formError) setFormError(null);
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
                      if (formError) setFormError(null);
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
                        if (formError) setFormError(null);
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
                      <span className="text-xs font-medium text-text-muted">
                        {passwordFeedback.status}
                      </span>
                    </div>
                    <p className="text-xs text-text-muted">{passwordFeedback.detail}</p>
                  </div>
                  {fieldErrors.password && (
                    <p id="reg-password-error" role="alert" className="text-xs text-danger">
                      {fieldErrors.password}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  aria-busy={submitting}
                  className="w-full h-11 mt-1 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  {submitting ? 'Creating account...' : 'Create account'}
                </button>

                <p className="pt-2 text-center text-sm text-text-muted">
                  Already have an account?{' '}
                  <Link to="/login" className="font-medium text-primary hover:underline">
                    Sign in
                  </Link>
                </p>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
