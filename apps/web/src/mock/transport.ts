import type {
  Bootstrap,
  Chat,
  ChatEvent,
  ChatEventKind,
  ChatEventPayloads,
  CreateItemBody,
  Finding,
  Interaction,
  InteractionResponse,
  Item,
  Mode,
  PlanApprovalRequest,
  ReviewPostRequest,
  ReviewPr,
  ReviewRound,
  Settings,
  StreamMessage,
  ThreadId,
  Workspace,
} from "@sf/shared";
import { findingsHeading } from "@sf/shared";
import { ApiError, type Method, type StreamHandlers, type Transport } from "../lib/transport";
import * as fx from "./fixtures";

const db = {
  workspaces: structuredClone(fx.workspaces),
  items: structuredClone(fx.items),
  reviews: structuredClone(fx.reviews),
  chats: structuredClone(fx.chats),
  rounds: structuredClone(fx.rounds),
  findings: structuredClone(fx.findings),
  interactions: structuredClone(fx.interactions),
  events: structuredClone(fx.events) as Record<string, ChatEvent[]>,
  health: structuredClone(fx.health),
  settings: structuredClone(fx.settings),
};

const listeners = new Set<StreamHandlers>();
const now = () => new Date().toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let counter = 0;
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}`;

function emit(msg: StreamMessage) {
  for (const l of listeners) l.onMessage(structuredClone(msg));
}

function push<K extends ChatEventKind>(
  thread: ThreadId,
  sessionId: string | null,
  kind: K,
  payload: ChatEventPayloads[K],
) {
  const event = { seq: fx.nextSeq(), thread, sessionId, kind, payload, createdAt: now() } as ChatEvent;
  const list = db.events[thread] ?? [];
  list.push(event);
  db.events[thread] = list;
  emit({ type: "event", event });
  return event;
}

function findItem(id: string): Item {
  const item = db.items.find((i) => i.id === id);
  if (!item) throw new ApiError("Item not found", 404);
  return item;
}

function findReview(id: string): ReviewPr {
  const pr = db.reviews.find((r) => r.id === id);
  if (!pr) throw new ApiError("Pull request not found", 404);
  return pr;
}

function findChat(id: string): Chat {
  const chat = db.chats.find((c) => c.id === id);
  if (!chat) throw new ApiError("Chat not found", 404);
  return chat;
}

function patchChat(id: string, patch: Partial<Chat>) {
  const chat = findChat(id);
  Object.assign(chat, patch, { updatedAt: now() });
  emit(chat.archivedAt ? { type: "chat_removed", id } : { type: "chat", chat });
  return chat;
}

async function chatTurn(chat: Chat, text: string) {
  push(chat.thread, "sess_chat", "user_text", { text, source: "user" });
  patchChat(chat.id, { agentRunning: true, activity: "Thinking" });
  await sleep(900);
  push(chat.thread, "sess_chat", "assistant_text", {
    text: `This is the mock chat. In the real factory I'd read the repo and Linear to answer: "${text}"`,
    parent: null,
  });
  patchChat(chat.id, { agentRunning: false, activity: null });
}

function patchItem(id: string, patch: Partial<Item>) {
  const item = findItem(id);
  Object.assign(item, patch, { updatedAt: now() });
  emit({ type: "item", item });
  return item;
}

function syncReview(pr: ReviewPr, patch: Partial<ReviewPr> = {}) {
  Object.assign(pr, patch);
  pr.latestRound = db.rounds[pr.id]?.at(-1) ?? null;
  emit({ type: "review", review: pr });
}

function sessionOf(thread: ThreadId): string {
  const list = db.events[thread] ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]?.sessionId;
    if (s) return s;
  }
  return uid("sess");
}

