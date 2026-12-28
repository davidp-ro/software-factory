import { z } from "zod";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

/** The stages of an item, in order. Discuss is for questions and investigation, and never moves on by itself. */
export const MODES = ["discuss", "planning", "implement", "refinement"] as const;
export type Mode = (typeof MODES)[number];

export type ItemStatus =
  | "intake"
  | "intake_failed"
  | "provisioning"
  | "setup_failed"
  | "queued"
  | "running"
  | "idle"
  | "waiting_user"
  | "watching"
  | "collecting"
  | "paused"
  | "rate_limited"
  | "interrupted"
  | "error"
  | "done_merged"
  | "closed_unmerged";

/** A thread is one chat transcript: `item:<itemId>`, `review:<prId>` or `chat:<chatId>`. */
export type ThreadId = `item:${string}` | `review:${string}` | `chat:${string}`;

export interface Workspace {
  id: string;
  name: string;
  repoPath: string;
  ghOwner: string;
  ghRepo: string;
  ownerIsOrg: boolean;
  defaultBase: string;
  reviewTeamSlug: string | null;
  setupScript: string | null;
  copyGlobs: string[];
  allowRules: string[];
  linearStatusMap: { started: string; review: string };
  createdAt: string;
}

export interface PrepDocument {
  title: string;
  url: string | null;
  source: string;
  summary: string | null;
}

export interface PrepContext {
  identifier: string;
  title: string;
  url: string;
  branchName: string | null;
  state: string | null;
  summary: string;
  description: string;
  project: { name: string; url: string | null; summary: string | null } | null;
  milestone: { name: string; summary: string | null } | null;
  documents: PrepDocument[];
  attachments: PrepDocument[];
  comments: { author: string; body: string }[];
  openQuestions: string[];
}

/** Someone reviewing a PR the factory opened. */
export interface PrReviewer {
  login: string;
  /** Their latest review, or null when they haven't reviewed yet. */
  state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED" | null;
  /** A review is currently requested from them. */
  requested: boolean;
}

export interface PrSummary {
  id: string;
  number: number;
  url: string;
  title: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  isDraft: boolean;
  headSha: string | null;
  checksState: string | null;
  mergeState: string | null;
  reviewDecision: string | null;
  reviewers: PrReviewer[];
}

