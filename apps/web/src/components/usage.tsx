import type { UsageWindow } from "@sf/shared";
import { cx, timeUntil } from "../lib/format";

/** Utilization arrives as a percentage used (0-100); the bars show what is left. */
export function remainingPct(w: UsageWindow): number | null {
  return w.utilization === null ? null : 100 - Math.max(0, Math.min(100, w.utilization));
}

function barTone(left: number): string {
  if (left <= 10) return "bg-err";
  if (left <= 30) return "bg-warn";
  return "bg-fg/70";
}

export function UsageBar({ window: w, compact }: { window: UsageWindow; compact?: boolean }) {
  const pct = remainingPct(w);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className={cx("truncate", compact ? "text-2xs text-muted" : "text-xs")}>{w.label}</span>
        <span className={cx("shrink-0 font-mono tabular-nums", compact ? "text-2xs text-muted" : "text-xs")}>
          {pct === null ? "n/a" : `${Math.round(pct)}% left`}
        </span>
      </div>
      <div className={cx("overflow-hidden rounded-full bg-sunken", compact ? "h-1" : "h-1.5")}>
        {pct !== null && (
          <div className={cx("h-full rounded-full", barTone(pct))} style={{ width: `${pct}%` }} />
        )}
      </div>
      {!compact && w.resetsAt && <span className="text-2xs text-faint">Resets {timeUntil(w.resetsAt)}</span>}
    </div>
  );
}
