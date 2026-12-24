import type { Mode } from "@sf/shared";
import type { ReactNode } from "react";
import { cx } from "../../lib/format";
import { MODE_LABEL, TONE_BG, TONE_TEXT, type Tone } from "../../lib/status";

export function Lamp({ tone, className }: { tone: Tone; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-block size-2 shrink-0 rounded-full",
        TONE_BG[tone],
        tone === "run" && "lamp-pulse",
        tone === "andon" && "shadow-[0_0_0_3px_var(--andon-tint)]",
        className,
      )}
    />
  );
}

export function StatusText({ tone, label, className }: { tone: Tone; label: string; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5", className)}>
      <Lamp tone={tone} />
      <span
        className={cx(
          "text-xs",
          tone === "idle" || tone === "off" ? "text-muted" : TONE_TEXT[tone],
          "la:text-fg",
          tone === "andon" && "lb:text-fg",
        )}
      >
        {label}
      </span>
    </span>
  );
}

export function Chip({
  tone,
  children,
  className,
  title,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex h-[calc(var(--ui-fs)+4px)] shrink-0 items-center gap-1 rounded-[3px] border px-1.5 text-2xs font-medium",
        tone ? cx(TONE_TEXT[tone], "border-current/30") : "border-line text-muted",
        "la:border-0 la:px-0 lb:border-transparent lb:bg-current/8",
        className,
      )}
    >
      {children}
    </span>
  );
}

const MODE_COLOR: Record<Mode, string> = {
  discuss: "text-muted",
  planning: "text-plan",
  implement: "text-impl",
  refinement: "text-refine",
};

const MODE_GLYPH: Record<Mode, string> = {
  discuss: "D",
  planning: "P",
  implement: "I",
  refinement: "R",
};

export function ModeChip({ mode, compact }: { mode: Mode; compact?: boolean }) {
  return (
    <span
      title={MODE_LABEL[mode]}
      className={cx(
        "inline-flex h-[calc(var(--ui-fs)+4px)] shrink-0 items-center gap-1 rounded-[3px] border border-current/30 px-1.5 text-2xs font-medium lb:border-transparent lb:bg-current/8",
        MODE_COLOR[mode],
      )}
    >
      {compact ? MODE_GLYPH[mode] : MODE_LABEL[mode]}
    </span>
  );
}

export function NeedsYou({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      title={`${count} waiting on you`}
      className={cx(
        "inline-flex h-[calc(var(--ui-fs)+4px)] min-w-[calc(var(--ui-fs)+4px)] shrink-0 items-center justify-center rounded-full bg-andon px-1 font-mono text-2xs font-semibold text-andon-fg tabular-nums la:rounded-[3px]",
        className,
      )}
    >
      {count}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[calc(var(--ui-fs)+4px)] min-w-[calc(var(--ui-fs)+4px)] items-center justify-center rounded-[3px] border border-line bg-raised px-1 font-mono text-2xs text-muted">
      {children}
    </kbd>
  );
}

export function ExtLink({
  href,
  children,
  className,
  title,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={title}
      onClick={(e) => e.stopPropagation()}
      className={cx("hover:text-fg hover:underline underline-offset-2", className)}
    >
      {children}
    </a>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx("font-mono text-xs", className)}>{children}</span>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <div className="text-sm font-medium text-fg">{title}</div>
      {children && <div className="max-w-sm text-xs text-muted">{children}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-block size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-r-transparent",
        className,
      )}
    />
  );
}
