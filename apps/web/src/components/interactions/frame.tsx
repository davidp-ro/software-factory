import type { InteractionResponse, InteractionStatus } from "@sf/shared";
import type { ReactNode } from "react";
import { api } from "../../lib/api";
import { cx, formatDateTime } from "../../lib/format";
import { useAction } from "../../lib/queries";

/** Pending cards carry the hazard band so they read as "your move" at a glance. */
export function CardFrame({
  pending,
  icon,
  title,
  meta,
  children,
  footer,
}: {
  pending: boolean;
  icon: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section
      className={cx(
        "overflow-hidden rounded-md border bg-panel",
        pending ? "border-andon/50 shadow-[0_0_0_3px_var(--andon-tint)]" : "border-line",
      )}
    >
      {pending && <div className="hazard h-1 opacity-80" />}
      <header className="flex items-center gap-2 px-3 py-2">
        <span className={cx("shrink-0", pending ? "text-andon" : "text-muted")}>{icon}</span>
        <h3 className="min-w-0 flex-1 truncate text-xs font-semibold">{title}</h3>
        {meta && <span className="shrink-0 text-2xs text-muted">{meta}</span>}
      </header>
      {children && <div className="px-3 pb-3">{children}</div>}
      {footer && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-line bg-raised/40 px-3 py-2">
          {footer}
        </footer>
      )}
    </section>
  );
}

export function statusMeta(status: InteractionStatus, answeredAt: string | null): string {
  switch (status) {
    case "pending":
      return "Waiting for you";
    case "answered":
      return `Answered ${formatDateTime(answeredAt)}`;
    case "delivered":
      return `Delivered ${formatDateTime(answeredAt)}`;
    case "cancelled":
      return "Cancelled";
    case "expired":
      return "Expired";
  }
}

export function useRespond(id: string) {
  return useAction((body: InteractionResponse) => api.respond(id, body));
}