/** Streams a reply the way the daemon does: activity, deltas, then the persisted text and a result. */
async function streamReply(
  thread: ThreadId,
  text: string,
  opts: { tool?: { name: string; input: unknown; output: string } } = {},
) {
  const sessionId = sessionOf(thread);
  emit({ type: "activity", thread, text: "Thinking" });
  await sleep(500);
  if (opts.tool) {
    const toolUseId = uid("tu");
    emit({ type: "activity", thread, text: `${opts.tool.name}: running` });
    push(thread, sessionId, "tool_call", {
      toolUseId,
      name: opts.tool.name,
      input: opts.tool.input,
      parent: null,
    });
    await sleep(900);
    push(thread, sessionId, "tool_result", {
      toolUseId,
      content: opts.tool.output,
      isError: false,
      parent: null,
    });
  }
  emit({ type: "activity", thread, text: "Writing" });
  const words = text.split(/(?<= )/);
  for (const w of words) {
    emit({ type: "delta", thread, sessionId, parent: null, text: w, kind: "text" });
    await sleep(35);
  }
  push(thread, sessionId, "assistant_text", { text, parent: null });
  push(thread, sessionId, "result", {
    subtype: "success",
    isError: false,
    costUsd: 0.05 + Math.random() * 0.2,
    durationMs: 4000 + Math.random() * 8000,
    numTurns: 2,
    terminalReason: null,
    errors: [],
  });
  emit({ type: "activity", thread, text: null });
}

async function runItemTurn(
  id: string,
  text: string,
  opts?: Parameters<typeof streamReply>[2],
  after: Item["status"] = "idle",
) {
  const item = patchItem(id, { status: "running", activity: "Thinking" });
  await streamReply(item.thread, text, opts);
  const cur = findItem(id);
  const mode = cur.queuedMode ?? cur.mode;
  if (cur.queuedMode)
    push(cur.thread, sessionOf(cur.thread), "mode_change", { permissionMode: permissionFor(mode), mode });
  patchItem(id, { status: after, activity: null, mode, queuedMode: null, costUsd: cur.costUsd + 0.12 });
}

function permissionFor(mode: Mode) {
  return mode === "planning" ? "plan" : "auto";
}

function setInteraction(interaction: Interaction, response: InteractionResponse) {
  Object.assign(interaction, { status: "answered", response, answeredAt: now() });
  emit({ type: "interaction", interaction });
}

function respond(id: string, body: InteractionResponse) {
  const interaction = db.interactions.find((i) => i.id === id);
  if (!interaction) throw new ApiError("Interaction not found", 404);
  if (interaction.status !== "pending") throw new ApiError("This was already answered", 409);
  setInteraction(interaction, body);

  const [kind, ownerId] = interaction.thread.split(":") as ["item" | "review", string];
  if (kind === "item") {
    const item = findItem(ownerId);
    patchItem(item.id, { needsYou: Math.max(0, item.needsYou - 1) });
    if (body.kind === "plan_approval" && body.decision === "approve") {
      const plan = (interaction.request as PlanApprovalRequest).plan;
      patchItem(item.id, { planMd: plan, planApprovedAt: now(), mode: "implement" });
      push(item.thread, sessionOf(item.thread), "mode_change", {
        permissionMode: "acceptEdits",
        mode: "implement",
      });
      void runItemTurn(item.id, "Plan approved. Starting with the API client, then the panel.", {
        tool: {
          name: "Read",
          input: { file_path: "apps/web/src/lib/billing/api.ts" },
          output: "export const getInvoices = ...",
        },
      });
    } else if (body.kind === "plan_approval" && body.decision === "approve_only") {
      patchItem(item.id, {
        planMd: (interaction.request as PlanApprovalRequest).plan,
        planApprovedAt: now(),
        status: "idle",
      });
    } else if (body.kind === "plan_approval") {
      push(item.thread, null, "user_text", { text: body.feedback ?? "", source: "user" });
      void runItemTurn(item.id, "Understood. I'll revise the plan with that in mind.");
    } else if (body.kind === "tool_approval") {
      if (body.decision === "deny") {
        push(item.thread, null, "notice", {
          level: "info",
          text: body.message ? `Denied: ${body.message}` : "Denied",
        });
        void runItemTurn(item.id, "OK, I won't run that. I'll use the local test database instead.");
      } else {
        void runItemTurn(item.id, "Migrations applied. Re-running the tests.", {
          tool: {
            name: "Bash",
            input: { command: "go test ./middleware/..." },
            output: "ok  \tgithub.com/acme/api/middleware\t0.198s",
          },
        });
      }
    } else if (body.kind === "question") {
      void runItemTurn(item.id, "Thanks, that settles it. Drafting the plan now.");
    }
    return;
  }

  const pr = findReview(ownerId);
  if (body.kind === "review_post") {
    const req = interaction.request as ReviewPostRequest;
    const round = db.rounds[pr.id]?.find((r) => r.id === req.roundId);
    if (!round) return;
    if (body.decision === "cancel") {
      round.status = "chatting";
      syncReview(pr, { needsYou: 0 });
      push(pr.thread, null, "notice", {
        level: "info",
        text: "Posting cancelled. Tell the agent what to change.",
      });
      return;
    }
    round.status = "posting";
    syncReview(pr, { needsYou: 0 });
    void sleep(1200).then(() => {
      Object.assign(round, {
        status: "posted",
        postedVerdict: req.event,
        postedUrl: `${req.prUrl}#pullrequestreview-${Date.now()}`,
        postedAt: now(),
      });
      syncReview(pr);
      push(pr.thread, null, "notice", { level: "info", text: "Posted the review to GitHub." });
    });
  }
}

