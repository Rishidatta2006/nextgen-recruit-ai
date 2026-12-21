import { createContext, useContext } from 'react';

export type ApplicationStatus =
  | 'Applied'
  | 'Under review'
  | 'Shortlisted'
  | 'Interview scheduled'
  | 'Rejected'
  | 'Withdrawn';

export interface ResumeInfo {
  name: string;
  sizeBytes: number;
  uploadedAt: string;
  typeLabel: string;
}

export interface ApplicantProfile {
  name: string;
  email: string;
  title: string;
  location: string;
  summary: string;
  skills: string[];
  resume: ResumeInfo | null;
  updatedAt: string;
}

export interface JobListing {
  id: string;
  title: string;
  company: string;
  location: string;
  arrangement: 'Remote' | 'Hybrid' | 'On-site';
  employmentType: 'Full-time' | 'Contract' | 'Part-time';
  experience: 'Mid-level' | 'Senior' | 'Staff';
  salaryMin: number;
  salaryLabel: string;
  postedAt: string;
  skills: string[];
  description: string;
}

export interface ApplicationRecord {
  id: string;
  jobId: string | null;
  role: string;
  company: string;
  location: string;
  appliedAt: string;
  updatedAt: string;
  status: ApplicationStatus;
  stageIndex: number;
  stageConfirmedThrough: number;
  note: string;
}

export interface ScheduledInterview {
  id: string;
  applicationId: string;
  role: string;
  company: string;
  scheduledStart: string;
  durationMinutes: number;
  timeZone: string;
  format: string;
  topics: string[];
  status: 'upcoming' | 'available' | 'completed' | 'unavailable';
}

export interface CompletedInterview {
  id: string;
  role: string;
  company: string;
  completedAt: string;
  score: number;
  strengths: string[];
  feedback: string;
}

export interface ProfileCompletionResult {
  percent: number;
  completedCount: number;
  totalCount: number;
  missingFields: string[];
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface ApplicantDataContextValue {
  isPreviewData: true;
  profile: ApplicantProfile;
  profileCompletion: ProfileCompletionResult;
  jobs: JobListing[];
  applications: ApplicationRecord[];
  savedJobIds: string[];
  appliedJobIds: string[];
  scheduledInterviews: ScheduledInterview[];
  completedInterviews: CompletedInterview[];
  toggleSaveJob: (jobId: string) => ActionResult;
  applyToJob: (jobId: string) => ActionResult;
  updateProfile: (
    patch: Pick<ApplicantProfile, 'name' | 'title' | 'location' | 'summary' | 'skills'>
  ) => ActionResult;
  setResumeFromFile: (file: File) => ActionResult;
  removeResume: () => void;
}

export const ACCEPTED_RESUME_EXTENSIONS = ['.pdf', '.doc', '.docx'] as const;
export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB preview limit

export function calculateProfileCompletion(profile: ApplicantProfile): ProfileCompletionResult {
  const checks: Array<{ label: string; complete: boolean }> = [
    { label: 'Full name', complete: profile.name.trim().length > 0 },
    { label: 'Email address', complete: profile.email.trim().length > 0 },
    { label: 'Headline', complete: profile.title.trim().length > 0 },
    { label: 'Location', complete: profile.location.trim().length > 0 },
    { label: 'Summary', complete: profile.summary.trim().length > 0 },
    { label: 'Skills', complete: profile.skills.length > 0 },
    { label: 'Resume', complete: profile.resume !== null },
  ];

  const completedCount = checks.filter((c) => c.complete).length;
  const totalCount = checks.length;
  const missingFields = checks.filter((c) => !c.complete).map((c) => c.label);
  const percent = Math.round((completedCount / totalCount) * 100);

  return { percent, completedCount, totalCount, missingFields };
}

export function getInitialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getFirstName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Candidate';
  return trimmed.split(/\s+/)[0];
}

export const ApplicantDataContext = createContext<ApplicantDataContextValue | null>(null);

export function useApplicantData(): ApplicantDataContextValue {
  const ctx = useContext(ApplicantDataContext);
  if (!ctx) {
    throw new Error('useApplicantData must be used inside ApplicantDataProvider');
  }
  return ctx;
}
