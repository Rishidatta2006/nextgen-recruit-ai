import type { ApplicationStatus } from '../../context/ApplicantDataContext';
import { getStatusTextClass } from './statusTone';

export function StatusLabel({
  status,
  className = 'text-xs',
}: {
  status: string;
  className?: string;
}) {
  return (
    <span className={`font-medium whitespace-nowrap ${getStatusTextClass(status)} ${className}`}>
      {status}
    </span>
  );
}

export function ApplicationStatusBadge({ status }: { status: ApplicationStatus }) {
  return <StatusLabel status={status} />;
}

export function PreviewNotice({ message }: { message?: string }) {
  return (
    <p className="text-xs text-text-muted border border-border bg-surface/85 rounded-lg px-3.5 py-2">
      {message ||
        'Showing sample preview records. Connect the backend API to load live applicant data.'}
    </p>
  );
}
