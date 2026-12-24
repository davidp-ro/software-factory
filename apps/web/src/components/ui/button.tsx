import type { ButtonHTMLAttributes } from "react";
import { cx } from "../../lib/format";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "andon";
type Size = "xs" | "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-fg text-ground hover:opacity-90 border border-transparent",
  secondary:
    "bg-raised text-fg border border-line hover:border-line-strong la:border-line-strong la:bg-transparent la:hover:bg-raised lb:border-transparent lb:hover:bg-line",
  ghost: "text-muted hover:text-fg hover:bg-raised border border-transparent",
  danger: "text-err border border-line hover:border-err hover:bg-err-tint lb:border-transparent",
  andon: "bg-andon text-andon-fg hover:opacity-90 border border-transparent font-semibold",
};

const SIZES: Record<Size, string> = {
  xs: "h-6 px-1.5 text-2xs gap-1 rounded",
  sm: "h-7 px-2.5 text-xs gap-1.5 rounded",
  md: "h-8 px-3 text-sm gap-2 rounded-md",
  lg: "h-10 px-5 text-base gap-2 rounded-md",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export function Button({
  variant = "secondary",
  size = "sm",
  className,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium transition-colors disabled:pointer-events-none disabled:opacity-45",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    />
  );
}
