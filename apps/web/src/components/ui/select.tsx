import { Check, ChevronDown } from "lucide-react";
import { Select as S } from "radix-ui";
import { cx } from "../../lib/format";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  hint?: string;
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className,
  mono,
  ariaLabel,
  size = "sm",
}: {
  value: string | undefined;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  mono?: boolean;
  ariaLabel?: string;
  size?: "xs" | "sm";
}) {
  return (
    <S.Root value={value} onValueChange={onChange} disabled={disabled}>
      <S.Trigger
        aria-label={ariaLabel}
        className={cx(
          "inline-flex min-w-0 items-center justify-between gap-1.5 rounded border border-line bg-raised text-fg hover:border-line-strong la:bg-transparent lb:border-transparent lb:hover:bg-line disabled:opacity-50 data-[placeholder]:text-faint",
          size === "xs" ? "h-6 px-1.5 text-2xs" : "h-7 px-2 text-xs",
          mono && "font-mono",
          className,
        )}
      >
        <span className="truncate">
          <S.Value placeholder={placeholder} />
        </span>
        <S.Icon className="shrink-0 text-faint">
          <ChevronDown size={12} />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-[min(360px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-line-strong bg-panel shadow-xl shadow-black/30"
        >
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                className={cx(
                  "relative flex h-7 cursor-default items-center gap-2 rounded pr-2 pl-6 text-xs outline-none select-none data-[disabled]:opacity-40 data-[highlighted]:bg-raised",
                  mono && "font-mono",
                )}
              >
                <S.ItemIndicator className="absolute left-1.5 text-fg">
                  <Check size={12} />
                </S.ItemIndicator>
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint && <span className="ml-auto pl-3 text-2xs text-faint">{o.hint}</span>}
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
