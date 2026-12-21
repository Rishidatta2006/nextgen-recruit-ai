import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, CheckCircle2, AlertCircle, X } from 'lucide-react';
import {
  type ManageJobRecord,
  type RecruiterJobStatus,
  useRecruiterData,
} from '../../context/RecruiterDataContext';
import { formatCalendarDate, getRelativePastLabel } from '../../lib/dateFormat';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';

export default function ManageJobs() {
  const { jobs, updateJobStatus, deleteJob } = useRecruiterData();
  const feedbackTimerRef = useRef<number | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | RecruiterJobStatus>('All');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [jobToDelete, setJobToDelete] = useState<ManageJobRecord | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!jobToDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setJobToDelete(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [jobToDelete]);

  const showFeedback = (result: { ok: boolean; message: string }) => {
    setFeedback(result);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 3500);
  };

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs
      .filter((job) => {
        const matchesSearch =
          !q ||
          job.title.toLowerCase().includes(q) ||
          job.department.toLowerCase().includes(q) ||
          job.location.toLowerCase().includes(q) ||
          job.id.toLowerCase().includes(q);
        const matchesStatus = statusFilter === 'All' || job.status === statusFilter;
        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime());
  }, [jobs, search, statusFilter]);

  const hasFilters = search.trim() !== '' || statusFilter !== 'All';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('All');
  };

  const handleConfirmDelete = () => {
    if (!jobToDelete) return;
    showFeedback(deleteJob(jobToDelete.id));
    setJobToDelete(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Manage jobs
          </h1>
          <p className="text-sm text-text-muted">
            Monitor postings, update listing status, and open the candidate pipeline for any role.
          </p>
        </div>
        <Link
          to="/recruiter/post-job"
          className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap w-fit"
        >
          Post new job
        </Link>
      </div>

      <PreviewNotice message="Demo preview mode — status updates and deletions apply to this session only until connected to the backend API." />

      {feedback && (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          aria-live="polite"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm ${
            feedback.ok
              ? 'border-success/25 bg-success/10 text-success'
              : 'border-danger/25 bg-danger/10 text-danger'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="manage-jobs-search" className="sr-only">
              Search roles, departments, locations, or job IDs
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="manage-jobs-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search role, department, or ID"
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
            />
          </div>
          <div>
            <label htmlFor="manage-jobs-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="manage-jobs-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | RecruiterJobStatus)}
              className="w-full sm:w-48 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              <option value="All">All statuses</option>
              <option value="Active">Active</option>
              <option value="Pending Approval">Pending Approval</option>
              <option value="Draft">Draft</option>
              <option value="Closed">Closed</option>
            </select>
          </div>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-medium text-primary hover:underline cursor-pointer whitespace-nowrap self-start sm:self-center"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-surface/95 border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                <th scope="col" className="py-3 px-5">
                  Role
                </th>
                <th scope="col" className="py-3 px-4 hidden md:table-cell">
                  Department
                </th>
                <th scope="col" className="py-3 px-4 hidden sm:table-cell">
                  Location
                </th>
                <th scope="col" className="py-3 px-4">
                  Status
                </th>
                <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">
                  Applicants
                </th>
                <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredJobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-5 text-center space-y-2">
                    <div className="text-sm font-medium text-text-main">
                      No matching job postings
                    </div>
                    <p className="text-xs text-text-muted">
                      Adjust your search or status filter to view other listings.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredJobs.map((job) => (
                    <tr key={job.id} className="hover:bg-surface-hover/40 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-text-main">{job.title}</div>
                        <div className="text-xs text-text-muted mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span className="font-mono text-xs slashed-zero">{job.id}</span>
                          <span>{job.employmentType}</span>
                          <time
                            dateTime={job.postedAt}
                            title={formatCalendarDate(job.postedAt)}
                          >
                            {getRelativePastLabel(job.postedAt)}
                          </time>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-text-muted hidden md:table-cell">
                        {job.department}
                      </td>
                      <td className="py-3.5 px-4 text-text-muted hidden sm:table-cell">
                        {job.location}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={job.status} />
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium text-text-main tabular-nums">
                        {job.applicants}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3 text-xs font-medium">
                          <Link
                            to={`/recruiter/applicants?role=${encodeURIComponent(job.title)}`}
                            className="text-text-main hover:text-primary hover:underline"
                          >
                            Pipeline
                          </Link>

                          {job.status === 'Active' && (
                            <button
                              type="button"
                              onClick={() => showFeedback(updateJobStatus(job.id, 'Closed'))}
                              className="text-primary hover:underline cursor-pointer"
                            >
                              Close
                            </button>
                          )}

                          {job.status === 'Draft' && (
                            <button
                              type="button"
                              onClick={() =>
                                showFeedback(updateJobStatus(job.id, 'Pending Approval'))
                              }
                              className="text-primary hover:underline cursor-pointer"
                            >
                              Submit for approval
                            </button>
                          )}

                          {job.status === 'Closed' && (
                            <button
                              type="button"
                              onClick={() => showFeedback(updateJobStatus(job.id, 'Active'))}
                              className="text-primary hover:underline cursor-pointer"
                            >
                              Activate
                            </button>
                          )}

                          <span className="h-3.5 w-px bg-border" aria-hidden="true" />

                          <button
                            type="button"
                            onClick={() => setJobToDelete(job)}
                            className="text-danger hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {jobToDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-job-title"
          onClick={() => setJobToDelete(null)}
        >
          <div
            className="w-full max-w-md bg-surface border border-border rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="delete-job-title" className="text-lg font-semibold text-text-main">
                Delete job posting?
              </h2>
              <button
                type="button"
                onClick={() => setJobToDelete(null)}
                aria-label="Close confirmation dialog"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-text-muted leading-relaxed">
              This will remove{' '}
              <span className="font-medium text-text-main">{jobToDelete.title}</span> (
              <span className="font-mono text-xs">{jobToDelete.id}</span>) from your listings.
            </p>
            {jobToDelete.applicants > 0 && (
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border border-warning/30 bg-warning/10 text-xs text-text-main">
                <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  This posting currently lists{' '}
                  <strong className="font-mono">{jobToDelete.applicants}</strong> associated{' '}
                  {jobToDelete.applicants === 1 ? 'applicant' : 'applicants'}. Consider closing the
                  role instead of deleting it when connected to a live database.
                </span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setJobToDelete(null)}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-danger text-white text-sm font-semibold hover:bg-danger/90 cursor-pointer"
              >
                Delete posting
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
