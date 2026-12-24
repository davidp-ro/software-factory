import { userInfo } from "node:os";
import type {
  Chat,
  ChatEvent,
  ChatEventKind,
  ChatEventPayloads,
  Effort,
  Finding,
  Interaction,
  InteractionKind,
  InteractionRequest,
  InteractionResponse,
  InteractionStatus,
  Item,
  ItemStatus,
  Mode,
  PrepContext,
  PrReviewer,
  PrSummary,
  ReviewDecision,
  ReviewDraft,
  ReviewPr,
  ReviewRound,
  ReviewStatus,
  Settings,
  ThreadId,
  Workspace,
} from "@sf/shared";
import { DEFAULT_APPEARANCE, itemLabel } from "@sf/shared";
import { bus } from "./bus";
import { db } from "./db";
import { newId, now, parseJson } from "./util";

// ---------- settings / kv ----------

export const DEFAULT_SETTINGS: Settings = {
  userName: "",
  defaults: {
    prep: { model: "haiku", effort: "low" },
    discuss: { model: "default", effort: "high" },
    planning: { model: "default", effort: "high" },
    implement: { model: "default", effort: "high" },
    refinement: { model: "default", effort: "medium" },
    review: { model: "default", effort: "high" },
    chat: { model: "default", effort: "medium" },
  },
  pluginDenylist: ["superpowers@claude-plugins-official"],
  maxConcurrentTurns: 3,
  pauseBackgroundAbovePct: 90,
  poll: { inboxSec: 120, prHotSec: 30, prWarmSec: 60, prColdSec: 300 },
  batch: { quietSec: 120, capSec: 600, checksWaitCapSec: 1200 },
  guards: { maxAgentRepliesPerThread: 2, maxBotOnlyBatches: 5, maxSameCheckFailures: 3 },
  superpowersReviews: true,
  rerequestReviews: true,
  bots: {
    actionable: [
      "coderabbitai[bot]",
      "copilot-pull-request-reviewer[bot]",
      "cursor[bot]",
      "greptile-apps[bot]",
      "claude[bot]",
      "gemini-code-assist[bot]",
      "sourcery-ai[bot]",
      "chatgpt-codex-connector[bot]",
    ],
    ignored: [
      "github-actions[bot]",
      "dependabot[bot]",
      "renovate[bot]",
      "vercel[bot]",
      "netlify[bot]",
      "changeset-bot[bot]",
      "codecov[bot]",
      "linear[bot]",
      "sonarcloud[bot]",
    ],
  },
  notifications: true,
  publicUrl: "",
  appearance: DEFAULT_APPEARANCE,
};

export function kvGet<T>(key: string, fallback: T): T {
  const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined;
  return parseJson(row?.value, fallback);
}

export function kvSet(key: string, value: unknown) {
  db.prepare(
    "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, JSON.stringify(value));
}

function deepMerge<T>(base: T, patch: unknown): T {
  if (Array.isArray(base) || typeof base !== "object" || base === null) return (patch ?? base) as T;
  if (typeof patch !== "object" || patch === null) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in out)) continue;
    out[k] = deepMerge(out[k], v);
  }
  return out as T;
}

export function getSettings(): Settings {
  return deepMerge(DEFAULT_SETTINGS, kvGet<unknown>("settings", {}));
}

/** The name agents use for the user: the configured one, or the macOS username. */
export function userName(): string {
  return getSettings().userName.trim() || userInfo().username;
}

export function updateSettings(patch: unknown): Settings {
  const next = deepMerge(getSettings(), patch);
  kvSet("settings", next);
  bus.publish({ type: "settings", settings: next });
  return next;
}

// ---------- workspaces ----------

type WorkspaceRow = {
  id: string;
  name: string;
  repo_path: string;
  gh_owner: string;
  gh_repo: string;
  owner_is_org: number;
  default_base: string;
  review_team_slug: string | null;
  setup_script: string | null;
  copy_globs: string;
  allow_rules: string;
  linear_status_map: string;
  created_at: string;
};

