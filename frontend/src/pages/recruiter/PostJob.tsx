import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Plus, X, CheckCircle2, AlertCircle, Info, AlertTriangle } from 'lucide-react';
import { useRecruiterData } from '../../context/recruiterDataContextValue';
import { PreviewNotice } from '../../components/applicant/StatusBadge';
import { resolvePortalPath } from '../../lib/portalPath';
import { useAuth } from '../../context/authContextValue';
import {
  JOB_SKILL_LEVEL_OPTIONS,
  JOB_TYPE_OPTIONS,
  addNormalizedSkill,
  clearUncertainJobSubmitState,
  formatJobDateOnly,
  getTodayDateOnly,
  markUncertainJobListReviewed,
  normalizeJobCreateInput,
  readUncertainJobSubmitState,
  recordUncertainJobSubmit,
  validateJobCreateInput,
  type JobFormErrors,
  type RecruiterProfileRecord,
  type UncertainJobSubmitState,
} from '../../types/recruiter';
import {
  createJob,
  fetchRecruiterJobs,
  fetchRecruiterProfile,
  formatRecruiterApiError,
  isRequestAborted,
} from '../../services/recruiterService';

const JOB_TYPES = ['Full-time', 'Hybrid', 'Part-time', 'Contract', 'Internship'];

interface PostJobErrors {
  title?: string;
  department?: string;
  location?: string;
  salaryRange?: string;
  description?: string;
  skills?: string;
}

