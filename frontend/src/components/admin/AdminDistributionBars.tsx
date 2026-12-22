import {
  computeBarPercent,
  formatAdminCount,
  type AdminCountEntry,
} from '../../types/admin';

interface AdminDistributionBarsProps {
  title: string;
  subtitle: string;
  total: number;
  totalLabel: string;
  entries: AdminCountEntry[];
  emptyMessage: string;
}

/**
 * Accessible horizontal distribution bars representing mutually exclusive
 * categories sharing one exact denominator. No continuous animation; every
 * bar includes an explicit numeric count and percentage label.
 */
export function AdminDistributionBars({
  title,
  subtitle,
  total,
  totalLabel,
  entries,
  emptyMessage,
}: AdminDistributionBarsProps) {
  return (
    <section
      aria-label={title}
      className="bg-surface/95 border border-border rounded-xl p-6 space-y-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5 min-w-0 flex-1">
          <h2 className="text-base font-semibold text-text-main">{title}</h2>
          <p className="text-xs text-text-muted leading-relaxed">{subtitle}</p>
        </div>
        <div className="text-right shrink-0">
          <div className="text-lg font-bold font-mono text-text-main tabular-nums leading-tight">
            {formatAdminCount(total)}
          </div>
          <div className="text-xs text-text-muted whitespace-nowrap">{totalLabel}</div>
        </div>
      </div>

      {total === 0 ? (
        <p className="text-sm text-text-muted py-4 border-t border-border">
          {emptyMessage}
        </p>
      ) : (
        <ul className="space-y-3.5 pt-2 border-t border-border">
          {entries.map((entry) => {
            const pct = computeBarPercent(entry.count, total);
            const barClass = entry.toneClass || 'bg-primary';
            return (
              <li key={entry.key} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span
                    className={`min-w-0 break-words ${
                      entry.isUnknown ? 'font-medium text-warning' : 'text-text-main'
                    }`}
                  >
                    {entry.label}
                  </span>
                  <span className="font-mono text-xs text-text-muted tabular-nums whitespace-nowrap shrink-0">
                    <span className="font-semibold text-text-main">
                      {formatAdminCount(entry.count)}
                    </span>{' '}
                    ({pct.toFixed(1)}%)
                  </span>
                </div>
                <div
                  className="h-2.5 w-full rounded-full bg-surface-subtle overflow-hidden"
                  role="img"
                  aria-label={`${entry.label}: ${formatAdminCount(entry.count)} of ${formatAdminCount(total)} (${pct.toFixed(1)}%)`}
                >
                  <div
                    className={`h-full rounded-full ${barClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
