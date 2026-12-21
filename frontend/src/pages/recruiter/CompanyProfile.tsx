import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload, CheckCircle2, Clock, AlertTriangle, Trash2, Info, AlertCircle } from 'lucide-react';
import { useRecruiterData } from '../../context/recruiterDataContextValue';
import { PreviewNotice } from '../../components/applicant/StatusBadge';
import { formatCalendarDate, formatFileSize } from '../../lib/dateFormat';
import { useAuth } from '../../context/authContextValue';
import {
  COMPANY_SIZE_OPTIONS,
  detectCompanyProfileChanges,
  getVerificationStatusDisplay,
  normalizeCompanyProfileInput,
  validateCompanyProfileInput,
  type CompanyProfileValidationErrors,
  type RecruiterProfileRecord,
} from '../../types/recruiter';
import {
  createRecruiterProfile,
  fetchRecruiterProfile,
  formatRecruiterApiError,
  isProfileAlreadyExistsError,
  isRequestAborted,
  updateRecruiterProfile,
} from '../../services/recruiterService';

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];
const ALLOWED_LOGO_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.svg', '.webp'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CompanyFormErrors {
  companyName?: string;
  companyEmail?: string;
  website?: string;
  logo?: string;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function LiveRecruiterCompanyProfile() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;
  const [profile, setProfile] = useState<RecruiterProfileRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [companySize, setCompanySize] = useState('');

  const [fieldErrors, setFieldErrors] = useState<CompanyProfileValidationErrors>({});
  const [saving, setSaving] = useState(false);
  const [uncertainLocked, setUncertainLocked] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{
    ok: boolean;
    message: string;
    isUncertainOutcome?: boolean;
  } | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const sizeRef = useRef<HTMLSelectElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const submitLockRef = useRef(false);
  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);

  useEffect(() => {
    sessionKeyRef.current = sessionKey;
  }, [sessionKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const syncFormFromProfile = useCallback((record: RecruiterProfileRecord | null) => {
    if (!record) {
      setCompanyName('');
      setCompanyEmail('');
      setCompanySize('');
      return;
    }
    setCompanyName(record.company_name);
    setCompanyEmail(record.company_email);
    setCompanySize(record.company_size ?? '');
  }, []);

  const loadProfile = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    setLoading(true);
    setLoadError(null);
    try {
      const record = await fetchRecruiterProfile(controller.signal);
      if (!mountedRef.current || reqIdRef.current !== reqId || sessionKeyRef.current !== activeSessionKey) {
        return;
      }
      setProfile(record);
      syncFormFromProfile(record);
      setUncertainLocked(false);
      setSubmitFeedback(null);
    } catch (err) {
      if (
        isRequestAborted(err) ||
        !mountedRef.current ||
        reqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      setLoadError(formatRecruiterApiError(err, 'profile_load').message);
    } finally {
      if (mountedRef.current && reqIdRef.current === reqId && sessionKeyRef.current === activeSessionKey) {
        setLoading(false);
      }
    }
  }, [syncFormFromProfile]);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    fetchRecruiterProfile(controller.signal)
      .then((record) => {
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeSessionKey
        ) {
          return;
        }
        setProfile(record);
        syncFormFromProfile(record);
      })
      .catch((err) => {
        if (
          isRequestAborted(err) ||
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeSessionKey
        ) {
          return;
        }
        setLoadError(formatRecruiterApiError(err, 'profile_load').message);
      })
      .finally(() => {
        if (
          mountedRef.current &&
          reqIdRef.current === reqId &&
          sessionKeyRef.current === activeSessionKey
        ) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [syncFormFromProfile]);

  const changeSummary = useMemo(() => {
    if (!profile) return null;
    return detectCompanyProfileChanges(profile, {
      companyName,
      companyEmail,
      companySize,
    });
  }, [profile, companyName, companyEmail, companySize]);

  const hasUnsavedChanges = useMemo(() => {
    if (profile) {
      return Boolean(changeSummary?.hasChanges);
    }
    return Boolean(companyName.trim() || companyEmail.trim() || companySize.trim());
  }, [profile, changeSummary, companyName, companyEmail, companySize]);

  const statusDisplay = getVerificationStatusDisplay(profile?.verification_status ?? null);

  const sizeOptions = useMemo(() => {
    const base: string[] = [...COMPANY_SIZE_OPTIONS];
    const currentVal = profile?.company_size?.trim();
    if (currentVal && !base.includes(currentVal)) {
      base.unshift(currentVal);
    }
    return base;
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || submitLockRef.current || uncertainLocked) return;

    const errors = validateCompanyProfileInput({
      companyName,
      companyEmail,
      companySize,
    });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitFeedback(null);
      if (errors.companyName) nameRef.current?.focus();
      else if (errors.companyEmail) emailRef.current?.focus();
      else if (errors.companySize) sizeRef.current?.focus();
      return;
    }

    if (profile && changeSummary?.isNoOp) {
      setFieldErrors({});
      setSubmitFeedback({
        ok: true,
        message: 'No changes to save. Your verification status remains unchanged.',
      });
      return;
    }

    setFieldErrors({});
    setSubmitFeedback(null);
    submitLockRef.current = true;
    setSaving(true);
    const activeSessionKey = sessionKeyRef.current;

    try {
      const result = profile
        ? await updateRecruiterProfile(changeSummary!.payload)
        : await createRecruiterProfile(
            normalizeCompanyProfileInput({
              companyName,
              companyEmail,
              companySize,
            })
          );

      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) {
        return;
      }
      setProfile(result.profile);
      syncFormFromProfile(result.profile);
      setUncertainLocked(false);
      setSubmitFeedback({ ok: true, message: result.message });
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) {
        return;
      }
      const formatted = formatRecruiterApiError(err, 'profile_save');
      if (Object.keys(formatted.fieldErrors).length > 0) {
        setFieldErrors(formatted.fieldErrors as CompanyProfileValidationErrors);
      }
      if (formatted.isUncertainOutcome) {
        setUncertainLocked(true);
      }
      setSubmitFeedback({
        ok: false,
        message: formatted.message,
        isUncertainOutcome: formatted.isUncertainOutcome,
      });

      if (!profile && isProfileAlreadyExistsError(err)) {
        void loadProfile();
      }
    } finally {
      submitLockRef.current = false;
      if (mountedRef.current && sessionKeyRef.current === activeSessionKey) {
        setSaving(false);
      }
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      aria-busy={loading || saving}
      className="space-y-6 max-w-4xl"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Company profile
          </h1>
          <p className="text-sm text-text-muted">
            Manage your organization details used for administrator verification before new job postings can be submitted.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {hasUnsavedChanges && !loading && (
            <span className="text-xs text-warning">Unsaved changes</span>
          )}
          <button
            type="submit"
            disabled={loading || Boolean(loadError) || saving || uncertainLocked}
            aria-busy={saving}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap w-fit cursor-pointer"
          >
            {saving
              ? 'Saving...'
              : !profile
              ? 'Create company profile'
              : changeSummary?.willResetVerification && profile.verification_status === 'rejected'
              ? 'Save and resubmit'
              : 'Save changes'}
          </button>
        </div>
      </div>

      {/* Load error */}
      {loadError && (
        <section
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl border border-danger/30 bg-danger/10 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadProfile()}
            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry
          </button>
        </section>
      )}

      {/* Authoritative Verification Status Banner */}
      {!loading && !loadError && (
        <section aria-live="polite" className="space-y-3">
          {!profile && (
            <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-surface border border-border text-sm">
              <Info className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-text-main">Status: {statusDisplay.label}</div>
                <p className="text-text-muted">
                  Submit your company name and official company email to begin administrator verification. Submission does not guarantee approval.
                </p>
              </div>
            </div>
          )}

          {profile?.verification_status === 'pending_verification' && (
            <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-surface border border-border text-sm">
              <Clock className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-text-main">Status: {statusDisplay.label}</div>
                <p className="text-text-muted">
                  Your organization details are awaiting administrator verification. New job posting is enabled after approval.
                </p>
              </div>
            </div>
          )}

          {profile?.verification_status === 'approved' && (
            <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-surface border border-success/35 text-sm">
              <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-success">Status: {statusDisplay.label}</div>
                <p className="text-text-muted">
                  Your company profile is verified for submitting new job postings.
                </p>
              </div>
            </div>
          )}

          {profile?.verification_status === 'rejected' && (
            <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-surface border border-danger/35 text-sm">
              <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-danger">Status: {statusDisplay.label}</div>
                <p className="text-text-muted">
                  Updating your company name or official email will return this profile to pending verification for another review. Approval and review timing are not guaranteed.
                </p>
              </div>
            </div>
          )}

          {profile?.verification_status === 'unknown' && (
            <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-surface border border-border text-sm">
              <Info className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-text-main">Status: {statusDisplay.label}</div>
                <p className="text-text-muted">
                  The server returned an unrecognized verification status. Please contact platform support before assuming approval.
                </p>
              </div>
            </div>
          )}

          {/* Pre-save warning ONLY when material fields change on an approved profile */}
          {profile?.verification_status === 'approved' && changeSummary?.willResetVerification && (
            <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-warning/10 border border-warning/30 text-sm">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-text-main">
                  Saving will reset verification to pending
                </div>
                <p className="text-text-muted">
                  Changing the company name or official email returns this profile to pending verification. Submitting new jobs requires administrator approval.
                </p>
              </div>
            </div>
          )}

          {submitFeedback && (
            <div
              role={submitFeedback.ok ? 'status' : 'alert'}
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
                submitFeedback.ok
                  ? 'border-success/30 bg-success/10 text-success'
                  : 'border-danger/30 bg-danger/10 text-danger'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {submitFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{submitFeedback.message}</span>
              </div>
              {submitFeedback.isUncertainOutcome && (
                <button
                  type="button"
                  onClick={() => void loadProfile()}
                  disabled={loading || saving}
                  className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
                >
                  Refresh status
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {loading && !loadError && (
        <div className="bg-surface/95 border border-border rounded-xl p-6 text-sm text-text-muted">
          Loading company profile...
        </div>
      )}

      {!loading && !loadError && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-8 bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-text-main">Organization details</h2>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="live-company-name" className="block text-sm font-medium text-text-main">
                  Company name <span className="text-danger">*</span>
                </label>
                <input
                  ref={nameRef}
                  id="live-company-name"
                  type="text"
                  required
                  maxLength={150}
                  disabled={saving}
                  value={companyName}
                  aria-invalid={Boolean(fieldErrors.companyName)}
                  aria-describedby={fieldErrors.companyName ? 'live-company-name-error' : undefined}
                  onChange={(e) => {
                    setCompanyName(e.target.value);
                    if (fieldErrors.companyName) {
                      setFieldErrors((prev) => ({ ...prev, companyName: undefined }));
                    }
                    if (submitFeedback && !uncertainLocked) setSubmitFeedback(null);
                  }}
                  placeholder="Enter your legal company name"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                    fieldErrors.companyName ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.companyName && (
                  <p id="live-company-name-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.companyName}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-company-email" className="block text-sm font-medium text-text-main">
                  Official company email <span className="text-danger">*</span>
                </label>
                <input
                  ref={emailRef}
                  id="live-company-email"
                  type="email"
                  required
                  maxLength={150}
                  disabled={saving}
                  value={companyEmail}
                  aria-invalid={Boolean(fieldErrors.companyEmail)}
                  aria-describedby={fieldErrors.companyEmail ? 'live-company-email-error' : undefined}
                  onChange={(e) => {
                    setCompanyEmail(e.target.value);
                    if (fieldErrors.companyEmail) {
                      setFieldErrors((prev) => ({ ...prev, companyEmail: undefined }));
                    }
                    if (submitFeedback && !uncertainLocked) setSubmitFeedback(null);
                  }}
                  placeholder="recruiting@company.com"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                    fieldErrors.companyEmail ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.companyEmail && (
                  <p id="live-company-email-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.companyEmail}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-company-size" className="block text-sm font-medium text-text-main">
                  Company size <span className="text-xs font-normal text-text-muted">(optional)</span>
                </label>
                <select
                  ref={sizeRef}
                  id="live-company-size"
                  disabled={saving}
                  value={companySize}
                  aria-invalid={Boolean(fieldErrors.companySize)}
                  aria-describedby={fieldErrors.companySize ? 'live-company-size-error' : undefined}
                  onChange={(e) => {
                    setCompanySize(e.target.value);
                    if (fieldErrors.companySize) {
                      setFieldErrors((prev) => ({ ...prev, companySize: undefined }));
                    }
                    if (submitFeedback && !uncertainLocked) setSubmitFeedback(null);
                  }}
                  className={`w-full h-10 px-3 rounded-lg bg-bg border text-sm text-text-main disabled:opacity-60 focus:border-primary ${
                    fieldErrors.companySize ? 'border-danger' : 'border-border'
                  }`}
                >
                  <option value="">Not specified</option>
                  {sizeOptions.map((option) => (
                    <option key={option} value={option}>
                      {COMPANY_SIZE_OPTIONS.includes(option as (typeof COMPANY_SIZE_OPTIONS)[number])
                        ? `${option} employees`
                        : option}
                    </option>
                  ))}
                </select>
                {fieldErrors.companySize && (
                  <p id="live-company-size-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.companySize}
                  </p>
                )}
                <p className="text-xs text-text-muted">
                  Updating only company size preserves your current verification status.
                </p>
              </div>
            </div>
          </section>

          <aside className="lg:col-span-4 space-y-6 h-fit">
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Account identity</h2>
              <dl className="divide-y divide-border text-sm">
                <div className="py-2.5 flex flex-col gap-0.5">
                  <dt className="text-xs text-text-muted">Name</dt>
                  <dd className="font-medium text-text-main break-words">
                    {user?.name || 'Unavailable'}
                  </dd>
                </div>
                <div className="py-2.5 flex flex-col gap-0.5">
                  <dt className="text-xs text-text-muted">Account email</dt>
                  <dd className="font-medium text-text-main break-all">
                    {user?.email || 'Unavailable'}
                  </dd>
                </div>
                <div className="py-2.5 flex flex-col gap-0.5">
                  <dt className="text-xs text-text-muted">Verification status</dt>
                  <dd className={`font-medium ${statusDisplay.toneClass}`}>
                    {statusDisplay.label}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Verification policy</h2>
              <ul className="space-y-2.5 text-xs text-text-muted leading-relaxed">
                <li>New profiles start in pending verification.</li>
                <li>Changing company name or official email returns an approved or rejected profile to pending verification.</li>
                <li>Updating only company size keeps your current verification status.</li>
                <li>New job posting requires a verified company profile.</li>
              </ul>
            </section>
          </aside>
        </div>
      )}
    </form>
  );
}

export default function CompanyProfile() {
  const { company, submitCompanyVerification } = useRecruiterData();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const websiteRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  const [companyName, setCompanyName] = useState(company.companyName);
  const [companyEmail, setCompanyEmail] = useState(company.companyEmail);
  const [companySize, setCompanySize] = useState(company.companySize);
  const [website, setWebsite] = useState(company.website);
  const [logoPreview, setLogoPreview] = useState<string | null>(company.logoPreview);
  const [logoName, setLogoName] = useState<string | null>(company.logoName);
  const [logoSizeBytes, setLogoSizeBytes] = useState<number | null>(null);
  const [logoFeedback, setLogoFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<CompanyFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const hasUnsavedChanges = useMemo(() => {
    return (
      companyName !== company.companyName ||
      companyEmail !== company.companyEmail ||
      companySize !== company.companySize ||
      website !== company.website ||
      logoPreview !== company.logoPreview ||
      logoName !== company.logoName
    );
  }, [company, companyEmail, companyName, companySize, logoName, logoPreview, website]);

  const isLocked =
    company.verificationStatus === 'Pending review' || company.verificationStatus === 'Approved';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const hasAllowedExtension = ALLOWED_LOGO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    const hasAllowedType = ALLOWED_LOGO_TYPES.includes(file.type) || hasAllowedExtension;

    if (!hasAllowedType) {
      setFieldErrors((prev) => ({
        ...prev,
        logo: 'Upload a PNG, JPG, SVG, or WebP image file.',
      }));
      setLogoFeedback(null);
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      setFieldErrors((prev) => ({
        ...prev,
        logo: `Logo must be 2 MB or smaller. Selected file is ${formatFileSize(file.size)}.`,
      }));
      setLogoFeedback(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setLogoPreview(reader.result as string);
      setLogoName(file.name);
      setLogoSizeBytes(file.size);
      setFieldErrors((prev) => ({ ...prev, logo: undefined }));
      setLogoFeedback({
        ok: true,
        message: `Selected "${file.name}" (${formatFileSize(file.size)}) for preview.`,
      });
    };
    reader.onerror = () => {
      setFieldErrors((prev) => ({
        ...prev,
        logo: 'Could not read the selected image. Try a different file.',
      }));
      setLogoFeedback(null);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    setLogoPreview(null);
    setLogoName(null);
    setLogoSizeBytes(null);
    setFieldErrors((prev) => ({ ...prev, logo: undefined }));
    setLogoFeedback({ ok: true, message: 'Logo removed from preview.' });
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting || isLocked) return;

    const nextErrors: CompanyFormErrors = {};
    const trimmedName = companyName.trim();
    const trimmedEmail = companyEmail.trim();
    const trimmedWebsite = website.trim();

    if (!trimmedName) {
      nextErrors.companyName = 'Enter the legal company name.';
    } else if (trimmedName.length < 2) {
      nextErrors.companyName = 'Company name must be at least 2 characters.';
    }

    if (!trimmedEmail) {
      nextErrors.companyEmail = 'Enter an official contact email.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.companyEmail = 'Enter a valid email address.';
    }

    if (trimmedWebsite && !isValidHttpUrl(trimmedWebsite)) {
      nextErrors.website = 'Enter a full URL starting with http:// or https://.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitMessage(null);
      if (nextErrors.companyName) nameRef.current?.focus();
      else if (nextErrors.companyEmail) emailRef.current?.focus();
      else if (nextErrors.website) websiteRef.current?.focus();
      return;
    }

    setFieldErrors((prev) => ({ ...prev, companyName: undefined, companyEmail: undefined, website: undefined }));
    setSubmitting(true);

    // Replace with FastAPI company profile & logo upload endpoint when wired.
    timerRef.current = window.setTimeout(() => {
      const result = submitCompanyVerification({
        companyName: trimmedName,
        companyEmail: trimmedEmail,
        companySize,
        website: trimmedWebsite,
        logoPreview,
        logoName,
      });
      setSubmitting(false);
      if (result.ok) {
        setSubmitMessage(result.message);
      }
    }, 250);
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-busy={submitting}
      className="space-y-6 max-w-4xl"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Company profile
          </h1>
          <p className="text-sm text-text-muted">
            Provide organization details for administrator verification before new listings are
            approved.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {hasUnsavedChanges && !isLocked && (
            <span className="text-xs text-warning">Unsaved changes</span>
          )}
          <button
            type="submit"
            disabled={isLocked || submitting}
            aria-busy={submitting}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap w-fit cursor-pointer"
          >
            {company.verificationStatus === 'Pending review'
              ? 'Submitted for review'
              : company.verificationStatus === 'Approved'
              ? 'Verified'
              : submitting
              ? 'Submitting...'
              : 'Submit for verification'}
          </button>
        </div>
      </div>

      <PreviewNotice message="Demo preview mode — organization edits and logo selection stay in this browser session only until connected to the backend API and file storage." />

      {/* Current Verification Status Banner */}
      <section aria-live="polite" className="space-y-2">
        {company.verificationStatus === 'Not submitted' && (
          <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-surface/95 border border-border text-sm">
            <Info className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="font-semibold text-text-main">Status: Not submitted</div>
              <p className="text-text-muted">
                Review your organization details and submit them to begin administrator review.
                Submission does not guarantee approval.
              </p>
            </div>
          </div>
        )}

        {company.verificationStatus === 'Pending review' && (
          <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-warning/10 border border-warning/30 text-sm">
            <Clock className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="font-semibold text-text-main">Status: Pending review</div>
              <p className="text-text-muted">
                {company.submittedAt
                  ? `Submitted on ${formatCalendarDate(company.submittedAt)}. `
                  : ''}
                {company.reviewNote || 'Your details are queued for administrator review.'}
              </p>
            </div>
          </div>
        )}

        {company.verificationStatus === 'Approved' && (
          <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-success/10 border border-success/30 text-sm">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="font-semibold text-text-main">Status: Approved</div>
              {company.reviewNote && <p className="text-text-muted">{company.reviewNote}</p>}
            </div>
          </div>
        )}

        {company.verificationStatus === 'Changes requested' && (
          <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-danger/10 border border-danger/30 text-sm">
            <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="font-semibold text-text-main">Status: Changes requested</div>
              <p className="text-text-muted">
                {company.reviewNote ||
                  'Please update your organization details and resubmit for review.'}
              </p>
            </div>
          </div>
        )}

        {submitMessage && (
          <p role="status" className="text-xs text-success px-1">
            {submitMessage}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-surface/95 border border-border rounded-xl p-6 space-y-5">
          <h2 className="text-base font-semibold text-text-main">Organization details</h2>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-3 border-b border-border">
            <div className="w-16 h-16 rounded-xl border border-border bg-surface-subtle overflow-hidden flex items-center justify-center shrink-0">
              {logoPreview ? (
                <img
                  src={logoPreview}
                  alt="Company logo preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-semibold text-text-muted">No logo</span>
              )}
            </div>
            <div className="space-y-1.5 min-w-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.svg,.webp,image/png,image/jpeg,image/svg+xml,image/webp"
                onChange={handleFileChange}
                className="hidden"
                aria-label="Upload company logo"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>{logoPreview ? 'Replace logo' : 'Upload logo'}</span>
                </button>
                {logoPreview && !isLocked && (
                  <button
                    type="button"
                    onClick={handleRemoveLogo}
                    className="px-3 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-danger hover:bg-danger/10 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
              <p className="text-xs text-text-muted">
                PNG, JPG, SVG, or WebP up to 2 MB.
                {logoName
                  ? ` Selected: ${logoName}${logoSizeBytes ? ` (${formatFileSize(logoSizeBytes)})` : ''}.`
                  : ''}
              </p>
              {fieldErrors.logo && (
                <p role="alert" className="text-xs text-danger">
                  {fieldErrors.logo}
                </p>
              )}
              {logoFeedback && !fieldErrors.logo && (
                <p role="status" className="text-xs text-success">
                  {logoFeedback.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="company-name" className="block text-sm font-medium text-text-main">
                Legal company name <span className="text-danger">*</span>
              </label>
              <input
                ref={nameRef}
                id="company-name"
                type="text"
                required
                disabled={isLocked}
                value={companyName}
                aria-invalid={Boolean(fieldErrors.companyName)}
                aria-describedby={fieldErrors.companyName ? 'company-name-error' : undefined}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  if (fieldErrors.companyName) {
                    setFieldErrors((prev) => ({ ...prev, companyName: undefined }));
                  }
                }}
                className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main disabled:opacity-60 focus:border-primary ${
                  fieldErrors.companyName ? 'border-danger' : 'border-border'
                }`}
              />
              {fieldErrors.companyName && (
                <p id="company-name-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.companyName}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="company-email" className="block text-sm font-medium text-text-main">
                Official contact email <span className="text-danger">*</span>
              </label>
              <input
                ref={emailRef}
                id="company-email"
                type="email"
                required
                disabled={isLocked}
                value={companyEmail}
                aria-invalid={Boolean(fieldErrors.companyEmail)}
                aria-describedby={fieldErrors.companyEmail ? 'company-email-error' : undefined}
                onChange={(e) => {
                  setCompanyEmail(e.target.value);
                  if (fieldErrors.companyEmail) {
                    setFieldErrors((prev) => ({ ...prev, companyEmail: undefined }));
                  }
                }}
                className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main disabled:opacity-60 focus:border-primary ${
                  fieldErrors.companyEmail ? 'border-danger' : 'border-border'
                }`}
              />
              {fieldErrors.companyEmail && (
                <p id="company-email-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.companyEmail}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="company-size" className="block text-sm font-medium text-text-main">
                  Company size
                </label>
                <select
                  id="company-size"
                  disabled={isLocked}
                  value={companySize}
                  onChange={(e) => setCompanySize(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main disabled:opacity-60 focus:border-primary"
                >
                  <option value="1-10">1–10 employees</option>
                  <option value="11-50">11–50 employees</option>
                  <option value="51-200">51–200 employees</option>
                  <option value="201-500">201–500 employees</option>
                  <option value="500+">500+ employees</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="company-website"
                  className="block text-sm font-medium text-text-main"
                >
                  Website <span className="text-xs font-normal text-text-muted">(optional)</span>
                </label>
                <input
                  ref={websiteRef}
                  id="company-website"
                  type="url"
                  disabled={isLocked}
                  value={website}
                  aria-invalid={Boolean(fieldErrors.website)}
                  aria-describedby={fieldErrors.website ? 'company-website-error' : undefined}
                  onChange={(e) => {
                    setWebsite(e.target.value);
                    if (fieldErrors.website) {
                      setFieldErrors((prev) => ({ ...prev, website: undefined }));
                    }
                  }}
                  placeholder="https://example.com"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                    fieldErrors.website ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.website && (
                  <p id="company-website-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.website}
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-4 bg-surface/95 border border-border rounded-xl p-6 space-y-4 h-fit">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-text-main">How verification works</h2>
            <p className="text-xs text-text-muted">
              Current status is shown in the banner above.
            </p>
          </div>
          <ol className="space-y-4 text-sm">
            {[
              {
                step: 'Submit details',
                desc: 'Provide legal name, official contact email, and optional website.',
              },
              {
                step: 'Admin review',
                desc: 'Platform administrators verify organization details before publishing.',
              },
              {
                step: 'Approved',
                desc: 'Once approved, new job postings can appear on the public job board.',
              },
            ].map((item, idx) => (
              <li
                key={item.step}
                className="space-y-0.5 pb-3 border-b last:border-b-0 border-border"
              >
                <div className="font-medium text-text-main">
                  {idx + 1}. {item.step}
                </div>
                <p className="text-xs text-text-muted">{item.desc}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </form>
  );
}