function mapWorkspace(r: WorkspaceRow): Workspace {
  return {
    id: r.id,
    name: r.name,
    repoPath: r.repo_path,
    ghOwner: r.gh_owner,
    ghRepo: r.gh_repo,
    ownerIsOrg: !!r.owner_is_org,
    defaultBase: r.default_base,
    reviewTeamSlug: r.review_team_slug,
    setupScript: r.setup_script,
    copyGlobs: parseJson(r.copy_globs, []),
    allowRules: parseJson(r.allow_rules, []),
    linearStatusMap: parseJson(r.linear_status_map, { started: "In Progress", review: "In Review" }),
    createdAt: r.created_at,
  };
}

export function listWorkspaces(): Workspace[] {
  return (db.prepare("SELECT * FROM workspaces ORDER BY created_at").all() as WorkspaceRow[]).map(
    mapWorkspace,
  );
}

export function getWorkspace(id: string): Workspace {
  const row = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(id) as WorkspaceRow | undefined;
  if (!row) throw new NotFound(`Workspace ${id} not found`);
  return mapWorkspace(row);
}

export function publishWorkspace(id: string) {
  bus.publish({ type: "workspace", workspace: getWorkspace(id) });
}

// ---------- items ----------

export type ItemRow = {
  id: string;
  workspace_id: string;
  linear_key: string | null;
  linear_url: string | null;
  title: string | null;
  description: string | null;
  mode: Mode;
  status: ItemStatus;
  status_reason: string | null;
  queued_mode: Mode | null;
  auto_advance: number;
  base_branch: string;
  branch: string | null;
  worktree_path: string | null;
  model: string | null;
  effort: Effort | null;
  /** The user picked the model or effort, so stage changes leave them alone. */
  agent_by_hand: number;
  prep_json: string | null;
  plan_md: string | null;
  plan_approved_at: string | null;
  pr_id: string | null;
  session_id: string | null;
  refinement_session_id: string | null;
  nudged: number;
  guard_json: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

export const rowLabel = (r: Pick<ItemRow, "linear_key" | "title">) =>
  itemLabel({ linearKey: r.linear_key, title: r.title });

export const itemThread = (id: string): ThreadId => `item:${id}`;
export const reviewThread = (prId: string): ThreadId => `review:${prId}`;
export const chatThread = (chatId: string): ThreadId => `chat:${chatId}`;

export function getItemRow(id: string): ItemRow {
  const row = db.prepare("SELECT * FROM items WHERE id = ?").get(id) as ItemRow | undefined;
  if (!row) throw new NotFound(`Item ${id} not found`);
  return row;
}

export function updateItem(id: string, patch: Partial<Omit<ItemRow, "id">>) {
  const keys = Object.keys(patch);
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = @${k}`).join(", ");
  db.prepare(`UPDATE items SET ${sets}, updated_at = @updated_at WHERE id = @id`).run({
    ...patch,
    updated_at: now(),
    id,
  });
  publishItem(id);
}

const activity = new Map<string, string | null>();
export function setActivity(thread: ThreadId, text: string | null) {
  if (activity.get(thread) === text) return;
  activity.set(thread, text);
  bus.publish({ type: "activity", thread, text });
}

function pendingCount(thread: ThreadId): number {
  const r = db
    .prepare("SELECT COUNT(*) AS n FROM interactions WHERE thread = ? AND status = 'pending'")
    .get(thread) as { n: number };
  return r.n;
}

function threadCost(thread: ThreadId): number {
  const r = db
    .prepare("SELECT COALESCE(SUM(cost_usd), 0) AS c FROM sessions WHERE thread = ?")
    .get(thread) as {
    c: number;
  };
  return r.c;
}

const ATTENTION_STATUSES: ItemStatus[] = [
  "intake_failed",
  "setup_failed",
  "waiting_user",
  "paused",
  "error",
  "interrupted",
  "closed_unmerged",
];

export function mapItem(r: ItemRow): Item {
  const thread = itemThread(r.id);
  const pending = pendingCount(thread);
  const attention = pending === 0 && ATTENTION_STATUSES.includes(r.status) ? 1 : 0;
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    thread,
    linearKey: r.linear_key,
    linearUrl: r.linear_url,
    title: r.title,
    description: r.description,
    mode: r.mode,
    status: r.status,
    statusReason: r.status_reason,
    queuedMode: r.queued_mode,
    autoAdvance: !!r.auto_advance,
    baseBranch: r.base_branch,
    branch: r.branch,
    worktreePath: r.worktree_path,
    model: r.model,
    effort: r.effort,
    prep: parseJson<PrepContext | null>(r.prep_json, null),
    planMd: r.plan_md,
    planApprovedAt: r.plan_approved_at,
    pr: r.pr_id ? prSummary(r.pr_id) : null,
    activity: activity.get(thread) ?? null,
    needsYou: pending + attention,
    costUsd: threadCost(thread),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    archivedAt: r.archived_at,
  };
}

export function getItem(id: string): Item {
  return mapItem(getItemRow(id));
}

export function listItems(): Item[] {
  return (
    db.prepare("SELECT * FROM items WHERE archived_at IS NULL ORDER BY created_at DESC").all() as ItemRow[]
  ).map(mapItem);
}

export function publishItem(id: string) {
  const row = db.prepare("SELECT * FROM items WHERE id = ?").get(id) as ItemRow | undefined;
  if (!row) return;
  if (row.archived_at) bus.publish({ type: "item_removed", id });
  else bus.publish({ type: "item", item: mapItem(row) });
}

// ---------- PRs ----------

export type PrRow = {
  id: string;
  workspace_id: string;
  role: "item" | "review";
  node_id: string | null;
  number: number;
  url: string;
  title: string;
  author: string | null;
  source: string;
  request_active: number;
  head_ref: string | null;
  head_sha: string | null;
  base_ref: string | null;
  state: "OPEN" | "MERGED" | "CLOSED";
  is_draft: number;
  merge_state: string | null;
  review_decision: string | null;
  checks_state: string | null;
  updated_at_gh: string | null;
  last_activity_at: string | null;
  next_poll_at: string | null;
  last_reviewed_sha: string | null;
  review_session_id: string | null;
  dismissed_at: string | null;
  reviewers_json: string | null;
  created_at: string;
  updated_at: string;
};

export function getPrRow(id: string): PrRow {
  const row = db.prepare("SELECT * FROM prs WHERE id = ?").get(id) as PrRow | undefined;
  if (!row) throw new NotFound(`PR ${id} not found`);
  return row;
}

export function updatePr(id: string, patch: Partial<Omit<PrRow, "id">>) {
  const keys = Object.keys(patch);
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = @${k}`).join(", ");
  db.prepare(`UPDATE prs SET ${sets}, updated_at = @updated_at WHERE id = @id`).run({
    ...patch,
    updated_at: now(),
    id,
  });
}

