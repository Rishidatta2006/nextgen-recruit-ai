import type { AuthUser } from '../types/auth';
import type { ApplicantProfileRecord } from '../types/applicant';
import { parseSkillsCsv } from '../types/applicant.ts';

export interface RealProfileCompletionResult {
  percent: number;
  completedCount: number;
  totalCount: number;
  missingFields: string[];
}

/**
 * Single authoritative completion calculation for real authenticated Dashboard
 * and Profile views. Evaluates ONLY saved backend data across the 6 required
 * items (certifications are optional and excluded).
 */
export function calculateRealProfileCompletion(
  authUser: Pick<AuthUser, 'name' | 'email'> | null,
  profile: ApplicantProfileRecord | null
): RealProfileCompletionResult {
  const checks: Array<{ label: string; complete: boolean }> = [
    { label: 'Account name', complete: Boolean(authUser?.name.trim()) },
    { label: 'Account email', complete: Boolean(authUser?.email.trim()) },
    { label: 'Education', complete: Boolean(profile?.education?.trim()) },
    { label: 'Experience', complete: Boolean(profile?.experience?.trim()) },
    { label: 'Skills', complete: parseSkillsCsv(profile?.skills).length > 0 },
    { label: 'Resume (PDF)', complete: Boolean(profile?.resume_path?.trim()) },
  ];

  const completedCount = checks.filter((c) => c.complete).length;
  const totalCount = checks.length;
  const missingFields = checks.filter((c) => !c.complete).map((c) => c.label);
  const percent = Math.round((completedCount / totalCount) * 100);

  return { percent, completedCount, totalCount, missingFields };
}
