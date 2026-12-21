import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { daysAgoIso, futureLocalSlotIso, getLocalTimeZone } from '../lib/dateFormat';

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
  stageIndex: number; // 0: Applied, 1: Review, 2: Shortlisted, 3: Interview, 4: Decision
  stageConfirmedThrough: number; // Highest index confirmed completed by source record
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

export const ACCEPTED_RESUME_EXTENSIONS = ['.pdf', '.doc', '.docx'] as const;
export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB client-side validation limit

/**
 * Single source of truth for profile completion across Dashboard and Profile.
 * Evaluates only fields that actually exist and are editable/tracked in the form.
 */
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
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getFirstName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Candidate';
  return trimmed.split(/\s+/)[0];
}

// Preview fixtures — replace with FastAPI responses when backend endpoints are wired.
const INITIAL_TIME_ZONE = getLocalTimeZone();

const initialProfile: ApplicantProfile = {
  name: 'Koushik Rao',
  email: 'koushik.rao@example.com',
  title: 'Senior Frontend Engineer',
  location: 'Remote, US',
  summary:
    'Frontend engineer focused on React, TypeScript, accessible component systems, and reliable product delivery.',
  skills: ['React', 'TypeScript', 'Tailwind CSS', 'Node.js', 'Testing'],
  resume: {
    name: 'Koushik_Rao_Resume_2026.pdf',
    sizeBytes: 248 * 1024,
    uploadedAt: daysAgoIso(12),
    typeLabel: 'PDF',
  },
  updatedAt: daysAgoIso(12),
};

const initialJobs: JobListing[] = [
  {
    id: 'job-1',
    title: 'Senior Frontend Engineer',
    company: 'Northwind Systems',
    location: 'Remote, US',
    arrangement: 'Remote',
    employmentType: 'Full-time',
    experience: 'Senior',
    salaryMin: 2400000,
    salaryLabel: '₹24L–₹32L',
    postedAt: daysAgoIso(2),
    skills: ['React', 'TypeScript', 'Accessibility', 'Testing'],
    description:
      'Lead interface architecture for customer workflow tools, partnering closely with product design and backend engineers to deliver accessible, maintainable web experiences.',
  },
  {
    id: 'job-2',
    title: 'Full Stack Developer',
    company: 'Strata Labs',
    location: 'New York, NY',
    arrangement: 'Hybrid',
    employmentType: 'Full-time',
    experience: 'Mid-level',
    salaryMin: 1800000,
    salaryLabel: '₹18L–₹25L',
    postedAt: daysAgoIso(4),
    skills: ['React', 'Node.js', 'PostgreSQL', 'API Design'],
    description:
      'Build end-to-end features across our reporting web application and internal developer APIs, from schema design through responsive UI delivery.',
  },
  {
    id: 'job-3',
    title: 'Staff React Engineer',
    company: 'Linearity Corp',
    location: 'Remote, US',
    arrangement: 'Remote',
    employmentType: 'Full-time',
    experience: 'Staff',
    salaryMin: 3500000,
    salaryLabel: '₹35L–₹48L',
    postedAt: daysAgoIso(1),
    skills: ['React', 'Performance', 'Design Systems', 'TypeScript'],
    description:
      'Own frontend performance standards, shared component primitives, and technical mentorship across three product squads working on enterprise collaboration tools.',
  },
  {
    id: 'job-4',
    title: 'Design Systems Engineer',
    company: 'Verve Software',
    location: 'San Francisco, CA',
    arrangement: 'Hybrid',
    employmentType: 'Full-time',
    experience: 'Senior',
    salaryMin: 2200000,
    salaryLabel: '₹22L–₹30L',
    postedAt: daysAgoIso(6),
    skills: ['CSS', 'TypeScript', 'Figma', 'WCAG'],
    description:
      'Maintain and expand our shared UI kit used by web teams across analytics, billing, and administration portals with a focus on keyboard accessibility.',
  },
  {
    id: 'job-5',
    title: 'Backend Platform Engineer',
    company: 'Meridian Data',
    location: 'Austin, TX',
    arrangement: 'On-site',
    employmentType: 'Full-time',
    experience: 'Senior',
    salaryMin: 2600000,
    salaryLabel: '₹26L–₹35L',
    postedAt: daysAgoIso(5),
    skills: ['Python', 'FastAPI', 'PostgreSQL', 'Docker'],
    description:
      'Design reliable ingestion services and asynchronous evaluation pipelines powering recruitment workflow APIs and reporting exports.',
  },
  {
    id: 'job-6',
    title: 'Frontend Consultant',
    company: 'Beacon Health',
    location: 'Remote, US',
    arrangement: 'Remote',
    employmentType: 'Contract',
    experience: 'Mid-level',
    salaryMin: 1600000,
    salaryLabel: '₹16L–₹22L eq.',
    postedAt: daysAgoIso(9),
    skills: ['React', 'Tailwind CSS', 'REST APIs'],
    description:
      'Support a six-month modernization effort migrating legacy clinical scheduling screens to React and accessible TypeScript components.',
  },
];