async function runReviewRound(
  pr: ReviewPr,
  kind: ReviewRound["kind"],
  superpowers = db.settings.superpowersReviews,
) {
  const list = db.rounds[pr.id] ?? [];
  db.rounds[pr.id] = list;
  const round: ReviewRound = {
    id: uid("rd"),
    prId: pr.id,
    roundNo: list.length + 1,
    kind,
    method: superpowers ? "superpowers" : "standard",
    status: "reviewing",
    sessionId: uid("rsess"),
    baseSha: pr.headSha,
    headSha: pr.headSha,
    summary: null,
    suggestedVerdict: null,
    draft: null,
    postedUrl: null,
    postedVerdict: null,
    postedAt: null,
    error: null,
    createdAt: now(),
  };
  list.push(round);
  syncReview(pr, { agentRunning: true });
  const t = pr.thread;
  push(t, round.sessionId, "session_start", {
    role: "review",
    model: "claude-opus-5-6",
    effort: "xhigh",
    resumed: false,
  });
  push(t, round.sessionId, "user_text", {
    text: `Review PR #${pr.number}${kind === "initial" ? "" : ` (round ${round.roundNo}, ${kind})`}.`,
    source: "factory",
  });
  await streamReply(t, "The diff is small. I am checking how the job behaves when the save rolls back.", {
    tool: {
      name: "Bash",
      input: { command: `gh pr diff ${pr.number}` },
      output: "diff --git a/app/jobs/webhook_job.rb ...",
    },
  });
  const fs: Finding[] = [
    {
      id: uid("f"),
      roundId: round.id,
      ordinal: 1,
      severity: "major",
      title: "Jobs are enqueued before the transaction commits",
      body: "If the transaction rolls back, the job still runs against a missing record. Use `after_commit`.",
      path: "app/models/webhook_event.rb",
      side: "RIGHT",
      startLine: null,
      line: 14,
      quotedCode: "after_save :enqueue_delivery",
      suggestion: "after_commit :enqueue_delivery, on: :create",
    },
    {
      id: uid("f"),
      roundId: round.id,
      ordinal: 2,
      severity: "praise",
      title: "Nice idempotency key on deliveries",
      body: "Using the event id as the key makes retries safe.",
      path: "app/jobs/webhook_job.rb",
      side: "RIGHT",
      startLine: null,
      line: 8,
      quotedCode: null,
      suggestion: null,
    },
  ];
  db.findings.push(...fs);
  const toolUseId = uid("tool");
  push(t, round.sessionId, "tool_call", {
    toolUseId,
    name: "mcp__factory__report_findings",
    input: {},
    parent: null,
  });
  push(t, round.sessionId, "tool_result", {
    toolUseId,
    content: `${findingsHeading(round.id)}\n`,
    isError: false,
    parent: null,
  });
  Object.assign(round, {
    status: "findings_ready",
    summary: "Solid move to the queue. One ordering bug around transactions.",
    suggestedVerdict: "REQUEST_CHANGES",
  });
  syncReview(pr, { agentRunning: false, needsYou: 1 });
}

