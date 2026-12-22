import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { StatusLabel } from '../../components/applicant/StatusBadge';

interface Recruiter {
  id: string;
  company: string;
  email: string;
  activeJobs: number;
  hires: number;
  status: 'Active' | 'Suspended';
}

const initialRecruiters: Recruiter[] = [
  { id: 'R-101', company: 'Strata Labs', email: 'talent@strata.example', activeJobs: 8, hires: 21, status: 'Active' },
  { id: 'R-102', company: 'Linearity Corp', email: 'jobs@linearity.example', activeJobs: 5, hires: 14, status: 'Active' },
  { id: 'R-103', company: 'Meridian Data', email: 'recruiting@meridian.example', activeJobs: 3, hires: 9, status: 'Active' },
  { id: 'R-104', company: 'Beacon Health', email: 'hr@beacon.example', activeJobs: 0, hires: 4, status: 'Suspended' },
];

export default function CurrentRecruiters() {
  const [recruiters, setRecruiters] = useState<Recruiter[]>(initialRecruiters);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Suspended'>('All');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recruiters.filter((r) => {
      const matchesSearch =
        !q || r.company.toLowerCase().includes(q) || r.email.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'All' || r.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [recruiters, search, statusFilter]);

  const toggleStatus = (id: string) => {
    setRecruiters((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, status: r.status === 'Active' ? 'Suspended' : 'Active' } : r
      )
    );
  };

  return (
    <div className="space-y-6">
      <div className="pb-6 border-b border-border space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
          Current recruiters
        </h1>
        <p className="text-sm text-text-muted">
          Manage verified organizations currently operating on the platform.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="recruiters-search" className="sr-only">
            Search recruiters
          </label>
          <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="recruiters-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company or email..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
          />
        </div>
        <select
          aria-label="Filter recruiters by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Active' | 'Suspended')}
          className="w-full sm:w-44 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
        >
          <option value="All">All statuses</option>
          <option value="Active">Active</option>
          <option value="Suspended">Suspended</option>
        </select>
      </div>

      <div className="bg-surface border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                <th className="py-3 px-5">Organization</th>
                <th className="py-3 px-5 text-right">Active jobs</th>
                <th className="py-3 px-5 text-right hidden sm:table-cell">Total hires</th>
                <th className="py-3 px-5">Status</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-text-muted">
                    No recruiters match your current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => (
                  <tr key={rec.id} className="hover:bg-surface-hover/40 transition-colors">
                    <td className="py-4 px-5">
                      <div className="font-semibold text-text-main">{rec.company}</div>
                      <div className="text-xs text-text-muted mt-0.5">{rec.email}</div>
                    </td>
                    <td className="py-4 px-5 text-right font-mono text-text-main tabular-nums">
                      {rec.activeJobs}
                    </td>
                    <td className="py-4 px-5 text-right font-mono text-text-main hidden sm:table-cell tabular-nums">
                      {rec.hires}
                    </td>
                    <td className="py-4 px-5">
                      <StatusLabel status={rec.status} />
                    </td>
                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleStatus(rec.id)}
                        className={`text-xs font-medium hover:underline cursor-pointer ${
                          rec.status === 'Active' ? 'text-danger' : 'text-primary'
                        }`}
                      >
                        {rec.status === 'Active' ? 'Suspend' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
