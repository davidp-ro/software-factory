import type { Item, PrReviewer } from "@sf/shared";
import { Check, Circle, Clock, FileDiff, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { cx } from "../lib/format";
import { toastError } from "../lib/queries";

/** Asks these people to review the item's PR again. */
export function requestReview(itemId: string, logins: string[]) {
  void api
    .requestReview(itemId, logins)
    .then(
      (r) => toast.success(`Requested a review from ${r.reviewers.map((l) => `@${l}`).join(", ")}`),
      toastError,
    );
}

const STATE: Record<
  NonNullable<PrReviewer["state"]> | "none",
  { label: string; icon: typeof Check; tone: string }
> = {
  APPROVED: { label: "approved", icon: Check, tone: "text-ok" },
  CHANGES_REQUESTED: { label: "requested changes", icon: FileDiff, tone: "text-warn" },
  COMMENTED: { label: "commented", icon: MessageSquare, tone: "text-muted" },
  DISMISSED: { label: "review was dismissed", icon: Circle, tone: "text-faint" },
  none: { label: "hasn't reviewed yet", icon: Circle, tone: "text-faint" },
};

/** The PR's reviewers, each a button that re-requests their review. */
export function PrReviewers({ item }: { item: Item }) {
  const pr = item.pr;
  if (!pr || pr.reviewers.length === 0) return null;
  const open = pr.state === "OPEN";
  return (
    <span className="flex shrink-0 items-center gap-1">
      {pr.reviewers.map((r) => {
        const s = STATE[r.state ?? "none"];
        const Icon = r.requested ? Clock : s.icon;
        const title = r.requested
          ? `A review is requested from ${r.login}${r.state ? ` (last ${s.label})` : ""}`
          : `${r.login} ${s.label}${open ? ". Click to re-request a review." : ""}`;
        return (
          <button
            key={r.login}
            type="button"
            title={title}
            disabled={!open || r.requested}
            onClick={() => requestReview(item.id, [r.login])}
            className="flex shrink-0 items-center gap-1 rounded px-1 hover:bg-raised hover:text-fg disabled:hover:bg-transparent disabled:hover:text-inherit"
          >
            <Icon size={11} className={cx("shrink-0", r.requested ? "text-run" : s.tone)} />
            {r.login}
          </button>
        );
      })}
    </span>
  );
}
