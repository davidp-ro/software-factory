import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ReactNode } from "react";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  onSubmit?: () => void;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]" />
        <D.Content className="fixed top-[14vh] left-1/2 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-line-strong bg-panel shadow-2xl shadow-black/40 focus:outline-none">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit?.();
            }}
          >
            <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
              <div>
                <D.Title className="text-base font-semibold">{title}</D.Title>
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
            <div className="flex flex-col gap-3 px-4 py-4">{children}</div>
            <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>
          </form>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
