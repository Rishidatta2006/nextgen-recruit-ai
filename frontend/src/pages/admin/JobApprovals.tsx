import { useState } from 'react';
import { Check, X } from 'lucide-react';

interface PendingJob {
  id: string;
  title: string;
  company: string;
  location: string;
  salary: string;
  submitted: string;
  summary: string;
}

const initialJobs: PendingJob[] = [
  {
    id: 'JOB-412',
    title: 'Senior Backend Engineer',
    company: 'Northwind Systems',
    location: 'Remote, US',
    salary: '₹26L–₹35L',
    submitted: '3 hours ago',
    summary: 'Design distributed task queues and PostgreSQL schemas for high-throughput customer workflows.',
  },
  {
    id: 'JOB-413',
    title: 'Product Designer',
    company: 'Verve Software',
    location: 'New York, NY',
    salary: '₹20L–₹28L',
    submitted: 'Yesterday',
    summary: 'Partner with frontend engineers to evolve our enterprise design system and user research practice.',
  },
  {
    id: 'JOB-414',
    title: 'Data Platform Engineer',
    company: 'Meridian Data',
    location: 'Austin, TX',
    salary: '₹24L–₹32L',
    submitted: '2 days ago',
    summary: 'Build reliable ETL pipelines and observability metrics for analytics customers.',
  },
  {
    id: 'JOB-415',
    title: 'Security Analyst',
    company: 'Helios Cloud',
    location: 'Remote, US',
    salary: '₹18L–₹26L',
    submitted: '3 days ago',
    summary: 'Review access policies, manage incident response playbooks, and conduct quarterly audits.',
  },
];

export default function JobApprovals() {
  const [jobs, setJobs] = useState<PendingJob[]>(initialJobs);
  const [notice, setNotice] = useState<string | null>(null);

  const handleAction = (job: PendingJob, approve: boolean) => {
    setJobs((prev) => prev.filter((item) => item.id !== job.id));
    setNotice(`${job.title} at ${job.company} ${approve ? 'approved' : 'rejected'}.`);
    setTimeout(() => setNotice(null), 3000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Job approvals
          </h1>
          <p className="text-sm text-text-muted">
            Review submitted job listings before they appear on the applicant job board.
          </p>
        </div>
        <span className="text-sm font-mono text-text-muted tabular-nums">
          {jobs.length} pending
        </span>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-lg bg-surface-subtle border border-border text-sm text-text-main">
          {notice}
        </div>
      )}

      {jobs.length === 0 ? (
        <div className="bg-surface border border-border rounded-xl p-12 text-center space-y-2">
          <h2 className="text-base font-semibold text-text-main">Queue empty</h2>
          <p className="text-sm text-text-muted">All submitted job listings have been reviewed.</p>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-xl divide-y divide-border overflow-hidden">
          {jobs.map((job) => (
            <article
              key={job.id}
              className="p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5"
            >
              <div className="space-y-2 max-w-2xl">
                <div>
                  <h2 className="text-base font-semibold text-text-main">{job.title}</h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    {job.company} · {job.location} · {job.salary} · Submitted {job.submitted}
                  </p>
                </div>
                <p className="text-sm text-text-muted leading-relaxed">{job.summary}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleAction(job, false)}
                  className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-danger hover:bg-danger/10 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(job, true)}
                  className="h-9 px-3.5 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Approve
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
