import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { StatusLabel } from '../../components/applicant/StatusBadge';

interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: 'Applicant' | 'Recruiter' | 'Admin';
  status: 'Active' | 'Suspended';
  joined: string;
}

const initialUsers: UserRecord[] = [
  { id: 'USR-1001', name: 'Koushik Rao', email: 'koushik@example.com', role: 'Applicant', status: 'Active', joined: 'May 01, 2026' },
  { id: 'USR-1002', name: 'Sarah Jenkins', email: 'sarah@northwind.example', role: 'Recruiter', status: 'Active', joined: 'Apr 18, 2026' },
  { id: 'USR-1003', name: 'Marcus Chen', email: 'marcus@example.com', role: 'Applicant', status: 'Active', joined: 'Apr 14, 2026' },
  { id: 'USR-1004', name: 'Daniel Park', email: 'daniel@helios.example', role: 'Recruiter', status: 'Suspended', joined: 'Mar 29, 2026' },
  { id: 'USR-1005', name: 'Priya Patel', email: 'priya@platform.example', role: 'Admin', status: 'Active', joined: 'Jan 12, 2026' },
];

export default function UsersManagement() {
  const [users, setUsers] = useState<UserRecord[]>(initialUsers);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | UserRecord['role']>('All');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const matchesSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q);
      const matchesRole = roleFilter === 'All' || u.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [users, search, roleFilter]);

  const toggleStatus = (id: string) => {
    setUsers((prev) =>
      prev.map((u) =>
        u.id === id ? { ...u, status: u.status === 'Active' ? 'Suspended' : 'Active' } : u
      )
    );
  };

  return (
    <div className="space-y-6">
      <div className="pb-6 border-b border-border space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
          Users management
        </h1>
        <p className="text-sm text-text-muted">
          Review accounts across applicants, recruiters, and administrators.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search users"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, or ID..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
          />
        </div>
        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'All' | UserRecord['role'])}
          className="w-full sm:w-44 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
        >
          <option value="All">All roles</option>
          <option value="Applicant">Applicant</option>
          <option value="Recruiter">Recruiter</option>
          <option value="Admin">Admin</option>
        </select>
      </div>

      <div className="bg-surface border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                <th className="py-3 px-5">ID</th>
                <th className="py-3 px-5">User</th>
                <th className="py-3 px-5">Role</th>
                <th className="py-3 px-5 hidden md:table-cell">Joined</th>
                <th className="py-3 px-5">Status</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filtered.map((user) => (
                <tr key={user.id} className="hover:bg-surface-hover/40 transition-colors">
                  <td className="py-3.5 px-5 font-mono text-xs text-text-muted whitespace-nowrap tabular-nums">
                    {user.id}
                  </td>
                  <td className="py-3.5 px-5">
                    <div className="font-medium text-text-main">{user.name}</div>
                    <div className="text-xs text-text-muted mt-0.5">{user.email}</div>
                  </td>
                  <td className="py-3.5 px-5 text-text-muted">{user.role}</td>
                  <td className="py-3.5 px-5 text-text-muted text-xs hidden md:table-cell">
                    {user.joined}
                  </td>
                  <td className="py-3.5 px-5">
                    <StatusLabel status={user.status} />
                  </td>
                  <td className="py-3.5 px-5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleStatus(user.id)}
                      className={`text-xs font-medium hover:underline cursor-pointer ${
                        user.status === 'Active' ? 'text-danger' : 'text-primary'
                      }`}
                    >
                      {user.status === 'Active' ? 'Suspend' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
