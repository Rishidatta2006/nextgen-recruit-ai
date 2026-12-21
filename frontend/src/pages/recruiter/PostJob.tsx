import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Plus, X, CheckCircle2 } from 'lucide-react';
import { useRecruiterData } from '../../context/RecruiterDataContext';
import { PreviewNotice } from '../../components/applicant/StatusBadge';
import { resolvePortalPath } from '../../lib/portalPath';

const JOB_TYPES = ['Full-time', 'Hybrid', 'Part-time', 'Contract', 'Internship'];

interface PostJobErrors {
  title?: string;
  department?: string;
  location?: string;
  salaryRange?: string;
  description?: string;
  skills?: string;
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
