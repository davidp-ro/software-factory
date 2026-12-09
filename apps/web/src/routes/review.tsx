import type { ReviewPr } from "@sf/shared";
import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { ReviewMenu } from "../components/menus";
import { ListGroupLabel, ListPane } from "../components/pane";
import { Chip, EmptyState, Kbd, Lamp, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { cx, timeAgo } from "../lib/format";
import { useListKeys } from "../lib/keys";
import { useReviews } from "../lib/queries";
import { REVIEW_STATUS } from "../lib/status";
import { AddPrDialog } from "./add-pr-dialog";
import { applyView, CLEARED, ReviewToolbar, useReviewView } from "./review-filters";

const SOURCE_LABEL: Record<ReviewPr["source"], string> = { user: "you", team: "team", manual: "added" };

export function ReviewLayout() {
  const { workspaceId } = useParams({ from: "/w/$workspaceId/review" });
  const allReviews = useReviews();
  const reviews = useMemo(
    () => allReviews.filter((r) => r.workspaceId === workspaceId),
    [allReviews, workspaceId],
  );
  const { prId } = useParams({ strict: false });
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const { view, update } = useReviewView();
  const [query, setQuery] = useState("");

  const { open, closed } = useMemo(() => applyView(reviews, view, query), [reviews, view, query]);
  const ids = useMemo(() => [...open, ...closed].map((r) => r.id), [open, closed]);
  const select = useCallback(
    (id: string) => void navigate({ to: "/w/$workspaceId/review/$prId", params: { workspaceId, prId: id } }),
    [navigate, workspaceId],
  );
  const add = useCallback(() => setAdding(true), []);
  useListKeys(ids, prId, select, add);

  return (
    <div className="flex min-h-0 flex-1">
      <ListPane
        title="Review"
        action={
          <Button size="xs" onClick={add} title="Add PR (n)">
            <Plus size={13} /> Add PR
          </Button>
        }
        toolbar={
          reviews.length > 0 && (
            <ReviewToolbar
              view={view}
              update={update}
              query={query}
              setQuery={setQuery}
              shown={ids.length}
              total={reviews.length}
            />
          )
        }
      >
        {reviews.length === 0 ? (
          <EmptyState title="Nothing to review">
            PRs where you or your team are requested show up here. Add any other PR by number or URL.
          </EmptyState>
        ) : ids.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-xs text-muted">
            No pull requests match.
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setQuery("");
                update(CLEARED);
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : (
          <>
            {open.map((r) => (
              <ReviewRow key={r.id} pr={r} selected={r.id === prId} />
            ))}
            {closed.length > 0 && open.length > 0 && <ListGroupLabel>Merged or closed</ListGroupLabel>}
            {closed.map((r) => (
              <ReviewRow key={r.id} pr={r} selected={r.id === prId} />
            ))}
          </>
        )}
      </ListPane>
      <section className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </section>
      <AddPrDialog workspaceId={workspaceId} open={adding} onOpenChange={setAdding} />
    </div>
  );
}

function ReviewRow({ pr, selected }: { pr: ReviewPr; selected: boolean }) {
  const round = pr.latestRound;
  const status = round ? REVIEW_STATUS[round.status] : null;
  return (
    <ReviewMenu pr={pr}>
      <Link
        to="/w/$workspaceId/review/$prId"
        params={{ workspaceId: pr.workspaceId, prId: pr.id }}
        className={cx(
          "relative flex flex-col gap-1 border-b border-line/60 px-4 py-2.5 hover:bg-raised/60",
          selected && "bg-raised",
        )}
      >
        {pr.needsYou > 0 && <span className="absolute inset-y-0 left-0 w-[3px] bg-andon" />}
        <div className="flex items-center gap-2 text-xs">
          <span className="font-mono text-muted">#{pr.number}</span>
          <span className="ml-auto flex items-center gap-1.5">
            <Chip
              title={
                pr.source === "user"
                  ? "Review requested from you"
                  : pr.source === "team"
                    ? "Review requested from your team"
                    : "Added by hand"
              }
            >
              {SOURCE_LABEL[pr.source]}
            </Chip>
            <NeedsYou count={pr.needsYou} />
          </span>
        </div>
        <div className="line-clamp-2 text-sm leading-5">{pr.title}</div>
        <div className="flex min-w-0 items-center gap-1.5 text-2xs whitespace-nowrap text-muted">
          {pr.agentRunning ? (
            <>
              <Lamp tone="run" /> <span className="text-run">Agent working</span>
            </>
          ) : status ? (
            <>
              <Lamp tone={status.tone} />
              <span className="shrink-0">
                Round {round?.roundNo}: {status.label}
              </span>
            </>
          ) : (
            <>
              <Lamp tone="idle" /> <span>Not reviewed</span>
            </>
          )}
          <span className="ml-auto flex min-w-0 items-center gap-2 overflow-hidden text-faint">
            {pr.isDraft && <span>draft</span>}
            {!pr.requestActive && pr.source !== "manual" && (
              <span className="truncate" title="The review request was withdrawn">
                withdrawn
              </span>
            )}
            {pr.author && <span className="truncate">{pr.author}</span>}
            <span className="shrink-0">{timeAgo(pr.updatedAtGh ?? pr.createdAt)}</span>
          </span>
        </div>
      </Link>
    </ReviewMenu>
  );
}

export function ReviewEmpty() {
  return (
    <EmptyState title="Pick a pull request">
      Select a PR on the left, or press <Kbd>n</Kbd> to add one. Reviews only start when you ask.
    </EmptyState>
  );
}
