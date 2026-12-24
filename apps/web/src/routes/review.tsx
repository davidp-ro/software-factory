import type { ReviewPr } from "@sf/shared";
import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { LineMark, reviewLine } from "../components/line";
import { ReviewMenu } from "../components/menus";
import { ListGroupLabel, ListPane, listRow } from "../components/pane";
import { EmptyState, Kbd, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { timeAgo } from "../lib/format";
import { useListKeys } from "../lib/keys";
import { useReviews } from "../lib/queries";
import { reviewState } from "../lib/status";
import { AddPrDialog } from "./add-pr-dialog";
import { applyView, CLEARED, ReviewToolbar, useReviewView } from "./review-filters";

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
      <section className="flex min-w-0 flex-1 flex-col bg-panel">
        <Outlet />
      </section>
      <AddPrDialog workspaceId={workspaceId} open={adding} onOpenChange={setAdding} />
    </div>
  );
}

function ReviewRow({ pr, selected }: { pr: ReviewPr; selected: boolean }) {
  const round = pr.latestRound;
  const from =
    pr.source === "manual" ? "added by hand" : `asked ${pr.source === "user" ? "you" : "your team"}`;
  return (
    <ReviewMenu pr={pr}>
      <Link
        to="/w/$workspaceId/review/$prId"
        params={{ workspaceId: pr.workspaceId, prId: pr.id }}
        className={listRow(selected)}
      >
        <span className="flex items-center gap-2 text-2xs text-muted">
          <span className="shrink-0">#{pr.number}</span>
          <span className="min-w-0 truncate">
            {pr.author} {from}
            {!pr.requestActive && pr.source !== "manual" && ", withdrawn"}
            {pr.isDraft && ", draft"}
          </span>
          <span className="ml-auto shrink-0 text-faint">{timeAgo(pr.updatedAtGh ?? pr.createdAt)}</span>
        </span>
        <span className="flex items-start gap-2">
          <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-5">{pr.title}</span>
          <NeedsYou count={pr.needsYou} />
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-2xs text-muted">
          <LineMark line={reviewLine(pr)} />
          <span className="min-w-0 truncate">
            {reviewState(pr)}
            {round && round.roundNo > 1 && `, round ${round.roundNo}`}
          </span>
        </span>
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