async function reviewChat(pr: ReviewPr, text: string) {
  push(pr.thread, null, "user_text", { text, source: "user" });
  const round = db.rounds[pr.id]?.at(-1);
  syncReview(pr, { agentRunning: true, needsYou: 0 });
  if (!round) return;
  round.status = "chatting";
  await streamReply(pr.thread, "Drafted the review from your notes. Please confirm what gets posted:");
  const interaction: Interaction = {
    id: uid("in"),
    thread: pr.thread,
    kind: "review_post",
    status: "pending",
    request: {
      roundId: round.id,
      prUrl: pr.url,
      event: "REQUEST_CHANGES",
      body: "One ordering issue to fix before merging, details inline.",
      commitSha: pr.headSha ?? "0000000",
      warnings: [],
      comments: db.findings
        .filter((f) => f.roundId === round.id && f.path)
        .map((f) => ({
          path: f.path!,
          side: f.side ?? "RIGHT",
          line: f.line,
          startLine: f.startLine,
          body: f.body,
          findingOrdinal: f.ordinal,
          anchorStatus: "exact" as const,
          note: null,
        })),
    },
    response: null,
    createdAt: now(),
    answeredAt: null,
  };
  db.interactions.push(interaction);
  emit({ type: "interaction", interaction });
  push(pr.thread, null, "interaction", { interactionId: interaction.id, kind: "review_post" });
  round.status = "awaiting_confirm";
  syncReview(pr, { agentRunning: false, needsYou: 1 });
}

type Handler = (params: string[], body: any, query: URLSearchParams) => unknown;

