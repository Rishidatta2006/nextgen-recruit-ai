import { useEffect, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  ChartOptions,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);

type RangeKey = '1W' | '1M' | '3M' | '1Y' | 'ALL';

const seriesByRange: Record<RangeKey, { labels: string[]; apps: number[]; interviews: number[]; hires: number[] }> = {
  '1W': {
    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    apps: [320, 410, 390, 480, 460, 210, 190],
    interviews: [42, 55, 61, 68, 52, 18, 12],
    hires: [4, 7, 5, 8, 9, 2, 1],
  },
  '1M': {
    labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
    apps: [1840, 2120, 2290, 2410],
    interviews: [215, 248, 280, 305],
    hires: [22, 27, 31, 35],
  },
  '3M': {
    labels: ['Mar', 'Apr', 'May'],
    apps: [7420, 8190, 8860],
    interviews: [890, 960, 1080],
    hires: [92, 108, 124],
  },
  '1Y': {
    labels: ['Q1', 'Q2', 'Q3', 'Q4'],
    apps: [19200, 21800, 24600, 26100],
    interviews: [2240, 2510, 2890, 3120],
    hires: [240, 278, 315, 372],
  },
  ALL: {
    labels: ['2022', '2023', '2024', '2025', '2026'],
    apps: [14200, 28400, 46200, 68900, 85420],
    interviews: [1650, 3420, 5600, 8210, 10760],
    hires: [180, 390, 640, 920, 1205],
  },
};

export default function Analytics() {
  const [range, setRange] = useState<RangeKey>('3M');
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

  const current = seriesByRange[range];
  const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.06)';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const legendColor = isDark ? '#cbd5e1' : '#334155';

  const baseOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        labels: {
          color: legendColor,
          font: { family: 'Plus Jakarta Sans, system-ui, sans-serif', size: 12, weight: 500 },
          usePointStyle: true,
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
      x: { grid: { display: false }, ticks: { color: tickColor } },
      y: { grid: { color: gridColor }, ticks: { color: tickColor } },
    },
  };

  const barData = {
    labels: current.labels,
    datasets: [
      {
        label: 'Applications',
        data: current.apps,
        backgroundColor: isDark ? '#3b82f6' : '#18487a',
        borderRadius: 6,
      },
      {
        label: 'Interviews',
        data: current.interviews,
        backgroundColor: isDark ? '#f59e0b' : '#c27a11',
        borderRadius: 6,
      },
    ],
  };

  const lineData = {
    labels: current.labels,
    datasets: [
      {
        label: 'Completed hires',
        data: current.hires,
        borderColor: isDark ? '#34d399' : '#1a7f5a',
        backgroundColor: isDark ? 'rgba(52,211,153,0.12)' : 'rgba(26,127,90,0.1)',
        borderWidth: 2,
        tension: 0.35,
        pointRadius: 3,
      },
    ],
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Platform analytics
          </h1>
          <p className="text-sm text-text-muted">
            Application volume, interview throughput, and hiring conversions (sample dataset).
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-surface border border-border shrink-0">
          {(['1W', '1M', '3M', '1Y', 'ALL'] as RangeKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                range === key
                  ? 'bg-primary text-primary-fg'
                  : 'text-text-muted hover:text-text-main'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-surface border border-border rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-text-main">Applications vs interviews</h2>
          <div className="h-[300px]">
            <Bar data={barData} options={baseOptions as ChartOptions<'bar'>} />
          </div>
        </section>

        <section className="bg-surface border border-border rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-text-main">Completed hires</h2>
          <div className="h-[300px]">
            <Line data={lineData} options={baseOptions as ChartOptions<'line'>} />
          </div>
        </section>
      </div>
    </div>
  );
}