const initialApplications: ApplicationRecord[] = [
  {
    id: 'APP-1042',
    jobId: 'job-1',
    role: 'Senior Frontend Engineer',
    company: 'Northwind Systems',
    location: 'Remote, US',
    appliedAt: daysAgoIso(8),
    updatedAt: daysAgoIso(2),
    status: 'Interview scheduled',
    stageIndex: 3,
    stageConfirmedThrough: 2,
    note: 'Technical interview is scheduled. Focus areas listed by the hiring team include React architecture, performance debugging, and accessibility.',
  },
  {
    id: 'APP-1039',
    jobId: 'job-2',
    role: 'Full Stack Developer',
    company: 'Strata Labs',
    location: 'New York, NY',
    appliedAt: daysAgoIso(10),
    updatedAt: daysAgoIso(4),
    status: 'Shortlisted',
    stageIndex: 2,
    stageConfirmedThrough: 1,
    note: 'Hiring team reviewed your application and shortlisted your profile for interview scheduling.',
  },
  {
    id: 'APP-1034',
    jobId: null,
    role: 'UI Engineer',
    company: 'Helios Cloud',
    location: 'San Francisco, CA',
    appliedAt: daysAgoIso(14),
    updatedAt: daysAgoIso(7),
    status: 'Under review',
    stageIndex: 1,
    stageConfirmedThrough: 0,
    note: 'Application is currently under review by the engineering recruiter.',
  },
  {
    id: 'APP-1028',
    jobId: null,
    role: 'Platform Engineer',
    company: 'Meridian Data',
    location: 'Austin, TX',
    appliedAt: daysAgoIso(18),
    updatedAt: daysAgoIso(14),
    status: 'Applied',
    stageIndex: 0,
    stageConfirmedThrough: -1,
    note: 'Application received. Initial screening typically takes 3–5 business days.',
  },
  {
    id: 'APP-1019',
    jobId: null,
    role: 'Frontend Architect',
    company: 'Cinder Analytics',
    location: 'Remote, US',
    appliedAt: daysAgoIso(26),
    updatedAt: daysAgoIso(19),
    status: 'Rejected',
    stageIndex: 1,
    stageConfirmedThrough: 0,
    note: 'Application closed after the review stage. No further action is required.',
  },
];

const initialInterviews: ScheduledInterview[] = [
  {
    id: 'INT-201',
    applicationId: 'APP-1042',
    role: 'Senior Frontend Engineer',
    company: 'Northwind Systems',
    scheduledStart: futureLocalSlotIso(1, 10, 30),
    durationMinutes: 45,
    timeZone: INITIAL_TIME_ZONE,
    format: 'Structured technical interview',
    topics: ['React architecture', 'Performance debugging', 'Accessibility'],
    status: 'upcoming',
  },
];

const initialCompletedInterviews: CompletedInterview[] = [
  {
    id: 'INT-188',
    role: 'Full Stack Developer',
    company: 'Strata Labs',
    completedAt: daysAgoIso(9),
    score: 89,
    strengths: ['Clear API design', 'Strong TypeScript fundamentals'],
    feedback:
      'Well-structured responses on database indexing and state synchronization. Follow up with concrete examples of load testing.',
  },
  {
    id: 'INT-172',
    role: 'UI Engineer',
    company: 'Helios Cloud',
    completedAt: daysAgoIso(16),
    score: 84,
    strengths: ['Component composition', 'CSS layout clarity'],
    feedback:
      'Solid explanation of reusable component boundaries and keyboard interaction patterns.',
  },
];

interface ActionResult {
  ok: boolean;
  message: string;
}

interface ApplicantDataContextValue {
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

const ApplicantDataContext = createContext<ApplicantDataContextValue | null>(null);

export function ApplicantDataProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<ApplicantProfile>(initialProfile);
  const [jobs] = useState<JobListing[]>(initialJobs);
  const [applications, setApplications] = useState<ApplicationRecord[]>(initialApplications);
  const [savedJobIds, setSavedJobIds] = useState<string[]>(['job-3', 'job-4']);
  const [scheduledInterviews] = useState<ScheduledInterview[]>(initialInterviews);
  const [completedInterviews] = useState<CompletedInterview[]>(initialCompletedInterviews);

  const profileCompletion = useMemo(() => calculateProfileCompletion(profile), [profile]);

  const appliedJobIds = useMemo(
    () =>
      applications
        .filter((app) => app.jobId !== null && app.status !== 'Withdrawn')
        .map((app) => app.jobId as string),
    [applications]
  );