export interface Item {
  id: string;
  workspaceId: string;
  thread: ThreadId;
  /** Null for work described by the user instead of a ticket. */
  linearKey: string | null;
  linearUrl: string | null;
  title: string | null;
  /** What the user wrote when starting it: the work itself, or a note next to the ticket. */
  description: string | null;
  mode: Mode;
  status: ItemStatus;
  statusReason: string | null;
  queuedMode: Mode | null;
  /** Whether the item moves on to the next stage by itself. */
  autoAdvance: boolean;
  baseBranch: string;
  branch: string | null;
  worktreePath: string | null;
  model: string | null;
  effort: Effort | null;
  prep: PrepContext | null;
  planMd: string | null;
  planApprovedAt: string | null;
  pr: PrSummary | null;
  /** Live one-line description of what the agent is doing, e.g. "Bash: pnpm test". */
  activity: string | null;
  /** Count of pending interactions plus escalations that need you. */
  needsYou: number;
  costUsd: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** What to call an item in a sentence: its issue key, or its title when it has no ticket. */
export const itemLabel = (item: Pick<Item, "linearKey" | "title">): string =>
  item.linearKey ?? item.title ?? "Untitled work";

export type ReviewStatus =
  | "preparing"
  | "reviewing"
  | "findings_ready"
  | "chatting"
  | "awaiting_confirm"
  | "posting"
  | "posted"
  | "failed"
  | "interrupted"
  | "cancelled";

export type ReviewEvent = "APPROVE" | "REQUEST_CHANGES" | "COMMENT";

export interface Finding {
  id: string;
  roundId: string;
  ordinal: number;
  severity: "blocker" | "major" | "minor" | "nit" | "question" | "praise";
  title: string;
  body: string;
  path: string | null;
  side: "LEFT" | "RIGHT" | null;
  startLine: number | null;
  line: number | null;
  quotedCode: string | null;
  suggestion: string | null;
}

/** The first line of a report_findings result; the thread shows that round's findings in its place. */
export const findingsHeading = (roundId: string) => `Findings recorded for round ${roundId}.`;

export const findingsRound = (toolResult: string): string | null =>
  /^Findings recorded for round (\S+)\.\n/.exec(toolResult)?.[1] ?? null;

export type AnchorStatus = "exact" | "reanchored" | "body_only";

export interface DraftComment {
  path: string;
  side: "LEFT" | "RIGHT";
  line: number | null;
  startLine: number | null;
  body: string;
  findingOrdinal: number | null;
  anchorStatus: AnchorStatus;
  note: string | null;
}

export interface ReviewDraft {
  event: ReviewEvent;
  body: string;
  comments: DraftComment[];
  commitSha: string;
  warnings: string[];
}

/** How a round reviews: one agent on its own, or superpowers' code review skill with a separate reviewer. */
export type ReviewMethod = "standard" | "superpowers";

/** The superpowers plugin among installed plugin ids, whichever marketplace it came from. */
export const superpowersPlugin = (installed: string[]): string | null =>
  installed.find((id) => id.startsWith("superpowers@")) ?? null;

export interface ReviewRound {
  id: string;
  prId: string;
  roundNo: number;
  kind: "initial" | "incremental" | "fresh";
  method: ReviewMethod;
  status: ReviewStatus;
  sessionId: string | null;
  baseSha: string | null;
  headSha: string | null;
  summary: string | null;
  suggestedVerdict: ReviewEvent | null;
  draft: ReviewDraft | null;
  postedUrl: string | null;
  postedVerdict: ReviewEvent | null;
  postedAt: string | null;
  error: string | null;
  createdAt: string;
}

export interface ReviewPr {
  id: string;
  workspaceId: string;
  thread: ThreadId;
  number: number;
  url: string;
  title: string;
  author: string | null;
  source: "user" | "team" | "manual";
  requestActive: boolean;
  isDraft: boolean;
  headSha: string | null;
  headRef: string | null;
  baseRef: string | null;
  state: "OPEN" | "MERGED" | "CLOSED";
  /** GitHub's overall review decision for the PR. */
  reviewDecision: ReviewDecision | null;
  /** The checkout the review agent works in, once a round has prepared it. */
  worktreePath: string | null;
  updatedAtGh: string | null;
  latestRound: ReviewRound | null;
  /** True while a review agent is running a turn for this PR. */
  agentRunning: boolean;
  needsYou: number;
  createdAt: string;
}

export type ReviewDecision = "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED";

/** A free-form conversation about one workspace. */
export interface Chat {
  id: string;
  workspaceId: string;
  thread: ThreadId;
  title: string;
  model: string | null;
  effort: Effort | null;
  agentRunning: boolean;
  activity: string | null;
  needsYou: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** What a chat's start_implementation / start_reviews tool did for one requested piece of work. */
export interface StartResult {
  ref: string;
  kind: "item" | "review";
  status: "started" | "exists" | "failed";
  id?: string;
  label: string;
  message?: string;
}

export interface ReviewDetail {
  pr: ReviewPr;
  rounds: ReviewRound[];
  findings: Finding[];
}

export type InteractionKind = "question" | "tool_approval" | "plan_approval" | "review_post";
export type InteractionStatus = "pending" | "answered" | "delivered" | "cancelled" | "expired";

export interface QuestionRequest {
  questions: {
    question: string;
    header: string;
    multiSelect: boolean;
    options: { label: string; description: string; preview?: string }[];
  }[];
}
export interface ToolApprovalRequest {
  toolName: string;
  input: unknown;
  /** Human readable summary, e.g. the Bash command. */
  summary: string;
  reason: string | null;
  canAlwaysAllow: boolean;
}
export interface PlanApprovalRequest {
  plan: string;
  planFilePath: string | null;
}
export type ReviewPostRequest = ReviewDraft & { roundId: string; prUrl: string };

export type InteractionRequest =
  | QuestionRequest
  | ToolApprovalRequest
  | PlanApprovalRequest
  | ReviewPostRequest;

export interface Interaction {
  id: string;
  thread: ThreadId;
  kind: InteractionKind;
  status: InteractionStatus;
  request: InteractionRequest;
  response: InteractionResponse | null;
  createdAt: string;
  answeredAt: string | null;
}

export const QuestionResponse = z.object({
  kind: z.literal("question"),
  /** question text -> selected label(s) or free text */
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
  /** Free-form reply instead of answering the structured questions. */
  response: z.string().optional(),
});
export const ToolApprovalResponse = z.object({
  kind: z.literal("tool_approval"),
  decision: z.enum(["allow", "allow_always", "deny"]),
  message: z.string().optional(),
});
export const PlanApprovalResponse = z.object({
  kind: z.literal("plan_approval"),
  /** `approve_only` saves the plan without implementing it. */
  decision: z.enum(["approve", "approve_only", "feedback"]),
  feedback: z.string().optional(),
});
export const ReviewPostResponse = z.object({
  kind: z.literal("review_post"),
  decision: z.enum(["post", "cancel"]),
});
export const InteractionResponse = z.discriminatedUnion("kind", [
  QuestionResponse,
  ToolApprovalResponse,
  PlanApprovalResponse,
  ReviewPostResponse,
]);
export type InteractionResponse = z.infer<typeof InteractionResponse>;

/** Persisted chat events. `seq` is global and monotonic (also the SSE id). */
export type ChatEventKind =
  | "user_text"
  | "assistant_text"
  | "thinking"
  | "tool_call"
  | "tool_result"
  | "result"
  | "mode_change"
  | "notice"
  | "interaction"
  | "session_start";

export interface ChatEventPayloads {
  user_text: { text: string; source: "user" | "factory" };
  assistant_text: { text: string; parent: string | null };
  thinking: { text: string; parent: string | null };
  tool_call: { toolUseId: string; name: string; input: unknown; parent: string | null };
  tool_result: { toolUseId: string; content: string; isError: boolean; parent: string | null };
  result: {
    subtype: string;
    isError: boolean;
    costUsd: number;
    durationMs: number;
    numTurns: number;
    terminalReason: string | null;
    errors: string[];
  };
  mode_change: { permissionMode: string; mode: Mode | null };
  notice: { level: "info" | "warn" | "error"; text: string; detail?: string };
  interaction: { interactionId: string; kind: InteractionKind };
  session_start: { role: string; model: string | null; effort: Effort | null; resumed: boolean };
}

export type ChatEvent = {
  [K in ChatEventKind]: {
    seq: number;
    thread: ThreadId;
    sessionId: string | null;
    kind: K;
    payload: ChatEventPayloads[K];
    createdAt: string;
  };
}[ChatEventKind];

export interface UsageWindow {
  key: string;
  label: string;
  utilization: number | null;
  resetsAt: string | null;
}

export interface Health {
  usage: {
    windows: UsageWindow[];
    subscription: string | null;
    fetchedAt: string | null;
    error: string | null;
  };
  rateLimit: {
    status: "allowed" | "allowed_warning" | "rejected";
    resetsAt: string | null;
    window: string | null;
  };
  signIn: { method: string | null; endsAt: string | null; endsEarliest: string | null; error: string | null };
  gh: { ok: boolean; login: string | null; error: string | null };
  agents: { live: number; running: number; maxConcurrent: number; queued: number };
}

export interface ModelOption {
  value: string;
  label: string;
  efforts: Effort[];
}

export interface RoleDefaults {
  model: string;
  effort: Effort;
}

export interface FontChoice {
  preset: "plex" | "system" | "custom";
  /** Font family name for the custom preset, as installed on this Mac. */
  custom: string;
}

export interface Appearance {
  theme: "system" | "dark" | "light";
  /** Body text size in px; the rest of the type scale follows it. */
  fontSize: number;
  font: FontChoice;
  monoFont: FontChoice;
  /** Hex colors; empty means the theme default. */
  attentionColor: string;
  accentColor: string;
}

export const FONT_SIZE_RANGE = { min: 12, max: 17 } as const;

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  fontSize: 14,
  font: { preset: "plex", custom: "" },
  monoFont: { preset: "plex", custom: "" },
  attentionColor: "",
  accentColor: "",
};

export interface Settings {
  /** How agents refer to you. Empty uses the macOS username. */
  userName: string;
  defaults: {
    prep: RoleDefaults;
    discuss: RoleDefaults;
    planning: RoleDefaults;
    implement: RoleDefaults;
    refinement: RoleDefaults;
    review: RoleDefaults;
    chat: RoleDefaults;
  };
  pluginDenylist: string[];
  maxConcurrentTurns: number;
  pauseBackgroundAbovePct: number;
  poll: { inboxSec: number; prHotSec: number; prWarmSec: number; prColdSec: number };
  batch: { quietSec: number; capSec: number; checksWaitCapSec: number };
  guards: { maxAgentRepliesPerThread: number; maxBotOnlyBatches: number; maxSameCheckFailures: number };
  bots: { actionable: string[]; ignored: string[] };
  /** Review other people's PRs with superpowers' code review skill, unless a round says otherwise. */
  superpowersReviews: boolean;
  /** After refinement addresses someone's feedback, ask them to review again. */
  rerequestReviews: boolean;
  notifications: boolean;
  publicUrl: string;
  appearance: Appearance;
}

export interface Bootstrap {
  workspaces: Workspace[];
  items: Item[];
  reviews: ReviewPr[];
  chats: Chat[];
  interactions: Interaction[];
  health: Health;
  settings: Settings;
  models: ModelOption[];
  installedPlugins: string[];
  /** The macOS username, used when no name is set. */
  deviceUser: string;
  lastSeq: number;
}

/** Messages on GET /api/stream. Chat events carry an SSE id; everything else is a live patch. */
export type StreamMessage =
  | { type: "event"; event: ChatEvent }
  | {
      type: "delta";
      thread: ThreadId;
      sessionId: string;
      parent: string | null;
      text: string;
      kind: "text" | "thinking";
    }
  | { type: "activity"; thread: ThreadId; text: string | null }
  | { type: "item"; item: Item }
  | { type: "item_removed"; id: string }
  | { type: "review"; review: ReviewPr }
  | { type: "review_removed"; id: string }
  | { type: "chat"; chat: Chat }
  | { type: "chat_removed"; id: string }
  | { type: "interaction"; interaction: Interaction }
  | { type: "workspace"; workspace: Workspace }
  | { type: "workspace_removed"; id: string }
  | { type: "health"; health: Health }
  | { type: "settings"; settings: Settings };

// ---- Request bodies ----

export const CreateWorkspaceBody = z.object({ repoPath: z.string().min(1), name: z.string().optional() });
export const UpdateWorkspaceBody = z.object({
  name: z.string().optional(),
  defaultBase: z.string().optional(),
  reviewTeamSlug: z.string().nullable().optional(),
  setupScript: z.string().nullable().optional(),
  copyGlobs: z.array(z.string()).optional(),
  allowRules: z.array(z.string()).optional(),
  linearStatusMap: z.object({ started: z.string(), review: z.string() }).optional(),
});
export const START_MODES = ["discuss", "planning"] as const;
export type StartMode = (typeof START_MODES)[number];

/** A ticket, described work, or a ticket with a note. */
export const CreateItemBody = z
  .object({
    workspaceId: z.string(),
    linear: z.string().trim().min(1).optional(),
    description: z.string().trim().min(1).optional(),
    /** Left out, a ticket starts in Planning and described work in Discuss. */
    startIn: z.enum(START_MODES).optional(),
    /** Left out, it is on for a ticket and off for described work. */
    autoAdvance: z.boolean().optional(),
    baseBranch: z.string().optional(),
  })
  .refine((b) => b.linear || b.description, { message: "Give a Linear issue or describe the work" });
export const UpdateItemBody = z.object({
  model: z.string().optional(),
  effort: z.enum(EFFORTS).optional(),
  autoAdvance: z.boolean().optional(),
});
export const SwitchModeBody = z.object({ mode: z.enum(MODES), when: z.enum(["now", "after_turn"]) });
export const SendMessageBody = z.object({ text: z.string().min(1) });
export const AddReviewBody = z.object({ workspaceId: z.string(), pr: z.string().min(1) });
/** `superpowers` picks the review method for this round; left out, the setting decides. */
export const StartReviewBody = z.object({ superpowers: z.boolean().optional() });
export const NewRoundBody = z.object({ fresh: z.boolean(), superpowers: z.boolean().optional() });
export const CreateChatBody = z.object({ workspaceId: z.string(), text: z.string().min(1) });
export const UpdateChatBody = UpdateItemBody.omit({ autoAdvance: true });
export const OpenBody = z.object({
  target: z.object({ kind: z.enum(["item", "review", "chat", "workspace"]), id: z.string() }),
  app: z.enum(["vscode", "finder", "terminal"]),
  /** A file inside the target's folder, relative to it. */
  file: z.string().min(1).optional(),
  line: z.number().int().positive().optional(),
});
export const OpenUrlBody = z.object({ url: z.url({ protocol: /^https?$/, error: "Not a web link" }) });
export const RequestReviewBody = z.object({
  reviewers: z
    .array(z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, "Not a GitHub login"))
    .min(1)
    .max(15),
});
export type RequestReviewBody = z.infer<typeof RequestReviewBody>;