export function LiveRecruiterPostJob() {
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;

  const [profile, setProfile] = useState<RecruiterProfileRecord | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [skillFeedback, setSkillFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [requiredSkillLevel, setRequiredSkillLevel] = useState<string>('Intermediate');
  const [experienceRequired, setExperienceRequired] = useState('');
  const [salary, setSalary] = useState('');
  const [location, setLocation] = useState('');
  const [jobType, setJobType] = useState<string>('Full-time');
  const [lastDate, setLastDate] = useState('');

  const [fieldErrors, setFieldErrors] = useState<JobFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const currentUserId = user?.user_id ?? null;
  const [uncertainEntry, setUncertainEntry] = useState<{
    userId: number | null;
    state: UncertainJobSubmitState | null;
  }>(() => ({
    userId: currentUserId,
    state: readUncertainJobSubmitState(currentUserId),
  }));
  const [uncertainAckEntry, setUncertainAckEntry] = useState<{
    userId: number | null;
    checked: boolean;
  }>({ userId: currentUserId, checked: false });
  const [verifyingJobs, setVerifyingJobs] = useState(false);
  const [verifyJobsErrorEntry, setVerifyJobsErrorEntry] = useState<{
    userId: number | null;
    message: string | null;
  }>({ userId: currentUserId, message: null });
  const [submitError, setSubmitError] = useState<{
    message: string;
    isUncertainOutcome?: boolean;
  } | null>(null);

  const activeUncertainState =
    uncertainEntry.userId === currentUserId
      ? uncertainEntry.state
      : readUncertainJobSubmitState(currentUserId);
  const uncertainLocked = Boolean(activeUncertainState);
  const uncertainAck = uncertainAckEntry.userId === currentUserId && uncertainAckEntry.checked;
  const verifyJobsError =
    verifyJobsErrorEntry.userId === currentUserId ? verifyJobsErrorEntry.message : null;

  const titleRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const skillRef = useRef<HTMLInputElement>(null);
  const skillLevelRef = useRef<HTMLSelectElement>(null);
  const expRef = useRef<HTMLInputElement>(null);
  const salaryRef = useRef<HTMLInputElement>(null);
  const locationRef = useRef<HTMLInputElement>(null);
  const jobTypeRef = useRef<HTMLSelectElement>(null);
  const lastDateRef = useRef<HTMLInputElement>(null);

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
        setProfileError(formatRecruiterApiError(err, 'profile_load').message);
      })
      .finally(() => {
        if (
          mountedRef.current &&
          reqIdRef.current === reqId &&
          sessionKeyRef.current === activeSessionKey
        ) {
          setProfileLoading(false);
        }
      });

    return () => {
      mountedRef.current = false;
      controller.abort();
    };
  }, []);

  const reloadProfile = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    setProfileLoading(true);
    setProfileError(null);
    try {
      const record = await fetchRecruiterProfile(controller.signal);
      if (
        !mountedRef.current ||
        reqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      setProfile(record);
    } catch (err) {
      if (
        isRequestAborted(err) ||
        !mountedRef.current ||
        reqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      setProfileError(formatRecruiterApiError(err, 'profile_load').message);
    } finally {
      if (
        mountedRef.current &&
        reqIdRef.current === reqId &&
        sessionKeyRef.current === activeSessionKey
      ) {
        setProfileLoading(false);
      }
    }
  }, []);

  const isEligible = !profileLoading && !profileError && profile?.verification_status === 'approved';
  const todayDateOnly = useMemo(() => getTodayDateOnly(), []);

  const hasUnsavedChanges = useMemo(
    () =>
      Boolean(
        title.trim() ||
          description.trim() ||
          skills.length > 0 ||
          experienceRequired.trim() ||
          salary.trim() ||
          location.trim() ||
          lastDate.trim() ||
          requiredSkillLevel !== 'Intermediate' ||
          jobType !== 'Full-time'
      ),
    [title, description, skills, experienceRequired, salary, location, lastDate, requiredSkillLevel, jobType]
  );

  const handleAddSkill = () => {
    const result = addNormalizedSkill(skills, skillInput);
    setSkillFeedback({ ok: result.ok, message: result.message });
    if (result.ok) {
      setSkills(result.skills);
      setSkillInput('');
      if (fieldErrors.skills) {
        setFieldErrors((prev) => ({ ...prev, skills: undefined }));
      }
      if (submitError && !uncertainLocked) setSubmitError(null);
    }
  };

  const handleRemoveSkill = (skill: string) => {
    setSkills((prev) => prev.filter((item) => item !== skill));
    setSkillFeedback({ ok: true, message: `Removed "${skill}".` });
  };

  const focusFirstError = (errors: JobFormErrors) => {
    if (errors.title) titleRef.current?.focus();
    else if (errors.description) descRef.current?.focus();
    else if (errors.skills) skillRef.current?.focus();
    else if (errors.requiredSkillLevel) skillLevelRef.current?.focus();
    else if (errors.experienceRequired) expRef.current?.focus();
    else if (errors.salary) salaryRef.current?.focus();
    else if (errors.location) locationRef.current?.focus();
    else if (errors.jobType) jobTypeRef.current?.focus();
    else if (errors.lastDate) lastDateRef.current?.focus();
  };

  const handleVerifyJobList = async () => {
    if (verifyingJobs || !currentUserId) return;
    const activeSessionKey = sessionKeyRef.current;
    const targetUserId = currentUserId;
    setVerifyingJobs(true);
    setVerifyJobsErrorEntry({ userId: targetUserId, message: null });
    try {
      await fetchRecruiterJobs();
      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) return;
      const updated = markUncertainJobListReviewed(targetUserId) ?? {
        recordedAt: activeUncertainState?.recordedAt ?? new Date().toISOString(),
        jobsListReviewedAt: new Date().toISOString(),
      };
      setUncertainEntry({ userId: targetUserId, state: updated });
      setUncertainAckEntry({ userId: targetUserId, checked: false });
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) return;
      setVerifyJobsErrorEntry({
        userId: targetUserId,
        message: formatRecruiterApiError(err, 'jobs_load').message,
      });
    } finally {
      if (mountedRef.current && sessionKeyRef.current === activeSessionKey) {
        setVerifyingJobs(false);
      }
    }
  };

  const handleUnlockAfterReview = () => {
    if (!activeUncertainState?.jobsListReviewedAt || !uncertainAck || !currentUserId) return;
    clearUncertainJobSubmitState(currentUserId);
    setUncertainEntry({ userId: currentUserId, state: null });
    setUncertainAckEntry({ userId: currentUserId, checked: false });
    setVerifyJobsErrorEntry({ userId: currentUserId, message: null });
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isEligible || submitLockRef.current || uncertainLocked) return;

    const formInput = {
      title,
      description,
      skills,
      requiredSkillLevel,
      experienceRequired,
      salary,
      location,
      jobType,
      lastDate,
    };

    const errors = validateJobCreateInput(formInput, getTodayDateOnly());
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      focusFirstError(errors);
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    submitLockRef.current = true;
    setSubmitting(true);
    const activeSessionKey = sessionKeyRef.current;
    const payload = normalizeJobCreateInput(formInput);

    try {
      const created = await createJob(payload);
      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) {
        return;
      }
      navigate('/recruiter/jobs', {
        replace: true,
        state: {
          justSubmittedJobId: created.job_id,
          justSubmittedTitle: payload.title,
          justSubmittedMessage: created.message,
        },
      });
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) {
        return;
      }
      const formatted = formatRecruiterApiError(err, 'job_create');
      if (Object.keys(formatted.fieldErrors).length > 0) {
        const mapped = formatted.fieldErrors as JobFormErrors;
        setFieldErrors(mapped);
        focusFirstError(mapped);
      }
      if (formatted.isUncertainOutcome) {
        const recorded = recordUncertainJobSubmit(user?.user_id ?? null) ?? {
          recordedAt: new Date().toISOString(),
          jobsListReviewedAt: null,
        };
        setUncertainEntry({ userId: currentUserId, state: recorded });
        setUncertainAckEntry({ userId: currentUserId, checked: false });
        setVerifyJobsErrorEntry({ userId: currentUserId, message: null });
      }
      setSubmitError({
        message: formatted.message,
        isUncertainOutcome: formatted.isUncertainOutcome,
      });

      // If verification changed while the form was open, refresh authoritative state
      // while preserving all entered values.
      if (formatted.status === 403) {
        void reloadProfile();
      }
    } finally {
      submitLockRef.current = false;
      if (mountedRef.current && sessionKeyRef.current === activeSessionKey) {
        setSubmitting(false);
      }
    }
  };

  const skillsLength = useMemo(
    () => normalizeJobCreateInput({
      title,
      description,
      skills,
      requiredSkillLevel,
      experienceRequired,
      salary,
      location,
      jobType,
      lastDate,
    }).required_skills.length,
    [title, description, skills, requiredSkillLevel, experienceRequired, salary, location, jobType, lastDate]
  );

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      aria-busy={profileLoading || submitting}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Post a job
          </h1>
          <p className="text-sm text-text-muted">
            New submissions enter administrator approval before appearing on the public job board.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {hasUnsavedChanges && !submitting && (
            <span className="text-xs text-warning">Unsaved changes</span>
          )}
          <button
            type="submit"
            disabled={!isEligible || submitting || uncertainLocked}
            aria-busy={submitting}
            className="px-5 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap w-fit cursor-pointer"
          >
            {submitting ? 'Submitting...' : 'Submit for approval'}
          </button>
        </div>
      </div>

      {/* Authoritative Verification Eligibility Banners */}
      <section aria-live="polite" className="space-y-3">
        {profileLoading && (
          <div className="px-4 py-3.5 rounded-xl bg-surface border border-border text-sm text-text-muted">
            Checking company verification status...
          </div>
        )}

        {!profileLoading && profileError && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 py-3.5 rounded-xl bg-surface border border-danger/35 text-sm"
          >
            <div className="flex items-start gap-2.5 text-danger min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{profileError}</span>
            </div>
            <button
              type="button"
              onClick={() => void reloadProfile()}
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
            >
              Retry check
            </button>
          </div>
        )}

        {!profileLoading && !profileError && !profile && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 py-3.5 rounded-xl bg-surface border border-border text-sm">
            <div className="flex items-start gap-2.5 min-w-0">
              <Info className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-text-main">Company profile required</div>
                <p className="text-text-muted">
                  Create your company profile and receive administrator approval before submitting jobs.
                </p>
              </div>
            </div>
            <Link
              to="/recruiter/profile"
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-primary hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit"
            >
              Create company profile
            </Link>
          </div>
        )}

        {!profileLoading && !profileError && profile?.verification_status === 'pending_verification' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 py-3.5 rounded-xl bg-surface border border-border text-sm">
            <div className="flex items-start gap-2.5 min-w-0">
              <Info className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-text-main">Company verification pending</div>
                <p className="text-text-muted">
                  Your company profile ({profile.company_name}) must be approved by an administrator before you can submit new jobs.
                </p>
              </div>
            </div>
            <Link
              to="/recruiter/profile"
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-primary hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit"
            >
              View profile
            </Link>
          </div>
        )}

        {!profileLoading && !profileError && profile?.verification_status === 'rejected' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 py-3.5 rounded-xl bg-surface border border-danger/35 text-sm">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold text-danger">Company verification rejected</div>
                <p className="text-text-muted">
                  Update your company information and resubmit for verification before submitting new jobs.
                </p>
              </div>
            </div>
            <Link
              to="/recruiter/profile"
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-primary hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit"
            >
              Update company profile
            </Link>
          </div>
        )}

        {!profileLoading && !profileError && profile?.verification_status === 'unknown' && (
          <div className="flex items-start gap-2.5 px-4 py-3.5 rounded-xl bg-surface border border-border text-sm">
            <Info className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="font-semibold text-text-main">Verification status unavailable</div>
              <p className="text-text-muted">
                Job submission is disabled because the server returned an unrecognized verification state. Contact platform support before continuing.
              </p>
            </div>
          </div>
        )}

        {uncertainLocked && (
          <div
            role="alert"
            className="px-4 py-4 rounded-xl bg-surface border border-danger/35 text-sm space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-2.5 text-danger min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <div className="font-semibold">Submission outcome unconfirmed</div>
                  <p className="text-text-muted">
                    {submitError?.message ||
                      'A previous job submission ended without confirmation and may already have been created.'}{' '}
                    Submission is locked in this tab until you review your authoritative job list and confirm below. This tab-scoped safeguard does not persist across separate browsers/devices and does not replace server-side idempotency.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleVerifyJobList()}
                  disabled={verifyingJobs}
                  className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap w-fit cursor-pointer"
                >
                  {verifyingJobs ? 'Checking...' : 'Verify job list'}
                </button>
                <Link
                  to="/recruiter/jobs"
                  className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-primary hover:bg-surface-hover transition-colors whitespace-nowrap w-fit"
                >
                  Check Manage Jobs
                </Link>
              </div>
            </div>

            {verifyJobsError && (
              <p role="alert" className="text-xs text-danger pl-6">
                Could not refresh your job list: {verifyJobsError} Submission remains locked.
              </p>
            )}

            {activeUncertainState?.jobsListReviewedAt ? (
              <div className="pt-2 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="flex items-start gap-2 text-xs text-text-main cursor-pointer">
                  <input
                    type="checkbox"
                    checked={uncertainAck}
                    onChange={(e) =>
                      setUncertainAckEntry({ userId: currentUserId, checked: e.target.checked })
                    }
                    className="mt-0.5 rounded border-border accent-primary"
                  />
                  <span>
                    I reviewed My Jobs and confirmed this role was not already submitted.
                  </span>
                </label>
                <button
                  type="button"
                  onClick={handleUnlockAfterReview}
                  disabled={!uncertainAck}
                  className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold text-text-main hover:bg-surface-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
                >
                  Unlock submission
                </button>
              </div>
            ) : (
              <p className="text-xs text-text-muted pl-6">
                Load your current jobs list using &ldquo;Verify job list&rdquo; or &ldquo;Check Manage Jobs&rdquo; before unlocking another submission.
              </p>
            )}
          </div>
        )}

        {submitError && !uncertainLocked && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 py-3.5 rounded-xl bg-surface border border-danger/35 text-sm"
          >
            <div className="flex items-start gap-2.5 text-danger min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{submitError.message}</span>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-6">
          <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-text-main">Role details</h2>

            <div className="space-y-1.5">
              <label htmlFor="live-post-title" className="block text-sm font-medium text-text-main">
                Job title <span className="text-danger">*</span>
              </label>
              <input
                ref={titleRef}
                id="live-post-title"
                type="text"
                required
                maxLength={150}
                disabled={submitting}
                value={title}
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={fieldErrors.title ? 'live-post-title-error' : undefined}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: undefined }));
                  if (submitError && !uncertainLocked) setSubmitError(null);
                }}
                placeholder="e.g. Backend Software Engineer"
                className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                  fieldErrors.title ? 'border-danger' : 'border-border'
                }`}
              />
              {fieldErrors.title && (
                <p id="live-post-title-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.title}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="live-post-type" className="block text-sm font-medium text-text-main">
                  Job type <span className="text-danger">*</span>
                </label>
                <select
                  ref={jobTypeRef}
                  id="live-post-type"
                  disabled={submitting}
                  value={jobType}
                  aria-invalid={Boolean(fieldErrors.jobType)}
                  aria-describedby={fieldErrors.jobType ? 'live-post-type-error' : undefined}
                  onChange={(e) => {
                    setJobType(e.target.value);
                    if (fieldErrors.jobType) {
                      setFieldErrors((prev) => ({ ...prev, jobType: undefined }));
                    }
                  }}
                  className={`w-full h-10 px-3 rounded-lg bg-bg border text-sm text-text-main disabled:opacity-60 focus:border-primary ${
                    fieldErrors.jobType ? 'border-danger' : 'border-border'
                  }`}
                >
                  {JOB_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                {fieldErrors.jobType && (
                  <p id="live-post-type-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.jobType}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-post-level" className="block text-sm font-medium text-text-main">
                  Required skill level <span className="text-danger">*</span>
                </label>
                <select
                  ref={skillLevelRef}
                  id="live-post-level"
                  disabled={submitting}
                  value={requiredSkillLevel}
                  aria-invalid={Boolean(fieldErrors.requiredSkillLevel)}
                  aria-describedby={fieldErrors.requiredSkillLevel ? 'live-post-level-error' : undefined}
                  onChange={(e) => {
                    setRequiredSkillLevel(e.target.value);
                    if (fieldErrors.requiredSkillLevel) {
                      setFieldErrors((prev) => ({ ...prev, requiredSkillLevel: undefined }));
                    }
                  }}
                  className={`w-full h-10 px-3 rounded-lg bg-bg border text-sm text-text-main disabled:opacity-60 focus:border-primary ${
                    fieldErrors.requiredSkillLevel ? 'border-danger' : 'border-border'
                  }`}
                >
                  {JOB_SKILL_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                {fieldErrors.requiredSkillLevel && (
                  <p id="live-post-level-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.requiredSkillLevel}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-post-exp" className="block text-sm font-medium text-text-main">
                  Experience required <span className="text-danger">*</span>
                </label>
                <input
                  ref={expRef}
                  id="live-post-exp"
                  type="text"
                  required
                  maxLength={100}
                  disabled={submitting}
                  value={experienceRequired}
                  aria-invalid={Boolean(fieldErrors.experienceRequired)}
                  aria-describedby={fieldErrors.experienceRequired ? 'live-post-exp-error' : undefined}
                  onChange={(e) => {
                    setExperienceRequired(e.target.value);
                    if (fieldErrors.experienceRequired) {
                      setFieldErrors((prev) => ({ ...prev, experienceRequired: undefined }));
                    }
                    if (submitError && !uncertainLocked) setSubmitError(null);
                  }}
                  placeholder="e.g. 2-4 years"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                    fieldErrors.experienceRequired ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.experienceRequired && (
                  <p id="live-post-exp-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.experienceRequired}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-post-location" className="block text-sm font-medium text-text-main">
                  Location <span className="text-xs font-normal text-text-muted">(optional)</span>
                </label>
                <input
                  ref={locationRef}
                  id="live-post-location"
                  type="text"
                  maxLength={150}
                  disabled={submitting}
                  value={location}
                  aria-invalid={Boolean(fieldErrors.location)}
                  aria-describedby={fieldErrors.location ? 'live-post-location-error' : undefined}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    if (fieldErrors.location) {
                      setFieldErrors((prev) => ({ ...prev, location: undefined }));
                    }
                  }}
                  placeholder="e.g. Bengaluru or Remote"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                    fieldErrors.location ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.location && (
                  <p id="live-post-location-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.location}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-post-salary" className="block text-sm font-medium text-text-main">
                  Salary <span className="text-xs font-normal text-text-muted">(optional)</span>
                </label>
                <input
                  ref={salaryRef}
                  id="live-post-salary"
                  type="text"
                  maxLength={100}
                  disabled={submitting}
                  value={salary}
                  aria-invalid={Boolean(fieldErrors.salary)}
                  aria-describedby={fieldErrors.salary ? 'live-post-salary-error' : undefined}
                  onChange={(e) => {
                    setSalary(e.target.value);
                    if (fieldErrors.salary) {
                      setFieldErrors((prev) => ({ ...prev, salary: undefined }));
                    }
                  }}
                  placeholder="Leave blank if undisclosed"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                    fieldErrors.salary ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.salary && (
                  <p id="live-post-salary-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.salary}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-post-deadline" className="block text-sm font-medium text-text-main">
                  Application deadline <span className="text-xs font-normal text-text-muted">(optional)</span>
                </label>
                <input
                  ref={lastDateRef}
                  id="live-post-deadline"
                  type="date"
                  min={todayDateOnly}
                  disabled={submitting}
                  value={lastDate}
                  aria-invalid={Boolean(fieldErrors.lastDate)}
                  aria-describedby={fieldErrors.lastDate ? 'live-post-deadline-error' : undefined}
                  onChange={(e) => {
                    setLastDate(e.target.value);
                    if (fieldErrors.lastDate) {
                      setFieldErrors((prev) => ({ ...prev, lastDate: undefined }));
                    }
                    if (submitError && !uncertainLocked) setSubmitError(null);
                  }}
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main disabled:opacity-60 focus:border-primary ${
                    fieldErrors.lastDate ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.lastDate && (
                  <p id="live-post-deadline-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.lastDate}
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-text-main">Description &amp; skills</h2>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="live-post-desc" className="block text-sm font-medium text-text-main">
                  Job description <span className="text-danger">*</span>
                </label>
                <span className="text-xs font-mono text-text-muted tabular-nums">
                  {description.length}/5000
                </span>
              </div>
              <textarea
                ref={descRef}
                id="live-post-desc"
                rows={6}
                required
                maxLength={5000}
                disabled={submitting}
                value={description}
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? 'live-post-desc-error' : undefined}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (fieldErrors.description) {
                    setFieldErrors((prev) => ({ ...prev, description: undefined }));
                  }
                  if (submitError && !uncertainLocked) setSubmitError(null);
                }}
                placeholder="Describe responsibilities, required qualifications, and team context (20–5000 characters)."
                className={`w-full px-3.5 py-2.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary resize-y ${
                  fieldErrors.description ? 'border-danger' : 'border-border'
                }`}
              />
              {fieldErrors.description && (
                <p id="live-post-desc-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.description}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="live-post-skill" className="block text-sm font-medium text-text-main">
                  Required skills <span className="text-danger">*</span>
                </label>
                <span className="text-xs font-mono text-text-muted tabular-nums">
                  {skillsLength}/2000
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 max-w-md">
                <input
                  ref={skillRef}
                  id="live-post-skill"
                  type="text"
                  disabled={submitting}
                  value={skillInput}
                  aria-invalid={Boolean(fieldErrors.skills)}
                  aria-describedby={fieldErrors.skills ? 'live-post-skills-error' : undefined}
                  onChange={(e) => {
                    setSkillInput(e.target.value);
                    if (skillFeedback) setSkillFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSkill();
                    }
                  }}
                  placeholder="Enter a skill or comma-separated list"
                  className={`flex-1 h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 disabled:opacity-60 focus:border-primary ${
                    fieldErrors.skills ? 'border-danger' : 'border-border'
                  }`}
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleAddSkill}
                  className="h-10 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add skill</span>
                </button>
              </div>
              {fieldErrors.skills && (
                <p id="live-post-skills-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.skills}
                </p>
              )}
              <div aria-live="polite" className="min-h-[1rem]">
                {skillFeedback && !fieldErrors.skills && (
                  <p className={`text-xs ${skillFeedback.ok ? 'text-text-muted' : 'text-danger'}`}>
                    {skillFeedback.message}
                  </p>
                )}
              </div>
              {skills.length === 0 ? (
                <p className="text-xs text-text-muted">No required skills added yet.</p>
              ) : (
                <ul className="flex flex-wrap gap-2" aria-label="Added required skills">
                  {skills.map((skill) => (
                    <li
                      key={skill}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-surface-subtle border border-border text-xs font-medium text-text-main"
                    >
                      <span>{skill}</span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRemoveSkill(skill)}
                        aria-label={`Remove ${skill}`}
                        className="text-text-muted hover:text-danger disabled:opacity-50 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* Live Listing Preview (entered values + authoritative company info only) */}
        <aside className="lg:col-span-4">
          <div className="bg-surface/95 border border-border rounded-xl p-6 space-y-4 lg:sticky lg:top-24">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <span className="text-xs font-medium text-text-muted">Submission preview</span>
              <span className="text-xs text-text-muted">Pending Approval (not public)</span>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-lg font-semibold text-text-main break-words">
                {title.trim() || 'Job title not entered'}
              </h3>
              <p className="text-xs text-text-muted break-words">
                {profile?.company_name || 'Company unavailable'}
              </p>
              <p className="text-xs text-text-muted">
                {[location.trim() || 'Location not specified', jobType, requiredSkillLevel].join(' · ')}
              </p>
              <p className="text-xs text-text-muted">
                Experience: <span className="text-text-main">{experienceRequired.trim() || 'Not entered'}</span>
              </p>
              <p className="text-xs text-text-muted">
                Salary:{' '}
                <span className={salary.trim() ? 'font-mono text-text-main' : 'text-text-muted'}>
                  {salary.trim() || 'Not specified'}
                </span>
              </p>
              <p className="text-xs text-text-muted">
                Deadline: <span className="text-text-main">{lastDate.trim() ? formatJobDateOnly(lastDate.trim()) : 'No deadline'}</span>
              </p>
            </div>

            <p className="text-sm text-text-muted leading-relaxed whitespace-pre-wrap break-words line-clamp-8">
              {description.trim() || 'Entered job description will appear here.'}
            </p>

            <div className="text-xs text-text-muted pt-3 border-t border-border break-words">
              {skills.length > 0 ? (
                <>
                  Required skills: <span className="text-text-main">{skills.join(', ')}</span>
                </>
              ) : (
                'No required skills added yet.'
              )}
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}

export default function PostJob() {
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const { submitNewJob } = useRecruiterData();

  const titleRef = useRef<HTMLInputElement>(null);
  const deptRef = useRef<HTMLInputElement>(null);
  const locationRef = useRef<HTMLInputElement>(null);
  const salaryRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const skillRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [location, setLocation] = useState('');
  const [jobType, setJobType] = useState('Full-time');
  const [salaryRange, setSalaryRange] = useState('');
  const [description, setDescription] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [skillFeedback, setSkillFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<PostJobErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const addSkill = () => {
    const value = skillInput.trim();
    if (!value) {
      setSkillFeedback({ ok: false, message: 'Enter a skill before adding.' });
      return;
    }
    const exists = skills.some((s) => s.toLowerCase() === value.toLowerCase());
    if (exists) {
      setSkillFeedback({ ok: false, message: `"${value}" is already added.` });
      return;
    }
    setSkills((prev) => [...prev, value]);
    setSkillInput('');
    setSkillFeedback({ ok: true, message: `Added "${value}".` });
    if (fieldErrors.skills) {
      setFieldErrors((prev) => ({ ...prev, skills: undefined }));
    }
  };

  const removeSkill = (skill: string) => {
    setSkills((prev) => prev.filter((s) => s !== skill));
    setSkillFeedback({ ok: true, message: `Removed "${skill}".` });
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting || submittedMessage) return;

    const nextErrors: PostJobErrors = {};
    const trimmedTitle = title.trim();
    const trimmedDept = department.trim();
    const trimmedLocation = location.trim();
    const trimmedSalary = salaryRange.trim();
    const trimmedDesc = description.trim();

    if (!trimmedTitle) {
      nextErrors.title = 'Enter a job title.';
    } else if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      nextErrors.title = 'Job title must be between 3 and 120 characters.';
    }

    if (!trimmedDept) {
      nextErrors.department = 'Enter a department.';
    }

    if (!trimmedLocation) {
      nextErrors.location = 'Enter a job location or remote policy.';
    }

    if (trimmedSalary && !/[\d]/.test(trimmedSalary)) {
      nextErrors.salaryRange = 'Include numeric compensation values or leave blank.';
    }

    if (!trimmedDesc) {
      nextErrors.description = 'Enter a job description.';
    } else if (trimmedDesc.length < 20) {
      nextErrors.description = 'Provide at least 20 characters describing the role.';
    } else if (trimmedDesc.length > 5000) {
      nextErrors.description = 'Description must be under 5,000 characters.';
    }

    if (skills.length === 0) {
      nextErrors.skills = 'Add at least one required skill.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.title) titleRef.current?.focus();
      else if (nextErrors.department) deptRef.current?.focus();
      else if (nextErrors.location) locationRef.current?.focus();
      else if (nextErrors.salaryRange) salaryRef.current?.focus();
      else if (nextErrors.description) descRef.current?.focus();
      else if (nextErrors.skills) skillRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    // Replace with FastAPI POST job endpoint preserving backend schema.
    timerRef.current = window.setTimeout(() => {
      const result = submitNewJob({
        title: trimmedTitle,
        department: trimmedDept,
        location: trimmedLocation,
        employmentType: jobType,
        salaryRange: trimmedSalary,
        description: trimmedDesc,
        skills,
      });
      setSubmitting(false);
      if (result.ok) {
        setSubmittedMessage(result.message);
        const jobsPath = resolvePortalPath(routeLocation.pathname, '/recruiter/jobs');
        timerRef.current = window.setTimeout(() => navigate(jobsPath), 1100);
      }
    }, 250);
  };

  return (
    <form onSubmit={handleSubmit} noValidate aria-busy={submitting} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Post a job
          </h1>
          <p className="text-sm text-text-muted">
            Submissions enter administrator review before appearing on the public job board.
          </p>
        </div>
        <button
          type="submit"
          disabled={submitting || Boolean(submittedMessage)}
          aria-busy={submitting}
          className="px-5 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap w-fit cursor-pointer"
        >
          {submittedMessage
            ? 'Submitted for approval'
            : submitting
            ? 'Submitting...'
            : 'Submit for approval'}
        </button>
      </div>

      <PreviewNotice message="Demo preview mode — submitted jobs are queued in Manage Jobs for this session only until connected to the backend API." />

      {submittedMessage && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 px-4 py-3 rounded-lg bg-success/10 border border-success/30 text-sm text-success"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{submittedMessage} Redirecting to Manage Jobs...</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-6">
          <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-text-main">Role details</h2>

            <div className="space-y-1.5">
              <label htmlFor="post-title" className="block text-sm font-medium text-text-main">
                Job title <span className="text-danger">*</span>
              </label>
              <input
                ref={titleRef}
                id="post-title"
                type="text"
                required
                maxLength={120}
                value={title}
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={fieldErrors.title ? 'post-title-error' : undefined}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: undefined }));
                }}
                placeholder="e.g. Senior Frontend Engineer"
                className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary ${
                  fieldErrors.title ? 'border-danger' : 'border-border'
                }`}
              />
              {fieldErrors.title && (
                <p id="post-title-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.title}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="post-dept" className="block text-sm font-medium text-text-main">
                  Department <span className="text-danger">*</span>
                </label>
                <input
                  ref={deptRef}
                  id="post-dept"
                  type="text"
                  required
                  value={department}
                  aria-invalid={Boolean(fieldErrors.department)}
                  aria-describedby={fieldErrors.department ? 'post-dept-error' : undefined}
                  onChange={(e) => {
                    setDepartment(e.target.value);
                    if (fieldErrors.department) {
                      setFieldErrors((prev) => ({ ...prev, department: undefined }));
                    }
                  }}
                  placeholder="e.g. Engineering"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary ${
                    fieldErrors.department ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.department && (
                  <p id="post-dept-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.department}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="post-location" className="block text-sm font-medium text-text-main">
                  Location <span className="text-danger">*</span>
                </label>
                <input
                  ref={locationRef}
                  id="post-location"
                  type="text"
                  required
                  value={location}
                  aria-invalid={Boolean(fieldErrors.location)}
                  aria-describedby={fieldErrors.location ? 'post-location-error' : undefined}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    if (fieldErrors.location) {
                      setFieldErrors((prev) => ({ ...prev, location: undefined }));
                    }
                  }}
                  placeholder="e.g. Remote, US"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary ${
                    fieldErrors.location ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.location && (
                  <p id="post-location-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.location}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="post-type" className="block text-sm font-medium text-text-main">
                  Employment type
                </label>
                <select
                  id="post-type"
                  value={jobType}
                  onChange={(e) => setJobType(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
                >
                  {JOB_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="post-salary" className="block text-sm font-medium text-text-main">
                  Salary range <span className="text-xs font-normal text-text-muted">(optional)</span>
                </label>
                <input
                  ref={salaryRef}
                  id="post-salary"
                  type="text"
                  value={salaryRange}
                  aria-invalid={Boolean(fieldErrors.salaryRange)}
                  aria-describedby={fieldErrors.salaryRange ? 'post-salary-error' : undefined}
                  onChange={(e) => {
                    setSalaryRange(e.target.value);
                    if (fieldErrors.salaryRange) {
                      setFieldErrors((prev) => ({ ...prev, salaryRange: undefined }));
                    }
                  }}
                  placeholder="e.g. ₹18L–₹26L"
                  className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary ${
                    fieldErrors.salaryRange ? 'border-danger' : 'border-border'
                  }`}
                />
                {fieldErrors.salaryRange && (
                  <p id="post-salary-error" role="alert" className="text-xs text-danger">
                    {fieldErrors.salaryRange}
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-text-main">Description & skills</h2>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="post-desc" className="block text-sm font-medium text-text-main">
                  Job description <span className="text-danger">*</span>
                </label>
                <span className="text-xs font-mono text-text-muted tabular-nums">
                  {description.length}/5000
                </span>
              </div>
              <textarea
                ref={descRef}
                id="post-desc"
                rows={6}
                required
                maxLength={5000}
                value={description}
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? 'post-desc-error' : undefined}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (fieldErrors.description) {
                    setFieldErrors((prev) => ({ ...prev, description: undefined }));
                  }
                }}
                placeholder="Outline responsibilities, required qualifications, and team context."
                className={`w-full px-3.5 py-2.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary resize-y ${
                  fieldErrors.description ? 'border-danger' : 'border-border'
                }`}
              />
              {fieldErrors.description && (
                <p id="post-desc-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.description}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="post-skill" className="block text-sm font-medium text-text-main">
                Required skills <span className="text-danger">*</span>
              </label>
              <div className="flex gap-2 max-w-md">
                <input
                  ref={skillRef}
                  id="post-skill"
                  type="text"
                  value={skillInput}
                  aria-invalid={Boolean(fieldErrors.skills)}
                  aria-describedby={fieldErrors.skills ? 'post-skills-error' : undefined}
                  onChange={(e) => {
                    setSkillInput(e.target.value);
                    if (skillFeedback) setSkillFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSkill();
                    }
                  }}
                  placeholder="Add a skill and press Enter"
                  className={`flex-1 h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary ${
                    fieldErrors.skills ? 'border-danger' : 'border-border'
                  }`}
                />
                <button
                  type="button"
                  onClick={addSkill}
                  className="h-10 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>
              {fieldErrors.skills && (
                <p id="post-skills-error" role="alert" className="text-xs text-danger">
                  {fieldErrors.skills}
                </p>
              )}
              <div aria-live="polite" className="min-h-[1rem]">
                {skillFeedback && !fieldErrors.skills && (
                  <p
                    className={`text-xs ${
                      skillFeedback.ok ? 'text-text-muted' : 'text-danger'
                    }`}
                  >
                    {skillFeedback.message}
                  </p>
                )}
              </div>
              {skills.length === 0 ? (
                <p className="text-xs text-text-muted">No skills added yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-surface-subtle border border-border text-xs font-medium text-text-main"
                    >
                      {skill}
                      <button
                        type="button"
                        onClick={() => removeSkill(skill)}
                        aria-label={`Remove ${skill}`}
                        className="text-text-muted hover:text-danger cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Live Preview (shows only entered values + neutral placeholders) */}
        <aside className="lg:col-span-4">
          <div className="bg-surface/95 border border-border rounded-xl p-6 space-y-4 sticky top-24">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <span className="text-xs font-medium text-text-muted">Candidate listing preview</span>
              <span className="text-xs text-text-muted">Pending approval</span>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-semibold text-text-main">
                {title.trim() || 'Job title'}
              </h3>
              <p className="text-xs text-text-muted">
                {department.trim() || 'Department'} — {location.trim() || 'Location'}, {jobType}
              </p>
              {salaryRange.trim() ? (
                <p className="text-sm font-mono font-semibold text-text-main pt-0.5 tabular-nums">
                  {salaryRange.trim()}
                </p>
              ) : (
                <p className="text-xs text-text-muted pt-0.5">Salary range not provided</p>
              )}
            </div>
            <p className="text-sm text-text-muted leading-relaxed line-clamp-6">
              {description.trim() || 'Entered job description will appear here.'}
            </p>
            <div className="text-xs text-text-muted pt-3 border-t border-border">
              {skills.length > 0 ? (
                <>
                  Skills: <span className="text-text-main">{skills.join(', ')}</span>
                </>
              ) : (
                'No required skills added yet.'
              )}
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}