const routes: [Method, RegExp, Handler][] = [
  [
    "GET",
    /^\/api\/bootstrap$/,
    (): Bootstrap => ({
      workspaces: db.workspaces,
      items: db.items,
      reviews: db.reviews,
      chats: db.chats,
      interactions: db.interactions,
      health: db.health,
      settings: db.settings,
      models: fx.models,
      installedPlugins: fx.installedPlugins,
      deviceUser: "dev",
      lastSeq: fx.nextSeq(),
    }),
  ],
  [
    "GET",
    /^\/api\/threads\/([^/]+)\/events$/,
    ([thread], _b, q) => {
      const all = db.events[thread!] ?? [];
      const before = q.get("before");
      const limit = Number(q.get("limit") ?? 150);
      const upto = before ? all.filter((e) => e.seq < Number(before)) : all;
      return { events: upto.slice(-limit), hasMore: upto.length > limit };
    },
  ],
  ["GET", /^\/api\/workspaces\/([^/]+)\/branches$/, ([id]) => fx.branches[id!] ?? ["main"]],
  [
    "POST",
    /^\/api\/workspaces$/,
    (_p, body: { repoPath: string; name?: string }) => {
      const folder = body.repoPath.replace(/\/+$/, "").split("/").pop() ?? "repo";
      const ws: Workspace = {
        id: uid("ws"),
        name: body.name || folder,
        repoPath: body.repoPath,
        ghOwner: "acme",
        ghRepo: folder,
        ownerIsOrg: true,
        defaultBase: "main",
        reviewTeamSlug: null,
        setupScript: null,
        copyGlobs: [],
        allowRules: [],
        linearStatusMap: { started: "In Progress", review: "In Review" },
        createdAt: now(),
      };
      db.workspaces.push(ws);
      emit({ type: "workspace", workspace: ws });
      return ws;
    },
  ],
  [
    "PATCH",
    /^\/api\/workspaces\/([^/]+)$/,
    ([id], body) => {
      const ws = db.workspaces.find((w) => w.id === id);
      if (!ws) throw new ApiError("Workspace not found", 404);
      Object.assign(ws, body);
      emit({ type: "workspace", workspace: ws });
      return ws;
    },
  ],
  [
    "DELETE",
    /^\/api\/workspaces\/([^/]+)$/,
    ([id]) => {
      if (db.items.some((i) => i.workspaceId === id && !i.archivedAt)) {
        throw new ApiError("Archive this workspace's items before deleting it", 409);
      }
      db.workspaces = db.workspaces.filter((w) => w.id !== id);
      emit({ type: "workspace_removed", id: id! });
      return { ok: true };
    },
  ],
  [
    "POST",
    /^\/api\/items$/,
    (_p, body: CreateItemBody) => {
      const key = body.linear?.match(/[A-Z]+-\d+/i)?.[0]?.toUpperCase() ?? null;
      if (body.linear && !key) throw new ApiError("That doesn't look like a Linear issue key or URL", 400);
      const mode = body.startIn ?? (key ? "planning" : "discuss");
      const slug = key?.toLowerCase() ?? "described-work-3f9a";
      const id = uid("it");
      const ws = db.workspaces.find((w) => w.id === body.workspaceId);
      const item: Item = {
        id,
        workspaceId: body.workspaceId,
        thread: `item:${id}`,
        linearKey: key,
        linearUrl: key && `https://linear.app/acme/issue/${key}`,
        title: key ? null : (body.description?.slice(0, 60) ?? null),
        description: body.description ?? null,
        mode,
        status: key ? "intake" : "provisioning",
        autoAdvance: body.autoAdvance ?? !!key,
        statusReason: null,
        queuedMode: null,
        baseBranch: body.baseBranch ?? ws?.defaultBase ?? "main",
        branch: null,
        worktreePath: null,
        model: null,
        effort: null,
        prep: null,
        planMd: null,
        planApprovedAt: null,
        pr: null,
        activity: key ? "Reading Linear issue" : "Creating worktree",
        needsYou: 0,
        costUsd: 0,
        createdAt: now(),
        updatedAt: now(),
        archivedAt: null,
      };
      db.items.push(item);
      db.events[item.thread] = [];
      emit({ type: "item", item });
      if (body.description) push(item.thread, null, "user_text", { text: body.description, source: "user" });
      void (async () => {
        await sleep(1500);
        patchItem(id, {
          status: "provisioning",
          title: key ? "Let admins export the member list" : "Described work",
          activity: "Creating worktree",
          branch: slug,
          worktreePath: `/Users/dev/.software-factory/worktrees/${ws?.name ?? "repo"}/${slug}`,
        });
        await sleep(1500);
        push(item.thread, "sess_new", "session_start", {
          role: "planning",
          model: "claude-opus-5-6",
          effort: "high",
          resumed: false,
        });
        push(item.thread, "sess_new", "user_text", {
          text: `${mode === "discuss" ? "Look into" : "Plan"} ${key ?? "this"}.`,
          source: "factory",
        });
        await runItemTurn(
          id,
          "I've read the issue. The member list lives in `routes/settings/members.tsx`; I'll look at how it's fetched next.",
          {
            tool: {
              name: "Grep",
              input: { pattern: "members", path: "apps/web/src/routes" },
              output: "apps/web/src/routes/settings/members.tsx",
            },
          },
        );
      })();
      return item;
    },
  ],
  ["PATCH", /^\/api\/items\/([^/]+)$/, ([id], body) => patchItem(id!, body)],
  [
    "POST",
    /^\/api\/items\/([^/]+)\/mode$/,
    ([id], body: { mode: Mode; when: "now" | "after_turn" }) => {
      const item = findItem(id!);
      if (body.when === "after_turn" && item.status === "running")
        return patchItem(item.id, { queuedMode: body.mode });
      push(item.thread, sessionOf(item.thread), "mode_change", {
        permissionMode: permissionFor(body.mode),
        mode: body.mode,
      });
      return patchItem(item.id, {
        mode: body.mode,
        queuedMode: null,
        status: item.status === "running" ? "idle" : item.status,
      });
    },
  ],
  [
    "POST",
    /^\/api\/items\/([^/]+)\/messages$/,
    ([id], body: { text: string }) => {
      const item = findItem(id!);
      push(item.thread, null, "user_text", { text: body.text, source: "user" });
      void runItemTurn(
        item.id,
        "Got it. Here's what I'll do next:\n\n1. Apply the change you described\n2. Re-run the affected tests\n3. Push and report back",
      );
      return { ok: true };
    },
  ],
  [
    "POST",
    /^\/api\/items\/([^/]+)\/stop$/,
    ([id]) => {
      const item = findItem(id!);
      push(item.thread, null, "notice", { level: "info", text: "Stopped by you." });
      emit({ type: "activity", thread: item.thread, text: null });
      return patchItem(item.id, { status: "idle", activity: null });
    },
  ],
  [
    "POST",
    /^\/api\/items\/([^/]+)\/retry$/,
    ([id]) => {
      const item = findItem(id!);
      void runItemTurn(item.id, "Picking up where I left off.", undefined, "idle");
      return patchItem(item.id, { statusReason: null });
    },
  ],
  [
    "POST",
    /^\/api\/items\/([^/]+)\/archive$/,
    ([id]) => patchItem(id!, { archivedAt: now(), status: "idle", activity: null, needsYou: 0 }),
  ],
  [
    "POST",
    /^\/api\/items\/([^/]+)\/request-review$/,
    ([id], body: { reviewers: string[] }) => {
      const item = findItem(id!);
      if (!item.pr) throw new ApiError("This item has no PR yet.", 400);
      const reviewers = item.pr.reviewers.map((r) =>
        body.reviewers.includes(r.login) ? { ...r, requested: true } : r,
      );
      patchItem(item.id, { pr: { ...item.pr, reviewers } });
      return { reviewers: body.reviewers };
    },
  ],
  ["POST", /^\/api\/interactions\/([^/]+)\/respond$/, ([id], body) => respond(id!, body)],
  [
    "POST",
    /^\/api\/chats$/,
    (_p, body: { workspaceId: string; text: string }) => {
      const id = uid("chat");
      const chat: Chat = {
        id,
        workspaceId: body.workspaceId,
        thread: `chat:${id}`,
        title: body.text.slice(0, 60),
        model: db.settings.defaults.chat.model,
        effort: db.settings.defaults.chat.effort,
        agentRunning: false,
        activity: null,
        needsYou: 0,
        createdAt: now(),
        updatedAt: now(),
        archivedAt: null,
      };
      db.chats.push(chat);
      emit({ type: "chat", chat });
      void chatTurn(chat, body.text);
      return chat;
    },
  ],
  [
    "POST",
    /^\/api\/chats\/([^/]+)\/messages$/,
    ([id], body: { text: string }) => {
      void chatTurn(findChat(id!), body.text);
      return { ok: true };
    },
  ],
  [
    "POST",
    /^\/api\/chats\/([^/]+)\/stop$/,
    ([id]) => patchChat(id!, { agentRunning: false, activity: null }),
  ],
  ["PATCH", /^\/api\/chats\/([^/]+)$/, ([id], body: Partial<Chat>) => patchChat(id!, body)],
  ["DELETE", /^\/api\/chats\/([^/]+)$/, ([id]) => patchChat(id!, { archivedAt: now() })],
  ["POST", /^\/api\/open$/, () => ({ ok: true })],
  ["POST", /^\/api\/open-url$/, () => ({ ok: true })],
  [
    "POST",
    /^\/api\/reviews$/,
    (_p, body: { workspaceId: string; pr: string }) => {
      const number = Number(body.pr.match(/(\d+)\/?$/)?.[1]);
      if (!number) throw new ApiError("Enter a PR number or a GitHub PR URL", 400);
      const ws = db.workspaces.find((w) => w.id === body.workspaceId);
      const existing = db.reviews.find((r) => r.number === number && r.workspaceId === body.workspaceId);
      if (existing) return existing;
      const id = uid("pr");
      const pr: ReviewPr = {
        id,
        workspaceId: body.workspaceId,
        thread: `review:${id}`,
        number,
        url: `https://github.com/${ws?.ghOwner}/${ws?.ghRepo}/pull/${number}`,
        title: "Handle expired invite links gracefully",
        author: "rchen",
        source: "manual",
        requestActive: false,
        isDraft: false,
        headSha: "c0ffee1234",
        headRef: "rchen/expired-invites",
        baseRef: ws?.defaultBase ?? "main",
        state: "OPEN",
        reviewDecision: "REVIEW_REQUIRED",
        worktreePath: null,
        updatedAtGh: now(),
        latestRound: null,
        agentRunning: false,
        needsYou: 0,
        createdAt: now(),
      };
      db.reviews.push(pr);
      db.events[pr.thread] = [];
      emit({ type: "review", review: pr });
      return pr;
    },
  ],
  [
    "GET",
    /^\/api\/reviews\/([^/]+)$/,
    ([id]) => {
      const pr = findReview(id!);
      const rounds = db.rounds[pr.id] ?? [];
      return { pr, rounds, findings: db.findings.filter((f) => rounds.some((r) => r.id === f.roundId)) };
    },
  ],
  [
    "POST",
    /^\/api\/reviews\/([^/]+)\/start$/,
    ([id], body: { superpowers?: boolean }) => {
      const pr = findReview(id!);
      if (pr.latestRound) throw new ApiError("A review round already exists", 409);
      void runReviewRound(pr, "initial", body.superpowers);
      return { ok: true };
    },
  ],
  [
    "POST",
    /^\/api\/reviews\/([^/]+)\/messages$/,
    ([id], body: { text: string }) => {
      void reviewChat(findReview(id!), body.text);
      return { ok: true };
    },
  ],
  [
    "POST",
    /^\/api\/reviews\/([^/]+)\/new-round$/,
    ([id], body: { fresh: boolean; superpowers?: boolean }) => {
      void runReviewRound(findReview(id!), body.fresh ? "fresh" : "incremental", body.superpowers);
      return { ok: true };
    },
  ],
  [
    "POST",
    /^\/api\/reviews\/([^/]+)\/stop$/,
    ([id]) => {
      const pr = findReview(id!);
      const round = db.rounds[pr.id]?.at(-1);
      if (round && (round.status === "reviewing" || round.status === "preparing"))
        round.status = "interrupted";
      push(pr.thread, null, "notice", { level: "info", text: "Stopped by you." });
      syncReview(pr, { agentRunning: false });
      return { ok: true };
    },
  ],
  [
    "DELETE",
    /^\/api\/reviews\/([^/]+)$/,
    ([id]) => {
      db.reviews = db.reviews.filter((r) => r.id !== id);
      emit({ type: "review_removed", id: id! });
      return { ok: true };
    },
  ],
  [
    "PATCH",
    /^\/api\/settings$/,
    (_p, body: Partial<Settings>) => {
      db.settings = { ...db.settings, ...body };
      db.health.agents.maxConcurrent = db.settings.maxConcurrentTurns;
      emit({ type: "settings", settings: db.settings });
      emit({ type: "health", health: db.health });
      return db.settings;
    },
  ],
  [
    "POST",
    /^\/api\/health\/refresh$/,
    () => {
      db.health.usage.fetchedAt = now();
      emit({ type: "health", health: db.health });
      return db.health;
    },
  ],
  ["POST", /^\/api\/poll$/, () => ({ ok: true })],
];

