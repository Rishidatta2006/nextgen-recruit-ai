import { createContext, useContext } from 'react';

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

export interface RecruiterDataContextValue {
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

export const RecruiterDataContext = createContext<RecruiterDataContextValue | null>(null);

export function useRecruiterData() {
  const ctx = useContext(RecruiterDataContext);
  if (!ctx) {
    throw new Error('useRecruiterData must be used inside RecruiterDataProvider');
  }
  return ctx;
}
