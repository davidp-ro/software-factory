import type { ReviewPr, ReviewStatus } from "@sf/shared";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input } from "../components/ui/field";
import { Select } from "../components/ui/select";
import { isTyping } from "../lib/keys";

export type StatusFilter = "all" | "needs_you" | "unreviewed" | "in_progress" | "posted";
export type SourceFilter = "all" | ReviewPr["source"];
export type StateFilter = "all" | "open" | "closed";
export type SortKey = "number" | "updated" | "attention";

export interface ReviewView {
  status: StatusFilter;
  source: SourceFilter;
  state: StateFilter;
  sort: SortKey;
}

const DEFAULT_VIEW: ReviewView = { status: "all", source: "all", state: "open", sort: "number" };

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Any status" },
  { value: "needs_you", label: "Needs you" },
  { value: "unreviewed", label: "Not reviewed" },
  { value: "in_progress", label: "In progress" },
  { value: "posted", label: "Posted" },
];
const SOURCE_OPTIONS: { value: SourceFilter; label: string }[] = [
  { value: "all", label: "Anyone" },
  { value: "user", label: "Requested from you" },
  { value: "team", label: "Requested from team" },
  { value: "manual", label: "Added by hand" },
];
const STATE_OPTIONS: { value: StateFilter; label: string }[] = [
  { value: "all", label: "All states" },
  { value: "open", label: "Open" },
  { value: "closed", label: "Merged or closed" },
];
const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "number", label: "Newest" },
  { value: "updated", label: "Recently updated" },
  { value: "attention", label: "Needs you first" },
];

const IN_PROGRESS: ReviewStatus[] = [
  "preparing",
  "reviewing",
  "findings_ready",
  "chatting",
  "awaiting_confirm",
  "posting",
];

const VIEW_KEY = "sf.review.view.v2";

function isOption<T extends string>(options: { value: T }[], v: unknown): v is T {
  return options.some((o) => o.value === v);
}

function loadView(): ReviewView {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "{}") as Partial<
      Record<keyof ReviewView, unknown>
    >;
    return {
      status: isOption(STATUS_OPTIONS, v.status) ? v.status : DEFAULT_VIEW.status,
      source: isOption(SOURCE_OPTIONS, v.source) ? v.source : DEFAULT_VIEW.source,
      state: isOption(STATE_OPTIONS, v.state) ? v.state : DEFAULT_VIEW.state,
      sort: isOption(SORT_OPTIONS, v.sort) ? v.sort : DEFAULT_VIEW.sort,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

/** Filters and sort for the review list, kept across reloads. */
export function useReviewView() {
  const [view, setView] = useState(loadView);
  const update = (patch: Partial<ReviewView>) =>
    setView((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  return { view, update };
}

/** Whether any filter narrows the list (sort doesn't count). */
export function isFiltered(view: ReviewView, query: string): boolean {
  return (
    query.trim() !== "" ||
    view.status !== DEFAULT_VIEW.status ||
    view.source !== DEFAULT_VIEW.source ||
    view.state !== DEFAULT_VIEW.state
  );
}

export const CLEARED: Partial<ReviewView> = {
  status: DEFAULT_VIEW.status,
  source: DEFAULT_VIEW.source,
  state: DEFAULT_VIEW.state,
};

function matchesStatus(pr: ReviewPr, status: StatusFilter): boolean {
  const round = pr.latestRound;
  switch (status) {
    case "all":
      return true;
    case "needs_you":
      return pr.needsYou > 0;
    case "unreviewed":
      return !round;
    case "in_progress":
      return pr.agentRunning || (!!round && IN_PROGRESS.includes(round.status));
    case "posted":
      return round?.status === "posted";
  }
}

/** Every word must appear in the PR's number, title, author or branch. */
function matchesQuery(pr: ReviewPr, words: string[]): boolean {
  if (words.length === 0) return true;
  const hay = `#${pr.number} ${pr.title} ${pr.author ?? ""} ${pr.headRef ?? ""}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

const updated = (pr: ReviewPr) => pr.updatedAtGh ?? pr.createdAt;

function compare(sort: SortKey) {
  return (a: ReviewPr, b: ReviewPr) => {
    if (sort === "attention") {
      const d = b.needsYou - a.needsYou || Number(b.agentRunning) - Number(a.agentRunning);
      if (d) return d;
    }
    if (sort === "updated" || sort === "attention") {
      const d = updated(b).localeCompare(updated(a));
      if (d) return d;
    }
    return b.number - a.number;
  };
}

/** The visible PRs, split into open and merged-or-closed groups. */
export function applyView(reviews: ReviewPr[], view: ReviewView, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = reviews
    .filter(
      (r) =>
        (view.source === "all" || r.source === view.source) &&
        matchesStatus(r, view.status) &&
        matchesQuery(r, words),
    )
    .sort(compare(view.sort));
  return {
    open: view.state === "closed" ? [] : shown.filter((r) => r.state === "OPEN"),
    closed: view.state === "open" ? [] : shown.filter((r) => r.state !== "OPEN"),
  };
}

export function ReviewToolbar({
  view,
  update,
  query,
  setQuery,
  shown,
  total,
}: {
  view: ReviewView;
  update: (patch: Partial<ReviewView>) => void;
  query: string;
  setQuery: (q: string) => void;
  shown: number;
  total: number;
}) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filtered = isFiltered(view, query);
  return (
    <div className="flex shrink-0 flex-col gap-1.5 border-b border-line px-3 py-2 la:border-transparent la:pt-0 lb:border-transparent lb:pt-0">
      <div className="grid grid-cols-3 gap-1.5">
        <div className="relative col-span-2 min-w-0">
          <Search
            size={12}
            className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-faint"
          />
          <Input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.currentTarget.blur();
              }
            }}
            placeholder="Search PRs  ( / )"
            title="Matches the number, title, author or branch"
            aria-label="Search pull requests"
            className="h-6 pr-6 pl-6 lb:border-transparent lb:bg-raised"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-1.5 -translate-y-1/2 text-faint hover:text-fg"
            >
              <X size={12} />
            </button>
          )}
        </div>
        <Select
          size="xs"
          ariaLabel="Sort"
          value={view.sort}
          onChange={(v) => update({ sort: v as SortKey })}
          options={SORT_OPTIONS}
          className="w-full"
        />
        <Select
          size="xs"
          ariaLabel="Review status"
          value={view.status}
          onChange={(v) => update({ status: v as StatusFilter })}
          options={STATUS_OPTIONS}
          className="w-full"
        />
        <Select
          size="xs"
          ariaLabel="Requested from"
          value={view.source}
          onChange={(v) => update({ source: v as SourceFilter })}
          options={SOURCE_OPTIONS}
          className="w-full"
        />
        <Select
          size="xs"
          ariaLabel="PR state"
          value={view.state}
          onChange={(v) => update({ state: v as StateFilter })}
          options={STATE_OPTIONS}
          className="w-full"
        />
      </div>
      {filtered && (
        <div className="flex items-center text-2xs text-faint">
          <span>
            {shown} of {total}
          </span>
          <button
            type="button"
            className="ml-auto hover:text-fg"
            onClick={() => {
              setQuery("");
              update(CLEARED);
            }}
          >
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}
