import type { Finding, Item, ItemStatus, Mode, ReviewEvent, ReviewPr, ReviewStatus } from "@sf/shared";
import { lowerFirst } from "./format";

export type Tone = "run" | "andon" | "ok" | "warn" | "err" | "idle" | "off";

export interface StatusMeta {
  label: string;
  tone: Tone;
}

export const ITEM_STATUS: Record<ItemStatus, StatusMeta> = {
  intake: { label: "Reading issue", tone: "run" },
  intake_failed: { label: "Intake failed", tone: "err" },
  provisioning: { label: "Setting up worktree", tone: "run" },
  setup_failed: { label: "Setup failed", tone: "err" },
  queued: { label: "Queued", tone: "idle" },
  running: { label: "Running", tone: "run" },
  idle: { label: "Idle", tone: "idle" },
  waiting_user: { label: "Waiting for you", tone: "andon" },
  watching: { label: "Watching PR", tone: "ok" },
  collecting: { label: "Collecting PR feedback", tone: "ok" },
  paused: { label: "Paused", tone: "warn" },
  rate_limited: { label: "Rate limited", tone: "warn" },
  interrupted: { label: "Interrupted", tone: "warn" },
  error: { label: "Error", tone: "err" },
  done_merged: { label: "Merged", tone: "off" },
  closed_unmerged: { label: "Closed", tone: "off" },
};

export const REVIEW_STATUS: Record<ReviewStatus, StatusMeta> = {
  preparing: { label: "Preparing", tone: "run" },
  reviewing: { label: "Reviewing", tone: "run" },
  findings_ready: { label: "Findings ready", tone: "ok" },
  chatting: { label: "Discussing", tone: "idle" },
  awaiting_confirm: { label: "Awaiting confirmation", tone: "andon" },
  posting: { label: "Posting", tone: "run" },
  posted: { label: "Posted", tone: "off" },
  failed: { label: "Failed", tone: "err" },
  interrupted: { label: "Interrupted", tone: "warn" },
  cancelled: { label: "Cancelled", tone: "off" },
};

export const MODE_LABEL: Record<Mode, string> = {
  discuss: "Discuss",
  planning: "Planning",
  implement: "Implement",
  refinement: "Refinement",
};

export const VERDICT_LABEL: Record<ReviewEvent, string> = {
  APPROVE: "Approve",
  REQUEST_CHANGES: "Request changes",
  COMMENT: "Comment",
};

export const VERDICT_TONE: Record<ReviewEvent, Tone> = {
  APPROVE: "ok",
  REQUEST_CHANGES: "err",
  COMMENT: "idle",
};

export const SEVERITY_TONE: Record<Finding["severity"], Tone> = {
  blocker: "err",
  major: "warn",
  minor: "idle",
  nit: "off",
  question: "run",
  praise: "ok",
};

export const TONE_TEXT: Record<Tone, string> = {
  run: "text-run",
  andon: "text-andon",
  ok: "text-ok",
  warn: "text-warn",
  err: "text-err",
  idle: "text-muted",
  off: "text-faint",
};

export const TONE_BG: Record<Tone, string> = {
  run: "bg-run",
  andon: "bg-andon",
  ok: "bg-ok",
  warn: "bg-warn",
  err: "bg-err",
  idle: "bg-muted",
  off: "bg-faint",
};

export const RUNNING_ITEM_STATUSES: ItemStatus[] = ["intake", "provisioning", "running"];

export function checksTone(state: string | null): Tone {
  switch (state?.toUpperCase()) {
    case "SUCCESS":
      return "ok";
    case "FAILURE":
    case "ERROR":
      return "err";
    case "PENDING":
    case "EXPECTED":
      return "run";
    default:
      return "off";
  }
}

export function checksLabel(state: string | null): string {
  switch (state?.toUpperCase()) {
    case "SUCCESS":
      return "Checks passing";
    case "FAILURE":
    case "ERROR":
      return "Checks failing";
    case "PENDING":
    case "EXPECTED":
      return "Checks running";
    default:
      return "No checks";
  }
}

/** Where an item is and how it is doing there. */
export function itemState(item: Item): string {
  const { label } = ITEM_STATUS[item.status];
  return item.status === "done_merged" ? label : `${MODE_LABEL[item.mode]}, ${lowerFirst(label)}`;
}

export function reviewState(pr: ReviewPr): string {
  if (pr.agentRunning) return "Reviewing";
  return pr.latestRound ? REVIEW_STATUS[pr.latestRound.status].label : "Not reviewed";
}

export function itemTitle(item: Item): string {
  if (item.title) return item.title;
  return item.status === "intake" ? "Reading the Linear issue" : "Untitled issue";
}
