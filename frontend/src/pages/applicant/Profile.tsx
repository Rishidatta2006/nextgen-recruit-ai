import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Trash2,
  Plus,
  X,
  CheckCircle2,
  AlertCircle,
  FileText,
  RefreshCw,
} from 'lucide-react';
import {
  ACCEPTED_RESUME_EXTENSIONS,
  calculateProfileCompletion,
  useApplicantData,
} from '../../context/applicantDataContextValue';
import { useAuth } from '../../context/authContextValue';
import {
  createApplicantProfile,
  downloadOwnResume,
  fetchApplicantProfile,
  updateApplicantProfile,
  uploadApplicantResume,
  validatePdfResumeFile,
} from '../../services/applicantService';
import { normalizeApiError } from '../../services/apiErrors';
import { calculateRealProfileCompletion } from '../../utils/profileCompletion';
import {
  parseSkillsCsv,
  serializeSkillsCsv,
  type ApplicantProfileRecord,
} from '../../types/applicant';
import { formatCalendarDate, formatFileSize } from '../../lib/dateFormat';
import { PreviewNotice } from '../../components/applicant/StatusBadge';

const MAX_EDUCATION_LEN = 200;
const MAX_EXPERIENCE_LEN = 100;

/**
 * Authenticated production Applicant Profile backed by GET/POST/PUT /applicant/profile
 * and POST /applicant/upload-resume (PDF only, max 5 MiB).
 */
