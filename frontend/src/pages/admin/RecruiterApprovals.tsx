import { useState } from 'react';
import { Check, X } from 'lucide-react';

interface RecruiterRequest {
  id: string;
  company: string;
  email: string;
  contactName: string;
  size: string;
  submitted: string;
}

const initialRequests: RecruiterRequest[] = [
  {
    id: 'REC-301',
    company: 'Northwind Systems',
    email: 'hiring@northwind.example',
    contactName: 'Sarah Jenkins',
    size: '51–200',
    submitted: '2 hours ago',
  },
  {
    id: 'REC-302',
    company: 'Helios Cloud',
    email: 'talent@helios.example',
    contactName: 'Daniel Park',
    size: '201–500',
    submitted: '1 day ago',
  },
  {
    id: 'REC-303',
    company: 'Verve Software',
    email: 'people@verve.example',
    contactName: 'Priya Nair',
    size: '11–50',
    submitted: '2 days ago',
  },
];

export default function RecruiterApprovals() {
  const [requests, setRequests] = useState<RecruiterRequest[]>(initialRequests);
  const [message, setMessage] = useState<string | null>(null);

  const handleDecision = (req: RecruiterRequest, approved: boolean) => {
    setRequests((prev) => prev.filter((item) => item.id !== req.id));
    setMessage(`${req.company} ${approved ? 'approved' : 'rejected'}.`);
    setTimeout(() => setMessage(null), 3000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Recruiter approvals
          </h1>
          <p className="text-sm text-text-muted">
            Verify organization details before granting access to publish jobs.
          </p>
        </div>
        <span className="text-sm font-mono text-text-muted tabular-nums">
          {requests.length} pending
        </span>
      </div>

      {message && (
        <div className="px-4 py-3 rounded-lg bg-surface-subtle border border-border text-sm text-text-main">
          {message}
        </div>
      )}

      {requests.length === 0 ? (
        <div className="bg-surface border border-border rounded-xl p-12 text-center space-y-2">
          <h2 className="text-base font-semibold text-text-main">All caught up</h2>
          <p className="text-sm text-text-muted">
            There are no pending recruiter verification requests.
          </p>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                  <th className="py-3 px-5">Organization</th>
                  <th className="py-3 px-5 hidden md:table-cell">Contact</th>
                  <th className="py-3 px-5 hidden sm:table-cell">Company size</th>
                  <th className="py-3 px-5 hidden lg:table-cell">Submitted</th>
                  <th className="py-3 px-5 text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {requests.map((req) => (
                  <tr key={req.id} className="hover:bg-surface-hover/40 transition-colors">
                    <td className="py-4 px-5">
                      <div className="font-semibold text-text-main">{req.company}</div>
                      <div className="text-xs text-text-muted mt-0.5">{req.email}</div>
                    </td>
                    <td className="py-4 px-5 text-text-muted hidden md:table-cell">
                      {req.contactName}
                    </td>
                    <td className="py-4 px-5 text-text-muted font-mono hidden sm:table-cell tabular-nums">
                      {req.size}
                    </td>
                    <td className="py-4 px-5 text-text-muted text-xs hidden lg:table-cell">
                      {req.submitted}
                    </td>
                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDecision(req, false)}
                          className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-danger hover:bg-danger/10 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(req, true)}
                          className="h-8 px-3 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
