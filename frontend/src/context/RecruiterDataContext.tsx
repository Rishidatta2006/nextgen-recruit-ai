import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { daysAgoIso } from '../lib/dateFormat';

export const PIPELINE_STAGES = [
  'Applied',
  'ATS Passed',
  'Shortlisted',
  'Interview Scheduled',
  'Offer',
  'Hired',
  'Rejected',
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export type RecruiterJobStatus = 'Active' | 'Draft' | 'Closed' | 'Pending Approval';

export type VerificationStatus =
  | 'Not submitted'
  | 'Pending review'
  | 'Approved'
  | 'Changes requested';

export interface ManageJobRecord {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  salaryRange: string;
  description: string;
  skills: string[];
  status: RecruiterJobStatus;
  applicants: number;
  postedAt: string;
}

export interface PipelineCandidate {
  id: string;
  name: string;
  role: string;
  location: string;
  experience: string;
  sampleMatchScore: number;
  status: PipelineStage;
  initials: string;
  hasEvaluation: boolean;
}

export interface RubricDimension {
  label: string;
  score: number | null; // 1–5 scale, null if not yet evaluated
  evidence: string;
}

export interface SessionEventNote {
  label: string;
  detail: string;
  observed: 'normal' | 'note';
}

export interface TimelineEntry {
  timestamp: string;
  section: string;
  statusLabel: string;
  summary: string;
}

export interface CandidateEvaluation {
  candidateId: string;
  completedSections: number;
  totalSections: number;
  advisorySummary: string;
  advisoryRationale: string;
  limitations: string;
  rubric: RubricDimension[];
  strengths: string[];
  areasToProbe: string[];
  sessionEvents: SessionEventNote[];
  timeline: TimelineEntry[];
  recruiterNote: string;
  lastDecisionNote?: string;
}

export interface CompanyProfileRecord {
  companyName: string;
  companyEmail: string;
  companySize: string;
  website: string;
  logoPreview: string | null;
  logoName: string | null;
  verificationStatus: VerificationStatus;
  submittedAt: string | null;
  reviewNote: string | null;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

// Sample preview fixtures — replace with FastAPI endpoints when backend integration is wired.
const initialJobs: ManageJobRecord[] = [
  {
    id: 'JOB-101',
    title: 'Senior Frontend Developer',
    department: 'Engineering',
    location: 'Remote, US',
    employmentType: 'Full-time',
    salaryRange: '₹24L–₹32L',
    description:
      'Lead interface architecture for customer workflow tools, partnering with product design and backend engineers.',
    skills: ['React', 'TypeScript', 'Accessibility'],
    status: 'Active',
    applicants: 2,
    postedAt: daysAgoIso(2),
  },
  {
    id: 'JOB-102',
    title: 'Product Designer',
    department: 'Design',
    location: 'New York, NY',
    employmentType: 'Full-time',
    salaryRange: '₹20L–₹28L',
    description: 'Design structured workflows, prototypes, and reusable component specifications.',
    skills: ['Figma', 'Systems Design', 'Research'],
    status: 'Active',
    applicants: 1,
    postedAt: daysAgoIso(5),
  },
  {
    id: 'JOB-103',
    title: 'Marketing Director',
    department: 'Marketing',
    location: 'London, UK',
    employmentType: 'Full-time',
    salaryRange: '₹22L–₹30L',
    description: 'Oversee demand generation, product positioning, and campaign analytics.',
    skills: ['Positioning', 'Analytics', 'Team Leadership'],
    status: 'Pending Approval',
    applicants: 1,
    postedAt: daysAgoIso(0),
  },
  {
    id: 'JOB-104',
    title: 'DevOps Engineer',
    department: 'Engineering',
    location: 'Remote, Global',
    employmentType: 'Contract',
    salaryRange: '₹18L–₹26L eq.',
    description: 'Maintain CI/CD pipelines, container orchestration, and observability tooling.',
    skills: ['Docker', 'Kubernetes', 'CI/CD'],
    status: 'Draft',
    applicants: 1,
    postedAt: daysAgoIso(7),
  },
  {
    id: 'JOB-105',
    title: 'UX Researcher',
    department: 'Design',
    location: 'San Francisco, CA',
    employmentType: 'Full-time',
    salaryRange: '₹16L–₹24L',
    description: 'Plan and synthesize usability studies supporting recruiter and applicant flows.',
    skills: ['Usability Testing', 'Interviewing', 'Synthesis'],
    status: 'Closed',
    applicants: 1,
    postedAt: daysAgoIso(32),
  },
  {
    id: 'JOB-106',
    title: 'Backend Engineer',
    department: 'Engineering',
    location: 'Austin, TX',
    employmentType: 'Full-time',
    salaryRange: '₹22L–₹32L',
    description: 'Build reliable Python APIs, background jobs, and PostgreSQL data models.',
    skills: ['Python', 'FastAPI', 'PostgreSQL'],
    status: 'Active',
    applicants: 1,
    postedAt: daysAgoIso(9),
  },
];

const initialCandidates: PipelineCandidate[] = [
  {
    id: 'cand-1',
    name: 'Sarah Jenkins',
    role: 'Senior Frontend Developer',
    location: 'Remote, US',
    experience: '8 years',
    sampleMatchScore: 94,
    status: 'Interview Scheduled',
    initials: 'SJ',
    hasEvaluation: true,
  },
  {
    id: 'cand-2',
    name: 'Marcus Chen',
    role: 'Product Designer',
    location: 'New York, NY',
    experience: '5 years',
    sampleMatchScore: 88,
    status: 'ATS Passed',
    initials: 'MC',
    hasEvaluation: true,
  },
  {
    id: 'cand-3',
    name: 'Elena Rodriguez',
    role: 'UX Researcher',
    location: 'London, UK',
    experience: '6 years',
    sampleMatchScore: 91,
    status: 'Shortlisted',
    initials: 'ER',
    hasEvaluation: false,
  },
  {
    id: 'cand-4',
    name: 'David Kim',
    role: 'DevOps Engineer',
    location: 'San Francisco, CA',
    experience: '10 years',
    sampleMatchScore: 82,
    status: 'Interview Scheduled',
    initials: 'DK',
    hasEvaluation: false,
  },
  {
    id: 'cand-5',
    name: 'Priya Patel',
    role: 'Marketing Director',
    location: 'Remote, UK',
    experience: '12 years',
    sampleMatchScore: 89,
    status: 'Offer',
    initials: 'PP',
    hasEvaluation: false,
  },
  {
    id: 'cand-6',
    name: 'James Wilson',
    role: 'Backend Engineer',
    location: 'Austin, TX',
    experience: '3 years',
    sampleMatchScore: 65,
    status: 'Rejected',
    initials: 'JW',
    hasEvaluation: false,
  },
  {
    id: 'cand-7',
    name: 'Anna Schmidt',
    role: 'Senior Frontend Developer',
    location: 'Berlin, DE',
    experience: '7 years',
    sampleMatchScore: 92,
    status: 'Applied',
    initials: 'AS',
    hasEvaluation: false,
  },
];

const initialEvaluations: Record<string, CandidateEvaluation> = {
  'cand-1': {
    candidateId: 'cand-1',
    completedSections: 4,
    totalSections: 4,
    advisorySummary: 'Meets structured rubric benchmark (sample)',
    advisoryRationale:
      'Sample notes highlight specific examples of React rendering optimization, state architecture, and accessible UI engineering. Final hiring decisions require recruiter review of job-relevant evidence.',
    limitations:
      'Sample evaluation data only. Automated summaries do not inspect code repositories, reference checks, or live team fit, and must not serve as the sole hiring decision.',
    rubric: [
      {
        label: 'Frontend Architecture',
        score: 5,
        evidence: 'Described modular state boundaries and caching trade-offs in a multi-team app.',
      },
      {
        label: 'Problem Solving',
        score: 4,
        evidence: 'Walked through profiling and isolating unnecessary re-renders before optimizing.',
      },
      {
        label: 'Communication',
        score: 4,
        evidence: 'Structured answers clearly with concise assumptions and edge cases.',
      },
      {
        label: 'Accessibility & Testing',
        score: 4,
        evidence: 'Outlined keyboard focus handling, ARIA states, and integration testing approach.',
      },
      {
        label: 'Database / Cloud Depth',
        score: null,
        evidence: 'Not covered in this round — recommended follow-up topic if role requires it.',
      },
    ],
    strengths: [
      'Concrete examples of React rendering and bundle optimization',
      'Clear explanation of component boundaries and state ownership',
      'Practical familiarity with keyboard accessibility patterns',
    ],
    areasToProbe: [
      'SQL query optimization and indexing trade-offs',
      'CI/CD and cloud deployment ownership',
    ],
    sessionEvents: [
      {
        label: 'Required sections',
        detail: '4 of 4 completed',
        observed: 'normal',
      },
      {
        label: 'Audio / video interruptions',
        detail: 'None recorded in sample log',
        observed: 'normal',
      },
      {
        label: 'Unanswered prompts',
        detail: '0 skipped questions',
        observed: 'normal',
      },
    ],
    timeline: [
      {
        timestamp: '00:00',
        section: 'Introduction & Background',
        statusLabel: 'Completed',
        summary: 'Reviewed recent frontend architecture and mentoring responsibilities.',
      },
      {
        timestamp: '05:23',
        section: 'System Design: News Feed',
        statusLabel: 'Completed',
        summary: 'Covered pagination, optimistic updates, and cache invalidation.',
      },
      {
        timestamp: '18:45',
        section: 'React Performance Debugging',
        statusLabel: 'Completed',
        summary: 'Diagnosed render bottlenecks and proposed measurable benchmarks.',
      },
      {
        timestamp: '32:10',
        section: 'Cross-Team Collaboration',
        statusLabel: 'Completed',
        summary: 'Discussed resolving design-engineering scope trade-offs.',
      },
    ],
    recruiterNote: '',
  },
  'cand-2': {
    candidateId: 'cand-2',
    completedSections: 3,
    totalSections: 4,
    advisorySummary: 'Partial evaluation — review remaining section (sample)',
    advisoryRationale:
      'Sample notes show strong product-thinking fundamentals, with one scheduled rubric section still awaiting completion before a final recommendation should be considered.',
    limitations:
      'Sample evaluation data only. Section 4 is incomplete, so overall rubric coverage is partial and requires human follow-up.',
    rubric: [
      {
        label: 'Product Thinking',
        score: 4,
        evidence: 'Framed design decisions around measurable task completion outcomes.',
      },
      {
        label: 'Design Systems',
        score: 4,
        evidence: 'Explained token architecture and handoff documentation practices.',
      },
      {
        label: 'Communication',
        score: 4,
        evidence: 'Clearly articulated rationale and welcomed critique during case walkthrough.',
      },
      {
        label: 'Usability Research Depth',
        score: null,
        evidence: 'Pending follow-up interview section.',
      },
    ],
    strengths: [
      'Structured component specification habits',
      'Strong collaboration approach with frontend engineers',
    ],
    areasToProbe: ['Moderating usability sessions and synthesizing qualitative findings'],
    sessionEvents: [
      {
        label: 'Required sections',
        detail: '3 of 4 completed',
        observed: 'note',
      },
      {
        label: 'Audio / video interruptions',
        detail: 'Brief reconnect noted at 14:20 in sample log',
        observed: 'note',
      },
      {
        label: 'Unanswered prompts',
        detail: '1 section deferred',
        observed: 'note',
      },
    ],
    timeline: [
      {
        timestamp: '00:00',
        section: 'Portfolio Walkthrough',
        statusLabel: 'Completed',
        summary: 'Presented enterprise workflow redesign case study.',
      },
      {
        timestamp: '14:20',
        section: 'Design Systems Exercise',
        statusLabel: 'Completed',
        summary: 'Reconnected briefly; completed token naming and component API discussion.',
      },
      {
        timestamp: '29:05',
        section: 'Research Synthesis Prompt',
        statusLabel: 'Pending',
        summary: 'Deferred for follow-up session with UX research lead.',
      },
    ],
    recruiterNote: '',
  },
};

const initialCompany: CompanyProfileRecord = {
  companyName: 'Northwind Systems',
  companyEmail: 'recruiting@northwind.example',
  companySize: '51-200',
  website: 'https://northwind.example',
  logoPreview: null,
  logoName: null,
  verificationStatus: 'Not submitted',
  submittedAt: null,
  reviewNote: null,
};

interface RecruiterDataContextValue {
  isPreviewData: true;
  jobs: ManageJobRecord[];
  candidates: PipelineCandidate[];
  evaluations: Record<string, CandidateEvaluation>;
  company: CompanyProfileRecord;
  moveCandidateStage: (
    candidateId: string,
    nextStage: PipelineStage,
    note?: string
  ) => ActionResult;
  updateRecruiterNote: (candidateId: string, note: string) => ActionResult;
  updateJobStatus: (jobId: string, nextStatus: RecruiterJobStatus) => ActionResult;
  deleteJob: (jobId: string) => ActionResult;
  submitNewJob: (input: {
    title: string;
    department: string;
    location: string;
    employmentType: string;
    salaryRange: string;
    description: string;
    skills: string[];
  }) => ActionResult;
  submitCompanyVerification: (
    next: Pick<
      CompanyProfileRecord,
      'companyName' | 'companyEmail' | 'companySize' | 'website' | 'logoPreview' | 'logoName'
    >
  ) => ActionResult;
}

const RecruiterDataContext = createContext<RecruiterDataContextValue | null>(null);

export function RecruiterDataProvider({ children }: { children: React.ReactNode }) {
  const [jobs, setJobs] = useState<ManageJobRecord[]>(initialJobs);
  const [candidates, setCandidates] = useState<PipelineCandidate[]>(initialCandidates);
  const [evaluations, setEvaluations] =
    useState<Record<string, CandidateEvaluation>>(initialEvaluations);
  const [company, setCompany] = useState<CompanyProfileRecord>(initialCompany);

  const moveCandidateStage = useCallback(
    (candidateId: string, nextStage: PipelineStage, note?: string): ActionResult => {
      const target = candidates.find((c) => c.id === candidateId);
      if (!target) {
        return { ok: false, message: 'Candidate record could not be found.' };
      }

      if (target.status === nextStage) {
        return { ok: true, message: `${target.name} is already in ${nextStage}.` };
      }

      setCandidates((prev) =>
        prev.map((c) => (c.id === candidateId ? { ...c, status: nextStage } : c))
      );

      if (note) {
        setEvaluations((prev) => {
          const existing = prev[candidateId];
          if (!existing) return prev;
          return {
            ...prev,
            [candidateId]: { ...existing, lastDecisionNote: note },
          };
        });
      }

      return {
        ok: true,
        message: `Moved ${target.name} to ${nextStage} in preview session.`,
      };
    },
    [candidates]
  );

  const updateRecruiterNote = useCallback(
    (candidateId: string, note: string): ActionResult => {
      if (!evaluations[candidateId]) {
        return { ok: false, message: 'No evaluation record found for this candidate.' };
      }
      setEvaluations((prev) => ({
        ...prev,
        [candidateId]: {
          ...prev[candidateId],
          recruiterNote: note,
        },
      }));
      return { ok: true, message: 'Recruiter notes saved for this preview session.' };
    },
    [evaluations]
  );

  const updateJobStatus = useCallback(
    (jobId: string, nextStatus: RecruiterJobStatus): ActionResult => {
      const job = jobs.find((j) => j.id === jobId);
      if (!job) return { ok: false, message: 'Job posting could not be found.' };
      if (job.status === 'Pending Approval' && nextStatus === 'Active') {
        return {
          ok: false,
          message: 'Jobs pending administrator review cannot be activated directly.',
        };
      }

      setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, status: nextStatus } : j)));
      return {
        ok: true,
        message: `Updated "${job.title}" to ${nextStatus} in preview session.`,
      };
    },
    [jobs]
  );

  const deleteJob = useCallback(
    (jobId: string): ActionResult => {
      const job = jobs.find((j) => j.id === jobId);
      if (!job) return { ok: false, message: 'Job posting could not be found.' };
      setJobs((prev) => prev.filter((j) => j.id !== jobId));
      return {
        ok: true,
        message: `Removed "${job.title}" from preview session.`,
      };
    },
    [jobs]
  );

  const submitNewJob = useCallback(
    (input: {
      title: string;
      department: string;
      location: string;
      employmentType: string;
      salaryRange: string;
      description: string;
      skills: string[];
    }): ActionResult => {
      const nextId = `JOB-${107 + Math.max(0, jobs.length - initialJobs.length)}`;
      const newRecord: ManageJobRecord = {
        id: nextId,
        title: input.title.trim(),
        department: input.department.trim(),
        location: input.location.trim(),
        employmentType: input.employmentType,
        salaryRange: input.salaryRange.trim(),
        description: input.description.trim(),
        skills: input.skills,
        status: 'Pending Approval',
        applicants: 0,
        postedAt: new Date().toISOString(),
      };
      setJobs((prev) => [newRecord, ...prev]);
      return {
        ok: true,
        message: `"${newRecord.title}" submitted for administrator approval (preview session).`,
      };
    },
    [jobs.length]
  );

  const submitCompanyVerification = useCallback(
    (
      next: Pick<
        CompanyProfileRecord,
        'companyName' | 'companyEmail' | 'companySize' | 'website' | 'logoPreview' | 'logoName'
      >
    ): ActionResult => {
      setCompany({
        ...next,
        companyName: next.companyName.trim(),
        companyEmail: next.companyEmail.trim(),
        website: next.website.trim(),
        verificationStatus: 'Pending review',
        submittedAt: new Date().toISOString(),
        reviewNote:
          'Queued for review in this preview session. Connect the backend API to notify administrators.',
      });
      return {
        ok: true,
        message: 'Company details submitted for review in preview session.',
      };
    },
    []
  );

  const value = useMemo<RecruiterDataContextValue>(
    () => ({
      isPreviewData: true,
      jobs,
      candidates,
      evaluations,
      company,
      moveCandidateStage,
      updateRecruiterNote,
      updateJobStatus,
      deleteJob,
      submitNewJob,
      submitCompanyVerification,
    }),
    [
      jobs,
      candidates,
      evaluations,
      company,
      moveCandidateStage,
      updateRecruiterNote,
      updateJobStatus,
      deleteJob,
      submitNewJob,
      submitCompanyVerification,
    ]
  );

  return <RecruiterDataContext.Provider value={value}>{children}</RecruiterDataContext.Provider>;
}

export function useRecruiterData() {
  const ctx = useContext(RecruiterDataContext);
  if (!ctx) {
    throw new Error('useRecruiterData must be used inside RecruiterDataProvider');
  }
  return ctx;
}