export function LiveApplicantProfile() {
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const educationRef = useRef<HTMLInputElement>(null);
  const experienceRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const uploadingRef = useRef(false);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const activeUserIdRef = useRef<number | undefined>(user?.user_id);

  useEffect(() => {
    mountedRef.current = true;
    activeUserIdRef.current = user?.user_id;
    return () => {
      mountedRef.current = false;
    };
  }, [user?.user_id]);

  const [savedProfile, setSavedProfile] = useState<ApplicantProfileRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [education, setEducation] = useState('');
  const [experience, setExperience] = useState('');
  const [certifications, setCertifications] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');

  const [fieldErrors, setFieldErrors] = useState<{
    education?: string;
    experience?: string;
    skills?: string;
  }>({});
  const [skillFeedback, setSkillFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [resumeFeedback, setResumeFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const applySavedProfileToForm = useCallback((record: ApplicantProfileRecord | null) => {
    setSavedProfile(record);
    setEducation(record?.education ?? '');
    setExperience(record?.experience ?? '');
    setCertifications(record?.certifications ?? '');
    setSkills(parseSkillsCsv(record?.skills));
    setFieldErrors({});
  }, []);

  const loadProfile = useCallback(
    async (signal?: AbortSignal) => {
      const reqId = (requestIdRef.current += 1);
      setLoading(true);
      setLoadError(null);
      try {
        const record = await fetchApplicantProfile(signal);
        if (signal?.aborted || requestIdRef.current !== reqId) return;
        applySavedProfileToForm(record);
      } catch (err) {
        if (signal?.aborted || requestIdRef.current !== reqId) return;
        setSavedProfile(null);
        setLoadError(normalizeApiError(err).message);
      } finally {
        if (!signal?.aborted && requestIdRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [applySavedProfileToForm]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      setSavedProfile(null);
      void loadProfile(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [loadProfile, user?.user_id]);

  // Derived strictly from SAVED backend data (matches Dashboard exactly).
  const savedCompletion = useMemo(
    () => calculateRealProfileCompletion(user, savedProfile),
    [user, savedProfile]
  );

  const hasUnsavedChanges = useMemo(() => {
    return (
      education.trim() !== (savedProfile?.education ?? '').trim() ||
      experience.trim() !== (savedProfile?.experience ?? '').trim() ||
      certifications.trim() !== (savedProfile?.certifications ?? '').trim() ||
      serializeSkillsCsv(skills) !== serializeSkillsCsv(parseSkillsCsv(savedProfile?.skills))
    );
  }, [education, experience, certifications, skills, savedProfile]);

  const handleAddSkill = () => {
    const trimmed = skillInput.trim();
    if (!trimmed) {
      setSkillFeedback({ ok: false, message: 'Enter a skill name before adding.' });
      return;
    }
    const exists = skills.some((item) => item.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      setSkillFeedback({ ok: false, message: `"${trimmed}" is already in your skills list.` });
      return;
    }
    setSkills((prev) => [...prev, trimmed]);
    setSkillInput('');
    setSkillFeedback({ ok: true, message: `Added "${trimmed}". Save changes to persist.` });
    if (fieldErrors.skills) setFieldErrors((prev) => ({ ...prev, skills: undefined }));
    if (saveFeedback) setSaveFeedback(null);
  };

  const handleRemoveSkill = (skill: string) => {
    setSkills((prev) => prev.filter((item) => item !== skill));
    setSkillFeedback({ ok: true, message: `Removed "${skill}". Save changes to persist.` });
    if (saveFeedback) setSaveFeedback(null);
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (savingRef.current || loading) return;

    setSaveFeedback(null);
    const trimmedEdu = education.trim();
    const trimmedExp = experience.trim();
    const trimmedCerts = certifications.trim();
    const skillsCsv = serializeSkillsCsv(skills);

    const nextErrors: { education?: string; experience?: string; skills?: string } = {};
    if (!trimmedEdu) {
      nextErrors.education = 'Enter your education.';
    } else if (trimmedEdu.length > MAX_EDUCATION_LEN) {
      nextErrors.education = `Education must be ${MAX_EDUCATION_LEN} characters or fewer.`;
    }
    if (!trimmedExp) {
      nextErrors.experience = 'Enter your experience.';
    } else if (trimmedExp.length > MAX_EXPERIENCE_LEN) {
      nextErrors.experience = `Experience must be ${MAX_EXPERIENCE_LEN} characters or fewer.`;
    }
    if (!skillsCsv) {
      nextErrors.skills = 'Add at least one skill.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.education) educationRef.current?.focus();
      else if (nextErrors.experience) experienceRef.current?.focus();
      return;
    }

    setFieldErrors({});
    savingRef.current = true;
    setSaving(true);
    const submitUserId = activeUserIdRef.current;

    try {
      const payload = {
        education: trimmedEdu,
        experience: trimmedExp,
        skills: skillsCsv,
        certifications: trimmedCerts || null,
      };
      const message = savedProfile
        ? await updateApplicantProfile(payload)
        : await createApplicantProfile(payload);

      if (!mountedRef.current || activeUserIdRef.current !== submitUserId) return;
      const refreshed = await fetchApplicantProfile();
      if (!mountedRef.current || activeUserIdRef.current !== submitUserId) return;
      applySavedProfileToForm(refreshed);
      setSaveFeedback({ ok: true, message });
    } catch (err) {
      if (!mountedRef.current || activeUserIdRef.current !== submitUserId) return;
      const normalized = normalizeApiError(err);
      setSaveFeedback({ ok: false, message: normalized.message });
    } finally {
      savingRef.current = false;
      if (mountedRef.current && activeUserIdRef.current === submitUserId) {
        setSaving(false);
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingRef.current) return;

    if (!savedProfile) {
      setResumeFeedback({
        ok: false,
        message: 'Save your profile first before uploading a PDF resume.',
      });
      return;
    }

    const clientError = validatePdfResumeFile(file);
    if (clientError) {
      setResumeFeedback({ ok: false, message: clientError });
      return;
    }

    uploadingRef.current = true;
    setUploading(true);
    setResumeFeedback(null);
    const uploadUserId = activeUserIdRef.current;

    try {
      const message = await uploadApplicantResume(file);
      if (!mountedRef.current || activeUserIdRef.current !== uploadUserId) return;
      const refreshed = await fetchApplicantProfile();
      if (!mountedRef.current || activeUserIdRef.current !== uploadUserId) return;
      setSavedProfile(refreshed);
      setResumeFeedback({ ok: true, message });
    } catch (err) {
      if (!mountedRef.current || activeUserIdRef.current !== uploadUserId) return;
      // Preserve previously displayed saved resume state on failed replacement.
      setResumeFeedback({ ok: false, message: normalizeApiError(err).message });
    } finally {
      uploadingRef.current = false;
      if (mountedRef.current && activeUserIdRef.current === uploadUserId) {
        setUploading(false);
      }
    }
  };

  if (loading && !savedProfile && !loadError) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3">
        <div
          className="w-6 h-6 rounded-full border-2 border-border border-t-primary animate-spin"
          aria-label="Loading profile"
        />
        <p className="text-sm text-text-muted">Loading profile...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-4xl bg-surface/95 border border-danger/30 rounded-xl p-10 text-center space-y-4">
        <AlertCircle className="w-6 h-6 text-danger mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-text-main">Unable to load profile</h1>
          <p className="text-sm text-text-muted">{loadError}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadProfile()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const hasResume = Boolean(savedProfile?.resume_path?.trim());

  return (
    <form onSubmit={(e) => void handleSave(e)} noValidate aria-busy={saving} className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Candidate profile
          </h1>
          <p className="text-sm text-text-muted">
            Manage your education, experience, skills, optional certifications, and PDF resume.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {hasUnsavedChanges && !saving && (
            <span className="text-xs font-medium text-warning whitespace-nowrap">
              Unsaved changes
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            aria-busy={saving}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            {saving ? 'Saving...' : savedProfile ? 'Save changes' : 'Create profile'}
          </button>
        </div>
      </div>

      {!savedProfile && (
        <div
          role="status"
          className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-text-main"
        >
          No applicant profile has been created yet. Complete Education, Experience, and Skills
          below and save to enable resume uploads and job applications.
        </div>
      )}

      {saveFeedback && (
        <div
          role={saveFeedback.ok ? 'status' : 'alert'}
          aria-live="polite"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm ${
            saveFeedback.ok
              ? 'border-success/25 bg-success/10 text-success'
              : 'border-danger/25 bg-danger/10 text-danger'
          }`}
        >
          {saveFeedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{saveFeedback.message}</span>
        </div>
      )}

      {/* Saved Profile Completion (shared formula with Dashboard) */}
      <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-2.5">
        <div className="flex items-center justify-between text-sm">
          <h2 className="font-semibold text-text-main">Saved profile completeness</h2>
          <span className="font-mono font-semibold text-text-main tabular-nums">
            {savedCompletion.percent}%
          </span>
        </div>
        <div
          className="h-2 rounded-full bg-surface-subtle overflow-hidden"
          role="progressbar"
          aria-valuenow={savedCompletion.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Saved profile completeness"
        >
          <div
            className="h-full bg-primary rounded-full transition-[width] duration-300"
            style={{ width: `${savedCompletion.percent}%` }}
          />
        </div>
        <p className="text-xs text-text-muted">
          {savedCompletion.missingFields.length === 0
            ? `All ${savedCompletion.totalCount} required saved fields are complete.`
            : `${savedCompletion.completedCount} of ${savedCompletion.totalCount} saved — missing: ${savedCompletion.missingFields.join(', ')}.`}
        </p>
        <p className="text-[11px] text-text-muted">
          Calculated from saved backend data only (Account name, Account email, Education,
          Experience, Skills, and PDF Resume). Certifications are optional and excluded. Resume
          upload is optional when applying.
        </p>
      </section>

      {/* Account Information (read-only from AuthProvider) */}
      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-text-main">Account details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="live-profile-name" className="block text-sm font-medium text-text-main">
                Account name
              </label>
              <span className="text-xs text-text-muted">Read-only</span>
            </div>
            <input
              id="live-profile-name"
              type="text"
              value={user?.name ?? ''}
              readOnly
              className="w-full h-10 px-3.5 rounded-lg bg-surface-subtle border border-border text-sm text-text-muted cursor-not-allowed"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="live-profile-email" className="block text-sm font-medium text-text-main">
                Email address
              </label>
              <span className="text-xs text-text-muted">Read-only</span>
            </div>
            <input
              id="live-profile-email"
              type="email"
              value={user?.email ?? ''}
              readOnly
              className="w-full h-10 px-3.5 rounded-lg bg-surface-subtle border border-border text-sm text-text-muted cursor-not-allowed"
            />
          </div>
        </div>
        <p className="text-xs text-text-muted">
          Profile headline, location, and summary fields are not supported by the current backend
          schema and are deferred from this form.
        </p>
      </section>

      {/* Editable Backend Profile Fields */}
      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-text-main">Qualifications</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="live-profile-edu" className="block text-sm font-medium text-text-main">
                Education <span className="text-danger">*</span>
              </label>
              <span className="text-xs text-text-muted font-mono tabular-nums">
                {education.length}/{MAX_EDUCATION_LEN}
              </span>
            </div>
            <input
              ref={educationRef}
              id="live-profile-edu"
              type="text"
              maxLength={MAX_EDUCATION_LEN}
              required
              value={education}
              aria-invalid={Boolean(fieldErrors.education)}
              aria-describedby={fieldErrors.education ? 'live-edu-error' : undefined}
              onChange={(e) => {
                setEducation(e.target.value);
                if (fieldErrors.education) setFieldErrors((prev) => ({ ...prev, education: undefined }));
                if (saveFeedback) setSaveFeedback(null);
              }}
              placeholder="e.g. B.Tech Computer Science"
              className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary ${
                fieldErrors.education ? 'border-danger' : 'border-border'
              }`}
            />
            {fieldErrors.education && (
              <p id="live-edu-error" role="alert" className="text-xs text-danger">
                {fieldErrors.education}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="live-profile-exp" className="block text-sm font-medium text-text-main">
                Experience <span className="text-danger">*</span>
              </label>
              <span className="text-xs text-text-muted font-mono tabular-nums">
                {experience.length}/{MAX_EXPERIENCE_LEN}
              </span>
            </div>
            <input
              ref={experienceRef}
              id="live-profile-exp"
              type="text"
              maxLength={MAX_EXPERIENCE_LEN}
              required
              value={experience}
              aria-invalid={Boolean(fieldErrors.experience)}
              aria-describedby={fieldErrors.experience ? 'live-exp-error' : undefined}
              onChange={(e) => {
                setExperience(e.target.value);
                if (fieldErrors.experience) setFieldErrors((prev) => ({ ...prev, experience: undefined }));
                if (saveFeedback) setSaveFeedback(null);
              }}
              placeholder="e.g. 2 years frontend engineering"
              className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary ${
                fieldErrors.experience ? 'border-danger' : 'border-border'
              }`}
            />
            {fieldErrors.experience && (
              <p id="live-exp-error" role="alert" className="text-xs text-danger">
                {fieldErrors.experience}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="live-profile-certs" className="block text-sm font-medium text-text-main">
            Certifications <span className="text-xs font-normal text-text-muted">(optional)</span>
          </label>
          <textarea
            id="live-profile-certs"
            rows={2}
            value={certifications}
            onChange={(e) => {
              setCertifications(e.target.value);
              if (saveFeedback) setSaveFeedback(null);
            }}
            placeholder="Optional comma-separated certifications"
            className="w-full px-3.5 py-2.5 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary resize-y"
          />
        </div>
      </section>

      {/* Skills */}
      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-text-main">
            Skills <span className="text-danger">*</span>
          </h2>
          <p className="text-xs text-text-muted">
            Press Enter or click Add. Saved as a comma-separated list. Duplicates are ignored.
          </p>
        </div>
        <div className="flex gap-2 max-w-md">
          <label htmlFor="live-skill-input" className="sr-only">
            Add a skill
          </label>
          <input
            id="live-skill-input"
            type="text"
            value={skillInput}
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
            placeholder="Add a skill (e.g. FastAPI)"
            className="flex-1 h-10 px-3.5 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
          />
          <button
            type="button"
            onClick={handleAddSkill}
            className="h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {fieldErrors.skills && (
          <p role="alert" className="text-xs text-danger">
            {fieldErrors.skills}
          </p>
        )}

        <div aria-live="polite" className="min-h-[1rem]">
          {skillFeedback && (
            <p className={`text-xs ${skillFeedback.ok ? 'text-text-muted' : 'text-danger'}`}>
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-subtle border border-border text-xs font-medium text-text-main"
              >
                {skill}
                <button
                  type="button"
                  onClick={() => handleRemoveSkill(skill)}
                  aria-label={`Remove ${skill}`}
                  className="text-text-muted hover:text-danger transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* PDF-Only Resume Upload */}
      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-text-main">Resume (PDF only)</h2>
            <p className="text-xs text-text-muted mt-0.5">
              Accepted format: PDF (.pdf) up to 5 MB. Resume replacement and authenticated download
              are supported.
            </p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={!savedProfile || uploading}
            aria-busy={uploading}
            onClick={() => fileRef.current?.click()}
            className="px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer w-fit"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {uploading ? 'Uploading...' : hasResume ? 'Replace resume' : 'Upload PDF resume'}
            </span>
          </button>
        </div>

        {!savedProfile && (
          <p className="text-xs text-text-muted">
            Save your profile above before uploading a PDF resume.
          </p>
        )}

        {resumeFeedback && (
          <div
            role={resumeFeedback.ok ? 'status' : 'alert'}
            aria-live="polite"
            className={`flex items-start gap-2 px-3.5 py-2.5 rounded-lg border text-xs ${
              resumeFeedback.ok
                ? 'border-success/25 bg-success/10 text-success'
                : 'border-danger/25 bg-danger/10 text-danger'
            }`}
          >
            {resumeFeedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{resumeFeedback.message}</span>
          </div>
        )}

        {hasResume ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-surface-subtle border border-border">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-text-main">PDF resume uploaded</div>
                <div className="text-xs text-text-muted">
                  Stored on the server for your account. Upload a new PDF to replace it.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setResumeFeedback(null);
                void downloadOwnResume().catch((err) => {
                  setResumeFeedback({
                    ok: false,
                    message: normalizeApiError(err).message,
                  });
                });
              }}
              className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              Download PDF
            </button>
          </div>
        ) : (
          <div className="px-4 py-6 rounded-lg border border-dashed border-border text-center text-sm text-text-muted">
            No resume uploaded yet.
          </div>
        )}
      </section>
    </form>
  );
}

/**
 * Development-only preview Profile using synthetic ApplicantDataContext.
 */
export default function Profile() {
  const { profile, updateProfile, setResumeFromFile, removeResume } = useApplicantData();
  const fileRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);

  const [name, setName] = useState(profile.name);
  const [title, setTitle] = useState(profile.title);
  const [location, setLocation] = useState(profile.location);
  const [summary, setSummary] = useState(profile.summary);
  const [skills, setSkills] = useState<string[]>(profile.skills);
  const [skillInput, setSkillInput] = useState('');
  const [skillFeedback, setSkillFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [resumeFeedback, setResumeFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const completion = useMemo(
    () =>
      calculateProfileCompletion({
        ...profile,
        name,
        title,
        location,
        summary,
        skills,
      }),
    [profile, name, title, location, summary, skills]
  );

  const hasUnsavedChanges = useMemo(() => {
    const sameSkills =
      skills.length === profile.skills.length &&
      skills.every((s, idx) => s === profile.skills[idx]);
    return (
      name !== profile.name ||
      title !== profile.title ||
      location !== profile.location ||
      summary !== profile.summary ||
      !sameSkills
    );
  }, [name, title, location, summary, skills, profile]);

  const handleAddSkill = () => {
    const trimmed = skillInput.trim();
    if (!trimmed) {
      setSkillFeedback({ ok: false, message: 'Enter a skill name before adding.' });
      return;
    }

    const exists = skills.some((item) => item.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      setSkillFeedback({ ok: false, message: `"${trimmed}" is already in your skills list.` });
      return;
    }

    setSkills((prev) => [...prev, trimmed]);
    setSkillInput('');
    setSkillFeedback({ ok: true, message: `Added "${trimmed}".` });
    setSaveFeedback(null);
  };

  const handleRemoveSkill = (skill: string) => {
    setSkills((prev) => prev.filter((item) => item !== skill));
    setSkillFeedback({ ok: true, message: `Removed "${skill}".` });
    setSaveFeedback(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setResumeFeedback(setResumeFromFile(file));
  };

  const handleRemoveResume = () => {
    removeResume();
    setResumeFeedback({ ok: true, message: 'Resume removed for this session.' });
  };

  const handleSave = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;

    setSaveFeedback(null);
    if (!name.trim()) {
      setNameError('Enter your full name.');
      nameRef.current?.focus();
      return;
    }

    setNameError(null);
    setSaving(true);
    saveTimerRef.current = window.setTimeout(() => {
      const result = updateProfile({ name, title, location, summary, skills });
      setSaving(false);
      setSaveFeedback(result);
    }, 250);
  };

  return (
    <form onSubmit={handleSave} noValidate aria-busy={saving} className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Candidate profile
          </h1>
          <p className="text-sm text-text-muted">
            Manage your profile details, resume document, and listed skills.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {hasUnsavedChanges && !saving && (
            <span className="text-xs font-medium text-warning whitespace-nowrap">
              Unsaved changes
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            aria-busy={saving}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </div>

      <PreviewNotice message="Profile edits and resume selection persist only in this preview session until connected to the backend API." />

      {saveFeedback && (
        <div
          role={saveFeedback.ok ? 'status' : 'alert'}
          aria-live="polite"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm ${
            saveFeedback.ok
              ? 'border-success/25 bg-success/10 text-success'
              : 'border-danger/25 bg-danger/10 text-danger'
          }`}
        >
          {saveFeedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{saveFeedback.message}</span>
        </div>
      )}

      <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-2.5">
        <div className="flex items-center justify-between text-sm">
          <h2 className="font-semibold text-text-main">Profile completeness</h2>
          <span className="font-mono font-semibold text-text-main tabular-nums">
            {completion.percent}%
          </span>
        </div>
        <div
          className="h-2 rounded-full bg-surface-subtle overflow-hidden"
          role="progressbar"
          aria-valuenow={completion.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Profile completeness"
        >
          <div
            className="h-full bg-primary rounded-full transition-[width] duration-300"
            style={{ width: `${completion.percent}%` }}
          />
        </div>
        <p className="text-xs text-text-muted">
          {completion.missingFields.length === 0
            ? `All ${completion.totalCount} tracked profile fields are filled.`
            : `${completion.completedCount} of ${completion.totalCount} completed — missing: ${completion.missingFields.join(', ')}.`}
        </p>
      </section>

      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-text-main">Personal information</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="profile-name" className="block text-sm font-medium text-text-main">
              Full name <span className="text-danger">*</span>
            </label>
            <input
              ref={nameRef}
              id="profile-name"
              type="text"
              autoComplete="name"
              required
              value={name}
              aria-invalid={Boolean(nameError)}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
                if (saveFeedback) setSaveFeedback(null);
              }}
              className={`w-full h-10 px-3.5 rounded-lg bg-bg border text-sm text-text-main focus:border-primary ${
                nameError ? 'border-danger' : 'border-border'
              }`}
            />
            {nameError && (
              <p role="alert" className="text-xs text-danger">
                {nameError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="profile-email" className="block text-sm font-medium text-text-main">
                Email address
              </label>
              <span className="text-xs text-text-muted">Read-only</span>
            </div>
            <input
              id="profile-email"
              type="email"
              value={profile.email}
              readOnly
              className="w-full h-10 px-3.5 rounded-lg bg-surface-subtle border border-border text-sm text-text-muted cursor-not-allowed"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-title" className="block text-sm font-medium text-text-main">
              Headline
            </label>
            <input
              id="profile-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (saveFeedback) setSaveFeedback(null);
              }}
              placeholder="e.g. Senior Frontend Engineer"
              className="w-full h-10 px-3.5 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="profile-location" className="block text-sm font-medium text-text-main">
              Location
            </label>
            <input
              id="profile-location"
              type="text"
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                if (saveFeedback) setSaveFeedback(null);
              }}
              placeholder="e.g. Remote, US"
              className="w-full h-10 px-3.5 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="profile-summary" className="block text-sm font-medium text-text-main">
            Summary
          </label>
          <textarea
            id="profile-summary"
            rows={4}
            value={summary}
            onChange={(e) => {
              setSummary(e.target.value);
              if (saveFeedback) setSaveFeedback(null);
            }}
            placeholder="Summarize your technical focus and relevant experience."
            className="w-full px-3.5 py-2.5 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary resize-y"
          />
        </div>
      </section>

      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-text-main">Resume</h2>
            <p className="text-xs text-text-muted mt-0.5">
              Supported formats: {ACCEPTED_RESUME_EXTENSIONS.join(', ').toUpperCase()} (max 5 MB in preview).
            </p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPTED_RESUME_EXTENSIONS.join(',')}
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer w-fit"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{profile.resume ? 'Replace resume' : 'Upload resume'}</span>
          </button>
        </div>

        {resumeFeedback && (
          <div
            role={resumeFeedback.ok ? 'status' : 'alert'}
            className={`flex items-start gap-2 px-3.5 py-2.5 rounded-lg border text-xs ${
              resumeFeedback.ok
                ? 'border-success/25 bg-success/10 text-success'
                : 'border-danger/25 bg-danger/10 text-danger'
            }`}
          >
            {resumeFeedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{resumeFeedback.message}</span>
          </div>
        )}

        {profile.resume ? (
          <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-lg bg-surface-subtle border border-border">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-text-main truncate">{profile.resume.name}</div>
                <div className="text-xs text-text-muted">
                  {profile.resume.typeLabel}, {formatFileSize(profile.resume.sizeBytes)}, added{' '}
                  {formatCalendarDate(profile.resume.uploadedAt)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRemoveResume}
              aria-label={`Remove ${profile.resume.name}`}
              className="p-1.5 rounded-md text-text-muted hover:text-danger hover:bg-danger/10 transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="px-4 py-6 rounded-lg border border-dashed border-border text-center text-sm text-text-muted">
            No resume uploaded yet.
          </div>
        )}
      </section>

      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-text-main">Skills</h2>
          <p className="text-xs text-text-muted">
            Press Enter or click Add to include a skill. Duplicates are ignored.
          </p>
        </div>
        <div className="flex gap-2 max-w-md">
          <label htmlFor="profile-skill-input" className="sr-only">
            Add a skill
          </label>
          <input
            id="profile-skill-input"
            type="text"
            value={skillInput}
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
            placeholder="Add a skill (e.g. GraphQL)"
            className="flex-1 h-10 px-3.5 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
          />
          <button
            type="button"
            onClick={handleAddSkill}
            className="h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        <div aria-live="polite" className="min-h-[1rem]">
          {skillFeedback && (
            <p className={`text-xs ${skillFeedback.ok ? 'text-text-muted' : 'text-danger'}`}>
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-subtle border border-border text-xs font-medium text-text-main"
              >
                {skill}
                <button
                  type="button"
                  onClick={() => handleRemoveSkill(skill)}
                  aria-label={`Remove ${skill}`}
                  className="text-text-muted hover:text-danger transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>
    </form>
  );
}
