import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Upload, CheckCircle2, Clock, AlertTriangle, Trash2, Info } from 'lucide-react';
import { useRecruiterData } from '../../context/RecruiterDataContext';
import { PreviewNotice } from '../../components/applicant/StatusBadge';
import { formatCalendarDate, formatFileSize } from '../../lib/dateFormat';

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
