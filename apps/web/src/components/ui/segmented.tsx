import type { ComponentProps } from "react";
import { cx } from "../../lib/format";

/** A row of buttons where one is picked. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  ...rest
}: {
  label: string;
  value: T;
  options: { value: T; label: string; className?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
} & Omit<ComponentProps<"fieldset">, "onChange">) {
  return (
    <fieldset
      aria-label={label}
      className="flex w-fit rounded-md border border-line bg-sunken p-0.5 lb:border-transparent lb:bg-transparent lb:p-0"
      {...rest}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            "h-6 rounded px-2.5 text-xs",
            o.value === value
              ? "bg-raised font-medium text-fg shadow-sm lb:shadow-none"
              : "text-muted hover:text-fg",
            o.className,
          )}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}