export function prSummary(id: string): PrSummary | null {
  const r = db.prepare("SELECT * FROM prs WHERE id = ?").get(id) as PrRow | undefined;
  if (!r) return null;
  return {
    id: r.id,
    number: r.number,
    url: r.url,
    title: r.title,
    state: r.state,
    isDraft: !!r.is_draft,
    headSha: r.head_sha,
    checksState: r.checks_state,
    mergeState: r.merge_state,
    reviewDecision: r.review_decision,
    reviewers: parseJson<PrReviewer[]>(r.reviewers_json, []),
  };
}

// ---------- review rounds / findings ----------

type RoundRow = {
  id: string;
  pr_id: string;
  round_no: number;
  kind: ReviewRound["kind"];
  method: ReviewRound["method"];
  status: ReviewStatus;
  session_id: string | null;
  base_sha: string | null;
  head_sha: string | null;
  summary: string | null;
  suggested_verdict: ReviewRound["suggestedVerdict"];
  draft_json: string | null;
  posted_review_id: string | null;
  posted_url: string | null;
  posted_verdict: ReviewRound["postedVerdict"];
  posted_at: string | null;
  error: string | null;
  created_at: string;
};

function mapRound(r: RoundRow): ReviewRound {
  return {
    id: r.id,
    prId: r.pr_id,
    roundNo: r.round_no,
    kind: r.kind,
    method: r.method,
    status: r.status,
    sessionId: r.session_id,
    baseSha: r.base_sha,
    headSha: r.head_sha,
    summary: r.summary,
    suggestedVerdict: r.suggested_verdict,
    draft: parseJson<ReviewDraft | null>(r.draft_json, null),
    postedUrl: r.posted_url,
    postedVerdict: r.posted_verdict,
    postedAt: r.posted_at,
    error: r.error,
    createdAt: r.created_at,
  };
}