/** Keeps one item visibly busy so streaming and activity lines can be seen without clicking anything. */
function startBackgroundWork() {
  const steps = [
    {
      activity: "Bash: pnpm vitest run projects/search",
      text: "The failing test expects an empty query to clear results immediately. The debounce delays that too, so I'll short-circuit empty queries.",
    },
    {
      activity: "Edit: apps/web/src/routes/projects/search.tsx",
      text: "Cleared the timer on unmount and set the delay to 200ms.",
    },
    { activity: "Bash: pnpm vitest run projects", text: "All 48 project tests pass. Pushing the fix." },
  ];
  let i = 0;
  const tick = async () => {
    const item = db.items.find((x) => x.id === "it_405");
    if (item?.status !== "running") return;
    const step = steps[i++ % steps.length]!;
    patchItem(item.id, { activity: step.activity });
    emit({ type: "activity", thread: item.thread, text: step.activity });
    await sleep(2500);
    if (findItem(item.id).status !== "running") return;
    const sessionId = "sess_1";
    for (const w of step.text.split(/(?<= )/)) {
      emit({ type: "delta", thread: item.thread, sessionId, parent: null, text: w, kind: "text" });
      await sleep(70);
    }
    await sleep(1500);
    if (findItem(item.id).status !== "running") return;
    push(item.thread, sessionId, "assistant_text", { text: step.text, parent: null });
    setTimeout(tick, 6000);
  };
  setTimeout(tick, 3000);
}

let started = false;

export const mockTransport: Transport = {
  async request<T>(method: Method, path: string, body?: unknown): Promise<T> {
    await sleep(120);
    const url = new URL(path, "http://mock");
    for (const [m, re, handler] of routes) {
      if (m !== method) continue;
      const match = url.pathname.match(re);
      if (!match) continue;
      const params = match.slice(1).map((p) => decodeURIComponent(p));
      return structuredClone(handler(params, body, url.searchParams)) as T;
    }
    throw new ApiError(`Mock has no route for ${method} ${url.pathname}`, 404);
  },

  openStream(handlers) {
    listeners.add(handlers);
    setTimeout(() => handlers.onOpen({ reconnect: false, resumed: true }), 50);
    if (!started) {
      started = true;
      startBackgroundWork();
    }
    return () => listeners.delete(handlers);
  },
};
