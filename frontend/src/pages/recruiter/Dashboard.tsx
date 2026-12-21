import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { PIPELINE_STAGES, type PipelineStage, useRecruiterData } from '../../context/RecruiterDataContext';
import { PreviewNotice } from '../../components/applicant/StatusBadge';

const STAGE_BAR_COLORS: Record<PipelineStage, string> = {
  Applied: 'bg-text-muted/60',
  'ATS Passed': 'bg-primary/65',
  Shortlisted: 'bg-primary',
  'Interview Scheduled': 'bg-warning',
  Offer: 'bg-success/80',
  Hired: 'bg-success',
  Rejected: 'bg-danger/75',
};

export default function Dashboard() {
  const { jobs, candidates } = useRecruiterData();

  const summary = useMemo(() => {
    const activeJobs = jobs.filter((j) => j.status === 'Active').length;
    const pendingApprovalJobs = jobs.filter((j) => j.status === 'Pending Approval').length;
    const totalCandidates = candidates.length;
    const stageCounts = PIPELINE_STAGES.reduce<Record<PipelineStage, number>>(
      (acc, stage) => {
        acc[stage] = candidates.filter((c) => c.status === stage).length;
        return acc;
      },
      {} as Record<PipelineStage, number>
    );

    const awaitingReview = stageCounts.Applied + stageCounts['ATS Passed'];
    const shortlisted = stageCounts.Shortlisted;
    const interviews = stageCounts['Interview Scheduled'];
    const offersOrHired = stageCounts.Offer + stageCounts.Hired;
    const hired = stageCounts.Hired;
    const offerRate =
      totalCandidates > 0 ? ((offersOrHired / totalCandidates) * 100).toFixed(1) : '0.0';
    const hireRate =
      totalCandidates > 0 ? ((hired / totalCandidates) * 100).toFixed(1) : '0.0';

    return {
      totalJobs: jobs.length,
      activeJobs,
      pendingApprovalJobs,
      totalCandidates,
      stageCounts,
      awaitingReview,
      shortlisted,
      interviews,
      offersOrHired,
      hired,
      offerRate,
      hireRate,
    };
  }, [jobs, candidates]);

  const kpis = [
    {
      label: 'Active jobs',
      value: summary.activeJobs,
      subtext: `${summary.totalJobs} total listings`,
    },
    {
      label: 'Pipeline candidates',
      value: summary.totalCandidates,
      subtext: 'Current tracked records',
    },
    {
      label: 'Shortlisted',
      value: summary.shortlisted,
      subtext: 'In shortlisted stage',
    },
    {
      label: 'Interviews',
      value: summary.interviews,
      subtext: 'Scheduled stage',
    },
    {
      label: 'Hired',
      value: summary.hired,
      subtext: `${summary.stageCounts.Offer} with active offer`,
    },
  ];

  const maxStageCount = Math.max(
    1,
    ...PIPELINE_STAGES.map((stage) => summary.stageCounts[stage])
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Recruiter overview
          </h1>
          <p className="text-sm text-text-muted">
            {summary.awaitingReview} candidate{summary.awaitingReview === 1 ? '' : 's'} awaiting
            initial screening across {summary.activeJobs} active role
            {summary.activeJobs === 1 ? '' : 's'}.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/recruiter/applicants"
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Review pipeline
          </Link>
          <Link
            to="/recruiter/post-job"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Post new job
          </Link>
        </div>
      </div>

      <PreviewNotice message="Demo preview mode — metrics and stage counts reflect the sample recruiter session records rather than a live database." />

      {/* KPI Strip */}
      <section aria-label="Recruiting summary metrics" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="bg-surface/95 border border-border rounded-xl p-5 space-y-1"
          >
            <div className="text-xs font-medium text-text-muted">{item.label}</div>
            <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
              {item.value}
            </div>
            <div className="text-xs text-text-muted">{item.subtext}</div>
          </div>
        ))}
      </section>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Stage Distribution (mutually exclusive snapshot) */}
        <section className="lg:col-span-7 bg-surface/95 border border-border rounded-xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-text-main">Pipeline stage distribution</h2>
            <p className="text-xs text-text-muted">
              Mutually exclusive snapshot — each tracked candidate appears in their current stage only.
            </p>
          </div>

          {summary.totalCandidates === 0 ? (
            <div className="py-10 text-center text-sm text-text-muted">
              No candidates are currently in the pipeline.
            </div>
          ) : (
            <ul className="space-y-3.5" aria-label="Candidate count by pipeline stage">
              {PIPELINE_STAGES.map((stage) => {
                const count = summary.stageCounts[stage];
                const sharePercent =
                  summary.totalCandidates > 0
                    ? Math.round((count / summary.totalCandidates) * 100)
                    : 0;
                const widthPercent = Math.round((count / maxStageCount) * 100);

                return (
                  <li key={stage} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span className="font-medium text-text-main">{stage}</span>
                      <span className="font-mono text-xs text-text-muted tabular-nums whitespace-nowrap">
                        {count} {count === 1 ? 'candidate' : 'candidates'} ({sharePercent}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 ${STAGE_BAR_COLORS[stage]}`}
                        style={{ width: count > 0 ? `${Math.max(widthPercent, 4)}%` : '0%' }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Pipeline Summary & Quick Links */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
            <div className="px-5 py-4">
              <h2 className="text-base font-semibold text-text-main">Pipeline summary</h2>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Hire rate</div>
                <div className="text-xs text-text-muted">
                  {summary.hired} hired / {summary.totalCandidates} tracked
                </div>
              </div>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {summary.hireRate}%
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Offer + hired rate</div>
                <div className="text-xs text-text-muted">
                  {summary.offersOrHired} in offer or hired / {summary.totalCandidates} tracked
                </div>
              </div>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {summary.offerRate}%
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Awaiting screening</div>
                <div className="text-xs text-text-muted">Applied or ATS Passed</div>
              </div>
              <span className="font-mono font-semibold text-warning tabular-nums">
                {summary.awaitingReview}
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Jobs pending approval</div>
                <div className="text-xs text-text-muted">Waiting on admin review</div>
              </div>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {summary.pendingApprovalJobs}
              </span>
            </div>
          </section>

          <section className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
            <div className="px-5 py-4">
              <h2 className="text-base font-semibold text-text-main">Quick links</h2>
            </div>
            {[
              { label: 'Post a new job', action: 'Create listing', to: '/recruiter/post-job' },
              { label: 'Manage job postings', action: 'View listings', to: '/recruiter/jobs' },
              {
                label: 'Candidate evaluation',
                action: 'Open review',
                to: '/recruiter/candidate-performance',
              },
              { label: 'Company verification', action: 'Edit details', to: '/recruiter/profile' },
            ].map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="px-5 py-3 flex items-center justify-between gap-4 text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
              >
                <span>{link.label}</span>
                <span className="text-xs font-medium text-primary whitespace-nowrap">
                  {link.action}
                </span>
              </Link>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
