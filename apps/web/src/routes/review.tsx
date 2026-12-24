import type { ReviewPr } from "@sf/shared";
import { Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { LineMark, reviewLine } from "../components/line";
import { ReviewMenu } from "../components/menus";
import { ListGroupLabel, ListPane } from "../components/pane";
import { Chip, EmptyState, Kbd, Lamp, NeedsYou } from "../components/ui/bits";
import { Button } from "../components/ui/button";
import { cx, timeAgo } from "../lib/format";
import { useListKeys } from "../lib/keys";
import { LOOK } from "../lib/look";
import { useReviews } from "../lib/queries";
import { REVIEW_STATUS } from "../lib/status";
import { AddPrDialog } from "./add-pr-dialog";
import { ROW_LOOK } from "./implement";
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
      <section className="flex min-w-0 flex-1 flex-col la:bg-panel">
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
          ROW_LOOK,
          selected && "bg-raised la:bg-panel la:hover:bg-panel",
        )}
      >
        {LOOK !== "now" && <RowBody pr={pr} />}
        {LOOK === "now" && (
          <>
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
          </>
        )}
      </Link>
    </ReviewMenu>
  );
}

function RowBody({ pr }: { pr: ReviewPr }) {
  const round = pr.latestRound;
  const status = round ? REVIEW_STATUS[round.status] : null;
  const state = pr.agentRunning ? "Reviewing" : (status?.label ?? "Not reviewed");
  const tone = pr.agentRunning ? "run" : (status?.tone ?? "idle");
  const from =
    pr.source === "manual" ? "added by hand" : `asked ${pr.source === "user" ? "you" : "your team"}`;
  const withdrawn = !pr.requestActive && pr.source !== "manual" && ", withdrawn";
  const title = <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-5">{pr.title}</span>;
  if (LOOK === "quiet")
    return (
      <>
        <span className="flex items-start gap-2 font-medium">
          {title}
          <NeedsYou count={pr.needsYou} />
        </span>
        <span className="flex items-center gap-2 text-2xs text-muted">
          <span className="flex shrink-0 items-center gap-1.5">
            <Lamp tone={tone} />
            {state}
          </span>
          <span className="ml-auto flex min-w-0 gap-2 text-faint">
            <span className="truncate">{pr.author}</span>
            <span>#{pr.number}</span>
            <span className="shrink-0">{timeAgo(pr.updatedAtGh ?? pr.createdAt)}</span>
          </span>
        </span>
      </>
    );
  return (
    <>
      <span className="flex items-center gap-2 text-2xs text-muted">
        <span className="shrink-0">#{pr.number}</span>
        <span className="min-w-0 truncate">
          {pr.author} {from}
          {withdrawn}
          {pr.isDraft && ", draft"}
        </span>
        <span className="ml-auto shrink-0 text-faint">{timeAgo(pr.updatedAtGh ?? pr.createdAt)}</span>
      </span>
      <span className="flex items-start gap-2">
        {title}
        <NeedsYou count={pr.needsYou} />
      </span>
      <span className="mt-0.5 flex items-center gap-2 text-2xs text-muted">
        <LineMark line={reviewLine(pr)} />
        <span>
          {state}
          {round && round.roundNo > 1 && `, round ${round.roundNo}`}
        </span>
      </span>
    </>
  );
}

export function ReviewEmpty() {
  return (
    <EmptyState title="Pick a pull request">
      Select a PR on the left, or press <Kbd>n</Kbd> to add one. Reviews only start when you ask.
    </EmptyState>
  );
}