export function latestRound(prId: string): ReviewRound | null {
  const r = db
    .prepare("SELECT * FROM review_rounds WHERE pr_id = ? ORDER BY round_no DESC LIMIT 1")
    .get(prId) as RoundRow | undefined;
  return r ? mapRound(r) : null;
}

export function getRound(id: string): ReviewRound {
  const r = db.prepare("SELECT * FROM review_rounds WHERE id = ?").get(id) as RoundRow | undefined;
  if (!r) throw new NotFound(`Round ${id} not found`);
  return mapRound(r);
}

export function listRounds(prId: string): ReviewRound[] {
  return (
    db.prepare("SELECT * FROM review_rounds WHERE pr_id = ? ORDER BY round_no").all(prId) as RoundRow[]
  ).map(mapRound);
}

export function updateRound(id: string, patch: Partial<Omit<RoundRow, "id">>) {
  const keys = Object.keys(patch);
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = @${k}`).join(", ");
  db.prepare(`UPDATE review_rounds SET ${sets} WHERE id = @id`).run({ ...patch, id });
  const prId = (db.prepare("SELECT pr_id FROM review_rounds WHERE id = ?").get(id) as { pr_id: string })
    .pr_id;
  publishReview(prId);
}

type FindingRow = {
  id: string;
  round_id: string;
  ordinal: number;
  severity: Finding["severity"];
  title: string;
  body: string;
  path: string | null;
  side: Finding["side"];
  start_line: number | null;
  line: number | null;
  quoted_code: string | null;
  suggestion: string | null;
};

export function listFindings(prId: string): Finding[] {
  const rows = db
    .prepare(
      `SELECT f.* FROM findings f JOIN review_rounds r ON r.id = f.round_id
       WHERE r.pr_id = ? ORDER BY r.round_no, f.ordinal`,
    )
    .all(prId) as FindingRow[];
  return rows.map((r) => ({
    id: r.id,
    roundId: r.round_id,
    ordinal: r.ordinal,
    severity: r.severity,
    title: r.title,
    body: r.body,
    path: r.path,
    side: r.side,
    startLine: r.start_line,
    line: r.line,
    quotedCode: r.quoted_code,
    suggestion: r.suggestion,
  }));
}

function sessionCwd(id: string): string | null {
  const row = db.prepare("SELECT cwd FROM sessions WHERE id = ?").get(id) as { cwd: string } | undefined;
  return row?.cwd ?? null;
}

export function mapReviewPr(r: PrRow, agentRunning: boolean): ReviewPr {
  const thread = reviewThread(r.id);
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    thread,
    number: r.number,
    url: r.url,
    title: r.title,
    author: r.author,
    source: r.source as ReviewPr["source"],
    requestActive: !!r.request_active,
    isDraft: !!r.is_draft,
    headSha: r.head_sha,
    headRef: r.head_ref,
    baseRef: r.base_ref,
    state: r.state,
    reviewDecision: (r.review_decision as ReviewDecision | null) ?? null,
    worktreePath: r.review_session_id ? sessionCwd(r.review_session_id) : null,
    updatedAtGh: r.updated_at_gh,
    latestRound: latestRound(r.id),
    agentRunning,
    needsYou: pendingCount(thread),
    createdAt: r.created_at,
  };
}

let isThreadRunning: (thread: ThreadId) => boolean = () => false;
export function setThreadRunningProbe(fn: (thread: ThreadId) => boolean) {
  isThreadRunning = fn;
}

export function getReview(prId: string): ReviewPr {
  const row = getPrRow(prId);
  return mapReviewPr(row, isThreadRunning(reviewThread(prId)));
}

export function listReviews(): ReviewPr[] {
  const rows = db
    .prepare("SELECT * FROM prs WHERE role = 'review' AND dismissed_at IS NULL ORDER BY updated_at_gh DESC")
    .all() as PrRow[];
  return rows.map((r) => mapReviewPr(r, isThreadRunning(reviewThread(r.id))));
}

export function publishReview(prId: string) {
  const row = db.prepare("SELECT * FROM prs WHERE id = ?").get(prId) as PrRow | undefined;
  if (row?.role !== "review") return;
  if (row.dismissed_at) bus.publish({ type: "review_removed", id: prId });
  else bus.publish({ type: "review", review: mapReviewPr(row, isThreadRunning(reviewThread(prId))) });
}

// ---------- chats ----------

export type ChatRow = {
  id: string;
  workspace_id: string;
  title: string;
  session_id: string | null;
  model: string | null;
  effort: Effort | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

export function getChatRow(id: string): ChatRow {
  const row = db.prepare("SELECT * FROM chats WHERE id = ?").get(id) as ChatRow | undefined;
  if (!row) throw new NotFound(`Chat ${id} not found`);
  return row;
}

export function mapChat(r: ChatRow): Chat {
  const thread = chatThread(r.id);
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    thread,
    title: r.title,
    model: r.model,
    effort: r.effort,
    agentRunning: isThreadRunning(thread),
    activity: activity.get(thread) ?? null,
    needsYou: pendingCount(thread),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    archivedAt: r.archived_at,
  };
}

export function getChat(id: string): Chat {
  return mapChat(getChatRow(id));
}

export function listChats(): Chat[] {
  return (
    db.prepare("SELECT * FROM chats WHERE archived_at IS NULL ORDER BY updated_at DESC").all() as ChatRow[]
  ).map(mapChat);
}

/** Also bumps updated_at, so an empty patch marks the chat as recently used. */
export function updateChat(id: string, patch: Partial<Omit<ChatRow, "id" | "updated_at">>) {
  const sets = [...Object.keys(patch).map((k) => `${k} = @${k}`), "updated_at = @updated_at"].join(", ");
  db.prepare(`UPDATE chats SET ${sets} WHERE id = @id`).run({
    ...patch,
    updated_at: now(),
    id,
  });
  publishChat(id);
}

export function publishChat(id: string) {
  const row = db.prepare("SELECT * FROM chats WHERE id = ?").get(id) as ChatRow | undefined;
  if (!row) return;
  if (row.archived_at) bus.publish({ type: "chat_removed", id });
  else bus.publish({ type: "chat", chat: mapChat(row) });
}

export function publishThreadOwner(thread: ThreadId) {
  const [kind, id] = thread.split(":") as [string, string];
  if (kind === "item") publishItem(id);
  else if (kind === "chat") publishChat(id);
  else publishReview(id);
}

// ---------- events ----------

type EventRow = {
  seq: number;
  thread: ThreadId;
  session_id: string | null;
  kind: ChatEventKind;
  payload: string;
  created_at: string;
};

function mapEvent(r: EventRow): ChatEvent {
  return {
    seq: r.seq,
    thread: r.thread,
    sessionId: r.session_id,
    kind: r.kind,
    payload: JSON.parse(r.payload),
    createdAt: r.created_at,
  } as ChatEvent;
}

const insertEvent = () =>
  db.prepare("INSERT INTO events (thread, session_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?)");

export function appendEvent<K extends ChatEventKind>(
  thread: ThreadId,
  sessionId: string | null,
  kind: K,
  payload: ChatEventPayloads[K],
): ChatEvent {
  const createdAt = now();
  const info = insertEvent().run(thread, sessionId, kind, JSON.stringify(payload), createdAt);
  const event = {
    seq: Number(info.lastInsertRowid),
    thread,
    sessionId,
    kind,
    payload,
    createdAt,
  } as ChatEvent;
  bus.publish({ type: "event", event });
  return event;
}

export function notice(thread: ThreadId, level: "info" | "warn" | "error", text: string, detail?: string) {
  return appendEvent(thread, null, "notice", detail ? { level, text, detail } : { level, text });
}

export function threadEvents(thread: string, before: number | null, limit: number) {
  const rows = (
    before
      ? db
          .prepare("SELECT * FROM events WHERE thread = ? AND seq < ? ORDER BY seq DESC LIMIT ?")
          .all(thread, before, limit + 1)
      : db.prepare("SELECT * FROM events WHERE thread = ? ORDER BY seq DESC LIMIT ?").all(thread, limit + 1)
  ) as EventRow[];
  const hasMore = rows.length > limit;
  return { events: rows.slice(0, limit).reverse().map(mapEvent), hasMore };
}

export function eventsAfter(seq: number, limit = 5000): ChatEvent[] {
  return (
    db.prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?").all(seq, limit) as EventRow[]
  ).map(mapEvent);
}

export function lastSeq(): number {
  return (db.prepare("SELECT COALESCE(MAX(seq), 0) AS s FROM events").get() as { s: number }).s;
}

// ---------- interactions ----------

type InteractionRow = {
  id: string;
  thread: ThreadId;
  session_id: string | null;
  kind: InteractionKind;
  tool_use_id: string | null;
  request: string;
  status: InteractionStatus;
  response: string | null;
  created_at: string;
  answered_at: string | null;
  delivered_at: string | null;
};

export type InteractionRecord = Interaction & { sessionId: string | null; toolUseId: string | null };

function mapInteraction(r: InteractionRow): InteractionRecord {
  return {
    id: r.id,
    thread: r.thread,
    kind: r.kind,
    status: r.status,
    request: JSON.parse(r.request),
    response: parseJson<InteractionResponse | null>(r.response, null),
    createdAt: r.created_at,
    answeredAt: r.answered_at,
    sessionId: r.session_id,
    toolUseId: r.tool_use_id,
  };
}

function toPublic({ sessionId: _s, toolUseId: _t, ...rest }: InteractionRecord): Interaction {
  return rest;
}

export function createInteraction(input: {
  thread: ThreadId;
  sessionId: string | null;
  kind: InteractionKind;
  toolUseId: string | null;
  request: InteractionRequest;
}): InteractionRecord {
  const id = newId();
  db.prepare(
    `INSERT INTO interactions (id, thread, session_id, kind, tool_use_id, request, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
  ).run(id, input.thread, input.sessionId, input.kind, input.toolUseId, JSON.stringify(input.request), now());
  const rec = getInteraction(id);
  bus.publish({ type: "interaction", interaction: toPublic(rec) });
  appendEvent(input.thread, input.sessionId, "interaction", { interactionId: id, kind: input.kind });
  publishThreadOwner(input.thread);
  return rec;
}

