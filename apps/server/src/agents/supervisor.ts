import { EventEmitter } from "node:events";
import {
  type Options,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  query,
  type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type { Effort, InteractionKind, ThreadId } from "@sf/shared";
import { config } from "../config";
import { db } from "../db";
import { childEnv } from "../exec";
import {
  appendEvent,
  createInteraction,
  getSettings,
  notice,
  pendingInteractions,
  publishThreadOwner,
  setActivity,
  setInteractionStatus,
  setThreadRunningProbe,
} from "../store";
import { errorMessage, log, now } from "../util";
import { InputQueue } from "./input-queue";
import { mapMessage, summarizeTool } from "./mapper";

export type Role = "build" | "refinement" | "review" | "prep" | "chat" | "linear_sync";
export type RunState =
  | "idle"
  | "running"
  | "requires_action"
  | "interrupted"
  | "error"
  | "rate_limited"
  | "ended";

export interface SessionRow {
  id: string;
  thread: ThreadId;
  role: Role;
  parent_id: string | null;
  cwd: string;
  model: string | null;
  effort: Effort | null;
  permission_mode: NonNullable<Options["permissionMode"]>;
  run_state: RunState;
  started: number;
  cost_usd: number;
  created_at: string;
  last_activity_at: string;
  ended_at: string | null;
}

export interface RoleDefinition {
  /** Role-specific SDK options; cwd, model, effort, mode, resume and canUseTool are set by the supervisor. */
  options(session: SessionRow): Partial<Options>;
  /** Decide a permission request without asking the user; return null to ask. */
  policy?(session: SessionRow, toolName: string, input: Record<string, unknown>): PermissionResult | null;
}

type Pending = {
  resolve: (r: PermissionResult) => void;
  toolName: string;
  input: Record<string, unknown>;
  suggestions: PermissionUpdate[];
};

export const agentEvents = new EventEmitter<{
  turn_end: [session: SessionRow, result: Extract<SDKMessage, { type: "result" }>];
  session_error: [session: SessionRow, error: string];
  rate_limit: [info: any];
  interaction: [thread: ThreadId, kind: InteractionKind, summary: string];
  tool_call: [session: SessionRow, name: string, input: any];
  run_state: [session: SessionRow, state: RunState];
}>();

const roles = new Map<Role, RoleDefinition>();
export function registerRole(role: Role, def: RoleDefinition) {
  roles.set(role, def);
}

// ---------- session rows ----------

export function getSessionRow(id: string): SessionRow {
  const row = db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | undefined;
  if (!row) throw new Error(`Session ${id} not found`);
  return row;
}

function updateSessionRow(id: string, patch: Partial<SessionRow>) {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  db.prepare(`UPDATE sessions SET ${keys.map((k) => `${k} = @${k}`).join(", ")} WHERE id = @id`).run({
    ...patch,
    id,
  });
}

export function createSession(spec: {
  id: string;
  thread: ThreadId;
  role: Role;
  cwd: string;
  model: string | null;
  effort: Effort | null;
  permissionMode: SessionRow["permission_mode"];
  parentId?: string | null;
}): SessionRow {
  const ts = now();
  db.prepare(
    `INSERT INTO sessions (id, thread, role, parent_id, cwd, model, effort, permission_mode, run_state, started, created_at, last_activity_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'idle', 0, ?, ?)`,
  ).run(
    spec.id,
    spec.thread,
    spec.role,
    spec.parentId ?? null,
    spec.cwd,
    spec.model,
    spec.effort,
    spec.permissionMode,
    ts,
    ts,
  );
  appendEvent(spec.thread, spec.id, "session_start", {
    role: spec.role,
    model: spec.model,
    effort: spec.effort,
    resumed: false,
  });
  return getSessionRow(spec.id);
}

// ---------- live sessions ----------

function pluginOverrides(): Record<string, boolean> {
  return Object.fromEntries(getSettings().pluginDenylist.map((p) => [p, false]));
}

class AgentSession {
  private q: Query | null = null;
  private input: InputQueue | null = null;
  private pending = new Map<string, Pending>();
  running = false;
  lastActivity = Date.now();

  constructor(readonly id: string) {}

  get row() {
    return getSessionRow(this.id);
  }
  get live() {
    return this.q !== null;
  }
  get pendingCount() {
    return this.pending.size;
  }
  hasPending(interactionId: string) {
    return this.pending.has(interactionId);
  }

  private spawn() {
    const row = this.row;
    const role = roles.get(row.role);
    if (!role) throw new Error(`No role definition for ${row.role}`);
    const roleOptions = role.options(row);
    const input = new InputQueue();
    const options: Options = {
      ...roleOptions,
      cwd: row.cwd,
      env: { ...childEnv, ...(roleOptions.env ?? {}), SF_OWNER: config.home },
      permissionMode: row.permission_mode,
      includePartialMessages: true,
      settings: {
        ...(typeof roleOptions.settings === "object" ? roleOptions.settings : {}),
        enabledPlugins: pluginOverrides(),
      },
      canUseTool: (toolName, toolInput, opts) => this.canUseTool(toolName, toolInput, opts),
      stderr: (data) => {
        if (/error/i.test(data)) log.warn(`[${row.role} ${row.id.slice(0, 8)}]`, data.trim().slice(0, 500));
      },
    };
    if (row.model && row.model !== "default") options.model = row.model;
    if (row.effort) options.effort = row.effort;
    if (row.started) options.resume = row.id;
    else options.sessionId = row.id;

    this.input = input;
    this.q = query({ prompt: input.generator(), options });
    updateSessionRow(this.id, { started: 1 });
    if (row.started) {
      appendEvent(row.thread, row.id, "session_start", {
        role: row.role,
        model: row.model,
        effort: row.effort,
        resumed: true,
      });
    }
    void this.consume(this.q, row);
  }

  private async consume(q: Query, startRow: SessionRow) {
    const thread = startRow.thread;
    try {
      for await (const m of q) {
        this.lastActivity = Date.now();
        mapMessage(thread, this.id, m, {
          onInit: () => {},
          onPermissionMode: (mode) => {
            const prev = this.row.permission_mode;
            updateSessionRow(this.id, { permission_mode: mode as SessionRow["permission_mode"] });
            if (prev !== mode)
              appendEvent(thread, this.id, "mode_change", { permissionMode: mode, mode: null });
          },
          onRunState: (state) => {
            this.running = state !== "idle";
            this.setRunState(state);
          },
          onResult: (result) => {
            this.running = false;
            const cost = Math.max(this.row.cost_usd, result.total_cost_usd ?? 0);
            updateSessionRow(this.id, { cost_usd: cost, last_activity_at: now() });
            this.setRunState(result.is_error ? "error" : "idle");
            agentEvents.emit("turn_end", this.row, result);
            scheduler.pump();
          },
          onRateLimit: (info) => agentEvents.emit("rate_limit", info),
          onToolCall: (name, toolInput) => agentEvents.emit("tool_call", this.row, name, toolInput),
        });
      }
    } catch (err) {
      if (this.q === q) {
        const msg = errorMessage(err);
        log.warn(`Session ${this.id} stream ended with error`, msg);
        notice(thread, "error", "Agent process ended unexpectedly", msg);
        this.setRunState("interrupted");
        agentEvents.emit("session_error", this.row, msg);
      }
    } finally {
      if (this.q === q) {
        this.q = null;
        this.input = null;
        this.running = false;
        this.pending.clear();
        if (this.row.run_state === "running" || this.row.run_state === "requires_action")
          this.setRunState("interrupted");
        setActivity(thread, null);
        scheduler.pump();
      }
    }
  }

  private setRunState(state: RunState) {
    updateSessionRow(this.id, { run_state: state, last_activity_at: now() });
    agentEvents.emit("run_state", this.row, state);
    publishThreadOwner(this.row.thread);
  }

  private async canUseTool(
    toolName: string,
    input: Record<string, unknown>,
    opts: {
      signal: AbortSignal;
      suggestions?: PermissionUpdate[];
      toolUseID: string;
      decisionReason?: string;
      blockedPath?: string;
    },
  ): Promise<PermissionResult> {
    const row = this.row;
    const decided = roles.get(row.role)?.policy?.(row, toolName, input);
    if (decided) return decided;

    let kind: InteractionKind;
    let request: any;
    let summary: string;
    if (toolName === "AskUserQuestion") {
      kind = "question";
      request = { questions: input.questions ?? [] };
      summary = String((input.questions as any[])?.[0]?.question ?? "The agent has a question");
    } else if (toolName === "ExitPlanMode") {
      kind = "plan_approval";
      request = { plan: String(input.plan ?? ""), planFilePath: (input.planFilePath as string) ?? null };
      summary = "Plan ready for review";
    } else {
      kind = "tool_approval";
      summary = summarizeTool(toolName, input);
      const reason = [opts.decisionReason, opts.blockedPath ? `Path: ${opts.blockedPath}` : null]
        .filter(Boolean)
        .join(" - ");
      request = {
        toolName,
        input,
        summary,
        reason: reason || null,
        canAlwaysAllow: (opts.suggestions?.length ?? 0) > 0,
      };
    }
    const rec = createInteraction({
      thread: row.thread,
      sessionId: row.id,
      kind,
      toolUseId: opts.toolUseID,
      request,
    });
    agentEvents.emit("interaction", row.thread, kind, summary);
    return new Promise<PermissionResult>((resolve) => {
      this.pending.set(rec.id, { resolve, toolName, input, suggestions: opts.suggestions ?? [] });
      opts.signal.addEventListener("abort", () => {
        if (!this.pending.delete(rec.id)) return;
        if (kind === "tool_approval") setInteractionStatus(rec.id, "expired");
      });
    });
  }

  /** Resolves a pending permission callback. Returns false if this process no longer holds it. */
  resolvePending(interactionId: string, build: (p: Pending) => PermissionResult): boolean {
    const p = this.pending.get(interactionId);
    if (!p) return false;
    this.pending.delete(interactionId);
    p.resolve(build(p));
    return true;
  }

  send(text: string, opts: { shouldQuery?: boolean } = {}) {
    if (!this.live) this.spawn();
    this.lastActivity = Date.now();
    if (opts.shouldQuery !== false) this.running = true;
    this.input!.push(text, opts);
  }

  async setPermissionMode(mode: SessionRow["permission_mode"]): Promise<string> {
    updateSessionRow(this.id, { permission_mode: mode });
    if (!this.q) return mode;
    const r = await this.q.setPermissionMode(mode);
    const effective = (r as { mode?: string } | undefined)?.mode ?? mode;
    updateSessionRow(this.id, { permission_mode: effective as SessionRow["permission_mode"] });
    return effective;
  }

  async setModel(model: string) {
    updateSessionRow(this.id, { model });
    if (this.q) await this.q.setModel(model === "default" ? undefined : model);
  }

  async setEffort(effort: Effort) {
    updateSessionRow(this.id, { effort });
    if (this.q) await this.q.applyFlagSettings({ effortLevel: effort } as any);
  }

  async interrupt() {
    if (!this.q) return;
    try {
      await this.q.interrupt();
    } catch (err) {
      log.warn("interrupt failed", errorMessage(err));
    }
  }

  close() {
    const q = this.q;
    if (!q) return;
    this.q = null;
    this.input?.close();
    this.input = null;
    this.running = false;
    for (const [id] of this.pending) {
      const rec = pendingInteractions().find((r) => r.id === id);
      if (rec?.kind === "tool_approval") setInteractionStatus(id, "expired");
    }
    this.pending.clear();
    try {
      q.close();
    } catch {}
    const row = this.row;
    if (row.run_state === "running" || row.run_state === "requires_action") this.setRunState("interrupted");
    setActivity(row.thread, null);
    scheduler.pump();
  }
}

const sessions = new Map<string, AgentSession>();

function handle(id: string): AgentSession {
  let s = sessions.get(id);
  if (!s) {
    s = new AgentSession(id);
    sessions.set(id, s);
  }
  return s;
}

// ---------- scheduler ----------

type QueuedSend = { sessionId: string; text: string };

let gate: () => string | null = () => null;

const scheduler = {
  queue: [] as QueuedSend[],
  runningCount() {
    let n = 0;
    for (const s of sessions.values()) if (s.live && s.running) n++;
    return n;
  },
  backgroundBlocked(): string | null {
    const blocked = gate();
    if (blocked) return blocked;
    if (this.runningCount() >= getSettings().maxConcurrentTurns) return "concurrency";
    return null;
  },
  pump() {
    while (this.queue.length && !this.backgroundBlocked()) {
      const next = this.queue.shift()!;
      handle(next.sessionId).send(next.text);
    }
  },
};

/** Blocks background turns while it returns a reason (e.g. usage limits). */
export function setBackgroundGate(fn: () => string | null) {
  gate = fn;
}

// ---------- public API ----------

export const supervisor = {
  /** Sends a message. Background sends wait for a free slot; the user's own messages never wait. */
  send(
    sessionId: string,
    text: string,
    opts: { source?: "user" | "factory"; background?: boolean; record?: boolean } = {},
  ) {
    const row = getSessionRow(sessionId);
    if (opts.record !== false) {
      appendEvent(row.thread, sessionId, "user_text", { text, source: opts.source ?? "user" });
    }
    if (opts.background && scheduler.backgroundBlocked()) {
      scheduler.queue.push({ sessionId, text });
      setActivity(row.thread, "Queued");
      return;
    }
    handle(sessionId).send(text);
  },
  /** Appends context to the transcript without starting a turn (only if the process is live). */
  note(sessionId: string, text: string) {
    const s = sessions.get(sessionId);
    if (s?.live) s.send(text, { shouldQuery: false });
  },
  resolvePending(sessionId: string, interactionId: string, build: (p: Pending) => PermissionResult): boolean {
    return sessions.get(sessionId)?.resolvePending(interactionId, build) ?? false;
  },
  holdsPending(sessionId: string, interactionId: string) {
    return sessions.get(sessionId)?.hasPending(interactionId) ?? false;
  },
  setPermissionMode(sessionId: string, mode: SessionRow["permission_mode"]) {
    return handle(sessionId).setPermissionMode(mode);
  },
  setModel(sessionId: string, model: string) {
    return handle(sessionId).setModel(model);
  },
  setEffort(sessionId: string, effort: Effort) {
    return handle(sessionId).setEffort(effort);
  },
  async stop(sessionId: string) {
    scheduler.queue = scheduler.queue.filter((q) => q.sessionId !== sessionId);
    const s = sessions.get(sessionId);
    if (!s?.live) return;
    await s.interrupt();
    setTimeout(() => {
      if (s.running) s.close();
    }, 10_000);
  },
  close(sessionId: string) {
    scheduler.queue = scheduler.queue.filter((q) => q.sessionId !== sessionId);
    sessions.get(sessionId)?.close();
  },
  isRunning(sessionId: string) {
    const s = sessions.get(sessionId);
    return !!(s?.live && s.running) || scheduler.queue.some((q) => q.sessionId === sessionId);
  },
  isLive(sessionId: string) {
    return sessions.get(sessionId)?.live ?? false;
  },
  threadRunning(thread: ThreadId) {
    for (const s of sessions.values()) if (s.live && s.running && s.row.thread === thread) return true;
    return scheduler.queue.some((q) => getSessionRow(q.sessionId).thread === thread);
  },
  stats() {
    let live = 0;
    for (const s of sessions.values()) if (s.live) live++;
    return {
      live,
      running: scheduler.runningCount(),
      maxConcurrent: getSettings().maxConcurrentTurns,
      queued: scheduler.queue.length,
    };
  },
  pump() {
    scheduler.pump();
  },
  shutdown() {
    for (const s of sessions.values()) s.close();
  },
};

setThreadRunningProbe((thread) => supervisor.threadRunning(thread));

// ---------- reaper ----------

const IDLE_CLOSE_MS = 10 * 60_000;
const PENDING_CLOSE_MS = 30 * 60_000;
const MAX_LIVE = 6;

export function startReaper() {
  setInterval(() => {
    const t = Date.now();
    const liveIdle: AgentSession[] = [];
    for (const s of sessions.values()) {
      if (!s.live || s.running) continue;
      const idleFor = t - s.lastActivity;
      // Never reap a session waiting on a tool approval; those are short-lived and cannot be replayed.
      const hasToolApproval = pendingInteractions(s.row.thread).some(
        (p) => p.kind === "tool_approval" && s.hasPending(p.id),
      );
      if (hasToolApproval) continue;
      if (s.pendingCount === 0 && idleFor > IDLE_CLOSE_MS) s.close();
      else if (s.pendingCount > 0 && idleFor > PENDING_CLOSE_MS) s.close();
      else liveIdle.push(s);
    }
    let live = [...sessions.values()].filter((s) => s.live).length;
    liveIdle.sort((a, b) => a.lastActivity - b.lastActivity);
    for (const s of liveIdle) {
      if (live <= MAX_LIVE) break;
      s.close();
      live--;
    }
  }, 60_000).unref();
}

/** Boot recovery: sessions that were mid-turn when the daemon died are marked interrupted. */
export function recoverSessions(): SessionRow[] {
  const rows = db
    .prepare("SELECT * FROM sessions WHERE run_state IN ('running', 'requires_action')")
    .all() as SessionRow[];
  for (const r of rows) {
    updateSessionRow(r.id, { run_state: "interrupted" });
    notice(r.thread, "warn", "The factory restarted while this agent was working.");
  }
  // Tool approvals cannot be replayed into a new process.
  db.prepare(
    "UPDATE interactions SET status = 'expired' WHERE status = 'pending' AND kind = 'tool_approval'",
  ).run();
  return rows;
}