  const toggleSaveJob = useCallback(
    (jobId: string): ActionResult => {
      const job = jobs.find((j) => j.id === jobId);
      if (!job) return { ok: false, message: 'Role could not be found.' };

      const alreadySaved = savedJobIds.includes(jobId);
      setSavedJobIds((prev) =>
        alreadySaved ? prev.filter((id) => id !== jobId) : [...prev, jobId]
      );
      return {
        ok: true,
        message: alreadySaved
          ? `Removed ${job.title} from saved jobs.`
          : `Saved ${job.title}.`,
      };
    },
    [jobs, savedJobIds]
  );

  const applyToJob = useCallback(
    (jobId: string): ActionResult => {
      const job = jobs.find((j) => j.id === jobId);
      if (!job) return { ok: false, message: 'Role could not be found.' };

      if (appliedJobIds.includes(jobId)) {
        return { ok: false, message: `You have already applied to ${job.title}.` };
      }

      const nowIso = new Date().toISOString();
      const nextNum = 1043 + (applications.length - initialApplications.length);
      const newApp: ApplicationRecord = {
        id: `APP-${nextNum}`,
        jobId: job.id,
        role: job.title,
        company: job.company,
        location: job.location,
        appliedAt: nowIso,
        updatedAt: nowIso,
        status: 'Applied',
        stageIndex: 0,
        stageConfirmedThrough: -1,
        note: 'Application submitted in preview session. Connect the backend API to persist submissions.',
      };

      setApplications((prev) => [newApp, ...prev]);
      return { ok: true, message: `Application submitted for ${job.title}.` };
    },
    [appliedJobIds, applications.length, jobs]
  );

  const updateProfile = useCallback(
    (
      patch: Pick<ApplicantProfile, 'name' | 'title' | 'location' | 'summary' | 'skills'>
    ): ActionResult => {
      const trimmedName = patch.name.trim();
      if (!trimmedName) {
        return { ok: false, message: 'Full name is required.' };
      }

      setProfile((prev) => ({
        ...prev,
        name: trimmedName,
        title: patch.title.trim(),
        location: patch.location.trim(),
        summary: patch.summary.trim(),
        skills: patch.skills,
        updatedAt: new Date().toISOString(),
      }));

      return { ok: true, message: 'Profile updated for this session.' };
    },
    []
  );

  const setResumeFromFile = useCallback((file: File): ActionResult => {
    const dotIndex = file.name.lastIndexOf('.');
    const ext = dotIndex >= 0 ? file.name.slice(dotIndex).toLowerCase() : '';
    if (!ACCEPTED_RESUME_EXTENSIONS.includes(ext as (typeof ACCEPTED_RESUME_EXTENSIONS)[number])) {
      return {
        ok: false,
        message: 'Unsupported file type. Upload a PDF, DOC, or DOCX file.',
      };
    }

    if (file.size === 0) {
      return { ok: false, message: 'The selected file is empty.' };
    }

    if (file.size > MAX_RESUME_SIZE_BYTES) {
      return {
        ok: false,
        message: 'File exceeds the 5 MB preview limit. Choose a smaller document.',
      };
    }

    setProfile((prev) => ({
      ...prev,
      resume: {
        name: file.name,
        sizeBytes: file.size,
        uploadedAt: new Date().toISOString(),
        typeLabel: ext.replace('.', '').toUpperCase(),
      },
      updatedAt: new Date().toISOString(),
    }));

    return {
      ok: true,
      message: `${file.name} selected for preview. Connect the backend upload endpoint to store files.`,
    };
  }, []);

  const removeResume = useCallback(() => {
    setProfile((prev) => ({
      ...prev,
      resume: null,
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const value = useMemo<ApplicantDataContextValue>(
    () => ({
      isPreviewData: true,
      profile,
      profileCompletion,
      jobs,
      applications,
      savedJobIds,
      appliedJobIds,
      scheduledInterviews,
      completedInterviews,
      toggleSaveJob,
      applyToJob,
      updateProfile,
      setResumeFromFile,
      removeResume,
    }),
    [
      profile,
      profileCompletion,
      jobs,
      applications,
      savedJobIds,
      appliedJobIds,
      scheduledInterviews,
      completedInterviews,
      toggleSaveJob,
      applyToJob,
      updateProfile,
      setResumeFromFile,
      removeResume,
    ]
  );

  return <ApplicantDataContext.Provider value={value}>{children}</ApplicantDataContext.Provider>;
}

export function useApplicantData() {
  const ctx = useContext(ApplicantDataContext);
  if (!ctx) {
    throw new Error('useApplicantData must be used inside ApplicantDataProvider');
  }
  return ctx;
}