export function getInteraction(id: string): InteractionRecord {
  const r = db.prepare("SELECT * FROM interactions WHERE id = ?").get(id) as InteractionRow | undefined;
  if (!r) throw new NotFound(`Interaction ${id} not found`);
  return mapInteraction(r);
}

export function setInteractionStatus(id: string, status: InteractionStatus, response?: InteractionResponse) {
  const ts = now();
  db.prepare(
    `UPDATE interactions SET status = ?, response = COALESCE(?, response),
       answered_at = CASE WHEN ? IN ('answered','delivered') AND answered_at IS NULL THEN ? ELSE answered_at END,
       delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END
     WHERE id = ?`,
  ).run(status, response ? JSON.stringify(response) : null, status, ts, status, ts, id);
  const rec = getInteraction(id);
  bus.publish({ type: "interaction", interaction: toPublic(rec) });
  publishThreadOwner(rec.thread);
  return rec;
}

export function pendingInteractions(thread?: ThreadId): InteractionRecord[] {
  const rows = (
    thread
      ? db
          .prepare("SELECT * FROM interactions WHERE thread = ? AND status IN ('pending','answered')")
          .all(thread)
      : db.prepare("SELECT * FROM interactions WHERE status IN ('pending','answered')").all()
  ) as InteractionRow[];
  return rows.map(mapInteraction);
}

/** Interactions shown in the UI: everything still open plus the last 500 resolved ones. */
export function listInteractionsForUi(): Interaction[] {
  const rows = db
    .prepare(
      `SELECT * FROM interactions WHERE status IN ('pending','answered')
       UNION SELECT * FROM (SELECT * FROM interactions ORDER BY created_at DESC LIMIT 500)`,
    )
    .all() as InteractionRow[];
  return rows.map((r) => toPublic(mapInteraction(r)));
}

export function cancelPendingInteractions(thread: ThreadId, status: "cancelled" | "expired" = "cancelled") {
  for (const rec of pendingInteractions(thread)) {
    if (rec.status === "pending") setInteractionStatus(rec.id, status);
  }
}

// ---------- errors ----------

export class NotFound extends Error {}
export class BadRequest extends Error {}
