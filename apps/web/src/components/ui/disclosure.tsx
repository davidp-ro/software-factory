import { ChevronRight } from "lucide-react";
import { Collapsible } from "radix-ui";
import { type ReactNode, useState } from "react";
import { cx } from "../../lib/format";

/** A collapsible bordered panel used for context cards above a thread. */
export function Disclosure({
  title,
  meta,
  icon,
  defaultOpen = false,
  children,
  className,
}: {
  title: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      className={cx(
        "rounded-md border border-line bg-panel la:rounded-[3px] lb:border-transparent lb:bg-sunken",
        className,
      )}
    >
      <Collapsible.Trigger className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-raised/60">
        <ChevronRight
          size={13}
          className={cx("shrink-0 text-faint transition-transform", open && "rotate-90")}
        />
        {icon && <span className="shrink-0 text-muted">{icon}</span>}
        <span className="min-w-0 flex-1 truncate text-xs font-medium">{title}</span>
        {meta && <span className="shrink-0 text-2xs text-muted">{meta}</span>}
      </Collapsible.Trigger>
      <Collapsible.Content className="border-t border-line px-3 py-3 lb:border-t-0 lb:pt-1">
        {children}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
