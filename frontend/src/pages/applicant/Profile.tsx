import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Trash2,
  Plus,
  X,
  CheckCircle2,
  AlertCircle,
  FileText,
} from 'lucide-react';
import {
  ACCEPTED_RESUME_EXTENSIONS,
  calculateProfileCompletion,
  useApplicantData,
} from '../../context/ApplicantDataContext';
import { formatCalendarDate, formatFileSize } from '../../lib/dateFormat';
import { PreviewNotice } from '../../components/applicant/StatusBadge';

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
  const [skillFeedback, setSkillFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [resumeFeedback, setResumeFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );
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

  // Same completion formula used by the Applicant Dashboard.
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
    // Reset input so selecting the same file again still triggers onChange.
    e.target.value = '';
    if (!file) return;

    const result = setResumeFromFile(file);
    setResumeFeedback(result);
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

    // Replace with FastAPI profile PATCH/PUT request when backend endpoints are wired.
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

      {/* Profile Completion (shared calculation with Dashboard) */}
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
            : `${completion.completedCount} of ${completion.totalCount} completed — missing: ${completion.missingFields.join(
                ', '
              )}.`}
        </p>
      </section>

      {/* Personal Information */}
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
              aria-describedby={nameError ? 'profile-name-error' : undefined}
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
              <p id="profile-name-error" role="alert" className="text-xs text-danger">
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
              aria-describedby="profile-email-note"
              className="w-full h-10 px-3.5 rounded-lg bg-surface-subtle border border-border text-sm text-text-muted cursor-not-allowed"
            />
            <p id="profile-email-note" className="text-xs text-text-muted">
              Managed by your account sign-in credentials.
            </p>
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

      {/* Resume */}
      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-text-main">Resume</h2>
            <p className="text-xs text-text-muted mt-0.5">
              Supported formats: {ACCEPTED_RESUME_EXTENSIONS.join(', ').toUpperCase()} (max 5 MB in
              preview).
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

        {profile.resume ? (
          <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-lg bg-surface-subtle border border-border">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-text-main truncate">
                  {profile.resume.name}
                </div>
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

      {/* Skills */}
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
