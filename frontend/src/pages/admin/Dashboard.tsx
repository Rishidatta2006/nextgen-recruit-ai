import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Briefcase, FileText, CheckCircle2 } from 'lucide-react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
  ChartOptions,
} from 'chart.js';
import { Line } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

const kpis = [
  { label: 'Total users', value: '14,250', change: '+12.5%', icon: Users },
  { label: 'Active jobs', value: '342', change: '+8.2%', icon: Briefcase },
  { label: 'Applications', value: '85,420', change: '+18.4%', icon: FileText },
  { label: 'Completed hires', value: '1,205', change: '+6.1%', icon: CheckCircle2 },
];

const pendingQueues = [
  {
    title: 'Recruiter approvals',
    count: 3,
    description: 'Company verification requests awaiting review.',
    to: '/admin/recruiter-approvals',
  },
  {
    title: 'Job approvals',
    count: 4,
    description: 'Submitted job listings waiting to be published.',
    to: '/admin/job-approvals',
  },
];

export default function Dashboard() {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : false
  );

  useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const lineData = {
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
    datasets: [
      {
        label: 'Applications',
        data: [10200, 12100, 13450, 15800, 16900, 17970],
        borderColor: isDark ? '#60a5fa' : '#18487a',
        backgroundColor: isDark ? 'rgba(96,165,250,0.12)' : 'rgba(24,72,122,0.08)',
        tension: 0.35,
        fill: true,
        borderWidth: 2,
        pointRadius: 3,
      },
      {
        label: 'Hires',
        data: [145, 178, 190, 214, 232, 246],
        borderColor: isDark ? '#34d399' : '#1a7f5a',
        backgroundColor: 'transparent',
        tension: 0.35,
        borderWidth: 2,
        pointRadius: 3,
      },
    ],
  };

  const lineOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: {
          color: isDark ? '#cbd5e1' : '#334155',
          font: { family: 'Plus Jakarta Sans, system-ui, sans-serif', size: 12, weight: 500 },
          usePointStyle: true,
          boxWidth: 8,
        },
      },
      tooltip: {
        backgroundColor: isDark ? '#0f172a' : '#ffffff',
        titleColor: isDark ? '#f8fafc' : '#0f172a',
        bodyColor: isDark ? '#cbd5e1' : '#334155',
        borderColor: isDark ? '#334155' : '#e2e8f0',
        borderWidth: 1,
        padding: 12,
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          color: isDark ? '#94a3b8' : '#64748b',
          font: { family: 'Plus Jakarta Sans, system-ui, sans-serif', size: 12 },
        },
      },
      y: {
        grid: { color: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.06)' },
        ticks: {
          color: isDark ? '#94a3b8' : '#64748b',
          font: { family: 'IBM Plex Mono, monospace', size: 12 },
        },
      },
    },
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Platform overview
          </h1>
          <p className="text-sm text-text-muted">
            Monitor sample platform metrics, pending approval queues, and recent growth trends.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/admin/analytics"
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            View analytics
          </Link>
          <Link
            to="/admin/recruiter-approvals"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Review approvals
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="bg-surface border border-border rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-text-muted">
                <span>{item.label}</span>
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold font-mono text-text-main tabular-nums">
                  {item.value}
                </span>
                <span className="text-xs font-mono font-medium text-success tabular-nums">
                  {item.change}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-surface border border-border rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-text-main">Applications & hires</h2>
            <p className="text-xs text-text-muted mt-0.5">
              Six-month trend across the platform (sample dataset)
            </p>
          </div>
          <div className="h-[280px] w-full">
            <Line data={lineData} options={lineOptions} />
          </div>
        </section>

        <section className="lg:col-span-4 bg-surface border border-border rounded-xl divide-y divide-border overflow-hidden h-fit">
          <div className="px-5 py-4">
            <h2 className="text-base font-semibold text-text-main">Pending queues</h2>
          </div>
          {pendingQueues.map((queue) => (
            <div key={queue.to} className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-text-main">{queue.title}</h3>
                <span className="text-sm font-mono font-semibold text-text-main tabular-nums">
                  {queue.count}
                </span>
              </div>
              <p className="text-xs text-text-muted leading-relaxed">{queue.description}</p>
              <Link
                to={queue.to}
                className="inline-block text-xs font-medium text-primary hover:underline"
              >
                Open queue
              </Link>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
