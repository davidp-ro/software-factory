import type { ComponentProps, ReactNode } from "react";
import { cx } from "../../lib/format";

export function Input({ className, mono, ...rest }: ComponentProps<"input"> & { mono?: boolean }) {
  return (
    <input
      className={cx(
        "h-7 w-full min-w-0 rounded border border-line bg-sunken px-2 text-xs text-fg placeholder:text-faint hover:border-line-strong focus:border-focus focus:outline-none",
        mono && "font-mono",
        className,
      )}
      {...rest}
    />
  );
}

export function Textarea({ className, mono, ...rest }: ComponentProps<"textarea"> & { mono?: boolean }) {
  return (
    <textarea
      className={cx(
        "w-full min-w-0 resize-y rounded border border-line bg-sunken px-2 py-1.5 text-xs text-fg placeholder:text-faint hover:border-line-strong focus:border-focus focus:outline-none",
        mono && "font-mono",
        className,
      )}
      {...rest}
    />
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed as children
    <label className={cx("flex flex-col gap-1", className)}>
      <span className="text-xs font-medium text-fg">{label}</span>
      {children}
      {hint && <span className="text-2xs text-muted">{hint}</span>}
    </label>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors disabled:opacity-45",
        checked ? "border-transparent bg-ok" : "border-line-strong bg-sunken",
      )}
    >
      <span
        className={cx(
          "inline-block size-3 rounded-full bg-fg transition-transform",
          checked ? "translate-x-[15px] bg-white" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}