export const UpdateSettingsBody = z.record(z.string(), z.unknown());

export type CreateWorkspaceBody = z.infer<typeof CreateWorkspaceBody>;
export type UpdateWorkspaceBody = z.infer<typeof UpdateWorkspaceBody>;
export type CreateItemBody = z.infer<typeof CreateItemBody>;
export type UpdateItemBody = z.infer<typeof UpdateItemBody>;
export type SwitchModeBody = z.infer<typeof SwitchModeBody>;
export type AddReviewBody = z.infer<typeof AddReviewBody>;
export type StartReviewBody = z.infer<typeof StartReviewBody>;
export type NewRoundBody = z.infer<typeof NewRoundBody>;
export type CreateChatBody = z.infer<typeof CreateChatBody>;
export type UpdateChatBody = z.infer<typeof UpdateChatBody>;
export type OpenBody = z.infer<typeof OpenBody>;
export type OpenUrlBody = z.infer<typeof OpenUrlBody>;

/** Mutating requests must send this header; it forces a CORS preflight that the server never approves. */
export const CSRF_HEADER = "x-software-factory";

export const API_ROUTES = {
  bootstrap: "GET /api/bootstrap",
  stream: "GET /api/stream (SSE, Last-Event-ID supported)",
  threadEvents: "GET /api/threads/:thread/events?before=<seq>&limit=<n>",
  createWorkspace: "POST /api/workspaces",
  updateWorkspace: "PATCH /api/workspaces/:id",
  deleteWorkspace: "DELETE /api/workspaces/:id",
  branches: "GET /api/workspaces/:id/branches",
  createItem: "POST /api/items",
  updateItem: "PATCH /api/items/:id",
  switchMode: "POST /api/items/:id/mode",
  itemMessage: "POST /api/items/:id/messages",
  itemStop: "POST /api/items/:id/stop",
  itemRetry: "POST /api/items/:id/retry",
  itemArchive: "POST /api/items/:id/archive",
  itemRequestReview: "POST /api/items/:id/request-review",
  respond: "POST /api/interactions/:id/respond",
  addReview: "POST /api/reviews",
  reviewDetail: "GET /api/reviews/:id",
  startReview: "POST /api/reviews/:id/start",
  reviewMessage: "POST /api/reviews/:id/messages",
  newRound: "POST /api/reviews/:id/new-round",
  reviewStop: "POST /api/reviews/:id/stop",
  dismissReview: "DELETE /api/reviews/:id",
  createChat: "POST /api/chats",
  updateChat: "PATCH /api/chats/:id",
  chatMessage: "POST /api/chats/:id/messages",
  chatStop: "POST /api/chats/:id/stop",
  archiveChat: "DELETE /api/chats/:id",
  open: "POST /api/open",
  openUrl: "POST /api/open-url",
  updateSettings: "PATCH /api/settings",
  refreshHealth: "POST /api/health/refresh",
  pollNow: "POST /api/poll",
} as const;
