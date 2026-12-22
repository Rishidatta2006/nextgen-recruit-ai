const STATUS_TEXT_TONE: Record<string, string> = {
  // Neutral / routine statuses
  applied: 'text-text-main',
  'under review': 'text-text-muted',
  'resume reviewed': 'text-text-muted',
  'interview scheduled': 'text-text-main',
  'interview completed': 'text-text-muted',
  completed: 'text-text-muted',
  scheduled: 'text-text-main',
  'ats passed': 'text-text-main',
  'pending approval': 'text-text-muted',
  pending: 'text-text-muted',
  draft: 'text-text-muted',
  active: 'text-text-main',
  closed: 'text-text-muted',
  withdrawn: 'text-text-muted',
  unavailable: 'text-text-muted',
  saved: 'text-primary',

  // Selective brand-blue highlights
  shortlisted: 'text-primary',
  offer: 'text-primary',
  'offer review': 'text-primary',

  // Restrained positive outcomes
  hired: 'text-success',
  selected: 'text-success',
  approved: 'text-success',
  verified: 'text-success',

  // Restrained error / adverse outcomes
  rejected: 'text-danger',
  cancelled: 'text-text-muted',
  suspended: 'text-danger',
  failed: 'text-danger',
  critical: 'text-danger',
  urgent: 'text-danger',
};

export function getStatusTextClass(status: string): string {
  return STATUS_TEXT_TONE[status.trim().toLowerCase()] ?? 'text-text-muted';
}
