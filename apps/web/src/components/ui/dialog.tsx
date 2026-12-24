import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "../../lib/format";

/** `lg` is for dialogs you write in. */
const WIDTH = {
  md: "top-[14vh] max-h-[80vh] w-[min(560px,calc(100vw-32px))]",
  lg: "top-[8vh] max-h-[86vh] w-[min(820px,calc(100vw-32px))]",
};

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  onSubmit,
  size = "md",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  onSubmit?: () => void;
  size?: keyof typeof WIDTH;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]" />
        <D.Content
          className={cx(
            "fixed left-1/2 z-50 flex -translate-x-1/2 flex-col rounded-lg border border-line-strong bg-panel shadow-2xl shadow-black/40 focus:outline-none",
            WIDTH[size],
          )}
        >
          <form
            className="flex min-h-0 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit?.();
            }}
          >
            <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-1">
              <div>
                <D.Title className="text-lg font-semibold">{title}</D.Title>
                {description ? (
                  <D.Description className="mt-0.5 text-xs text-muted">{description}</D.Description>
                ) : (
                  <D.Description className="sr-only">{title}</D.Description>
                )}
              </div>
              <D.Close
                className="-mr-1 rounded p-1 text-muted hover:bg-raised hover:text-fg"
                aria-label="Close"
              >
                <X size={14} />
              </D.Close>
            </div>
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4">{children}</div>
            <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>
          </form>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
