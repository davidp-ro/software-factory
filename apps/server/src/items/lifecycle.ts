import { createSdkMcpServer, type SDKResultMessage, tool } from "@anthropic-ai/claude-agent-sdk";
import type { CreateItemBody, Effort, InteractionResponse, Mode, PrepContext, Workspace } from "@sf/shared";
import { z } from "zod";
import { registerInteractionHandler, resolvePlan } from "../agents/interactions";
import { isRateLimited, onLimitCleared } from "../agents/limits";
import {
  deniedLinearTools,
  LINEAR_READ_TOOLS,
  LINEAR_RETRIEVE_TOOL,
  retrievedIssue,
} from "../agents/linear-tools";
import {
  buildContract,
  IMPLEMENT_SWITCH,
  NO_PR_NUDGE,
  PLAN_APPROVED_BY_RESUME,
  PLANNING_SWITCH,
  PREP_SCHEMA,
  planningKickoff,
  prepPrompt,
  RESUME_AFTER_LIMIT,
  RESUME_AFTER_RESTART,
} from "../agents/prompts";
import {
  agentEvents,
  createSession,
  getSessionRow,
  registerRole,
  type SessionRow,
  supervisor,
} from "../agents/supervisor";
import { voiceError } from "../agents/voice";
import { db } from "../db";
import { git, runScript } from "../exec";
import { createPr, findPrForBranch, getPr, markReady } from "../github/api";
import { pollItemPrSoon } from "../github/poller";
import { enqueueJob, registerJob } from "../jobs";
import { parseLinearKey } from "../linear-key";
import { notify, threadPath } from "../notify";
import { ensureRefinementSession } from "../refinement/watcher";
import {
  BadRequest,
  cancelPendingInteractions,
  getItemRow,
  getSettings,
  getWorkspace,
  type InteractionRecord,
  type ItemRow,
  itemThread,
  notice,
  pendingInteractions,
  publishItem,
  setInteractionStatus,
  updateItem,
  updatePr,
  userName,
} from "../store";
import { errorMessage, log, newId, now, truncate } from "../util";
import { prDescriptionTool, withLinearFooter } from "./pr-description";
import { REQUEST_REVIEW_TOOL, requestReviewPolicy, requestReviewTool } from "./reviewers";
import {
  copyGlobs,
  createWorktree,
  isSafeBranchName,
  removeWorktree,
  sanitizeBranch,
  slugify,
  worktreeState,
} from "./worktrees";

const itemIdFromThread = (thread: string) => (thread.startsWith("item:") ? thread.slice(5) : null);

function sessionItem(session: SessionRow): ItemRow | null {
  const id = itemIdFromThread(session.thread);
  if (!id) return null;
  try {
    return getItemRow(id);
  } catch {
    return null;
  }
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

// ---------- roles ----------

registerRole("prep", {
  options: () => ({
    outputFormat: { type: "json_schema", schema: PREP_SCHEMA as unknown as Record<string, unknown> },
    allowedTools: LINEAR_READ_TOOLS,
    disallowedTools: [
      "Bash",
      "Edit",
      "Write",
      "NotebookEdit",
      "Agent",
      "Task",
      "WebFetch",
      "WebSearch",
      "AskUserQuestion",
    ],
    maxTurns: 30,
  }),
});

registerRole("build", {
  options: (session) => {
    const item = sessionItem(session);
    const ws = item ? getWorkspace(item.workspace_id) : null;
    return {
      systemPrompt: { type: "preset", preset: "claude_code", append: buildContract(userName()) },
      allowedTools: [
        "mcp__factory__open_pr",
        "mcp__factory__update_pr_description",
        ...(ws?.allowRules ?? []),
      ],
      mcpServers: { factory: buildTools(session) },
    };
  },
  policy: (session, toolName, input) =>
    toolName === REQUEST_REVIEW_TOOL ? requestReviewPolicy(sessionItem(session), input) : null,
});

function buildTools(session: SessionRow) {
  return createSdkMcpServer({
    name: "factory",
    tools: [
      tool(
        "open_pr",
        "Open the ready-for-review pull request for this ticket once the implementation is complete, verified, committed and pushed. Pushes the branch if needed.",
        {
          title: z
            .string()
            .min(5)
            .describe("PR title, conventional for this repository; include the Linear key"),
          body: z
            .string()
            .min(20)
            .describe("PR description in markdown: summary, notable decisions, testing, Linear key"),
        },
        async ({ title, body }) => {
          const item = sessionItem(session);
          if (!item?.worktree_path || !item.branch) return text("Error: this session has no item worktree.");
          const voice = voiceError(title, body);
          if (voice) return { ...text(voice), isError: true };
          try {
            const pr = await openPr(item, title, body);
            return text(
              `Opened ${pr.url}. The factory now watches it for review feedback. Your work on this turn is done.`,
            );
          } catch (err) {
            return { ...text(`Error: ${errorMessage(err)}`), isError: true };
          }
        },
      ),
      prDescriptionTool(() => sessionItem(session)),
      requestReviewTool(() => sessionItem(session)),
    ],
  });
}

async function openPr(item: ItemRow, title: string, body: string) {
  const ws = getWorkspace(item.workspace_id);
  const path = item.worktree_path!;
  const branch = item.branch!;
  const state = await worktreeState(path);
  if (state.dirty) throw new Error("The worktree has uncommitted changes. Commit (or discard) them first.");
  if (state.branch !== branch) throw new Error(`The worktree is on ${state.branch}, expected ${branch}.`);
  if (!state.pushed)
    await git(path, ["push", "-u", "origin", `HEAD:refs/heads/${branch}`], { timeoutMs: 300_000 });
  const repo = { owner: ws.ghOwner, name: ws.ghRepo };
  const existing = await findPrForBranch(repo, branch);
  let number: number;
  if (existing && existing.state === "OPEN") {
    number = existing.number;
    if (existing.isDraft) await markReady(repo, number);
  } else {
    number = (
      await createPr({
        cwd: path,
        repo,
        base: item.base_branch,
        head: branch,
        title,
        body: withLinearFooter(item, body),
      })
    ).number;
  }
  return onPrOpened(item.id, number);
}

// ---------- create / intake ----------

export function createItem(body: CreateItemBody) {
  const ws = getWorkspace(body.workspaceId);
  const key = parseLinearKey(body.linear);
  if (!key) throw new BadRequest("That does not look like a Linear issue ID or URL.");
  const dup = db
    .prepare("SELECT id FROM items WHERE workspace_id = ? AND linear_key = ? AND archived_at IS NULL")
    .get(ws.id, key) as { id: string } | undefined;
  if (dup) throw new BadRequest(`${key} already has an active item.`);
  const base = body.baseBranch?.trim() || ws.defaultBase;
  if (!isSafeBranchName(base)) throw new BadRequest(`Not a valid branch name: ${base}`);
  const id = newId();
  const d = getSettings().defaults.planning;
  const ts = now();
  db.prepare(
    `INSERT INTO items (id, workspace_id, linear_key, linear_url, mode, status, base_branch, model, effort, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'planning', 'intake', ?, ?, ?, ?, ?)`,
  ).run(id, ws.id, key, body.linear.startsWith("http") ? body.linear : null, base, d.model, d.effort, ts, ts);
  publishItem(id);
  startPrep(id);
  return id;
}

function startPrep(itemId: string) {
  const item = getItemRow(itemId);
  const ws = getWorkspace(item.workspace_id);
  const d = getSettings().defaults.prep;
  updateItem(itemId, { status: "intake", status_reason: null });
  const session = createSession({
    id: newId(),
    thread: itemThread(itemId),
    role: "prep",
    cwd: ws.repoPath,
    model: d.model,
    effort: d.effort,
    permissionMode: "dontAsk",
  });
  supervisor.send(session.id, prepPrompt(item.linear_url ?? item.linear_key), { source: "factory" });
}

function linearWasRead(sessionId: string): boolean {
  const rows = db
    .prepare(
      `SELECT c.payload AS call, r.payload AS res FROM events c
       JOIN events r ON r.session_id = c.session_id AND r.kind = 'tool_result'
         AND json_extract(r.payload, '$.toolUseId') = json_extract(c.payload, '$.toolUseId')
       WHERE c.session_id = ? AND c.kind = 'tool_call' AND json_extract(c.payload, '$.name') = ?`,
    )
    .all(sessionId, LINEAR_RETRIEVE_TOOL) as { call: string; res: string }[];
  return rows.some((r) => retrievedIssue(JSON.parse(r.call).input, JSON.parse(r.res)));
}

async function onPrepDone(session: SessionRow, result: SDKResultMessage) {
  const item = sessionItem(session);
  if (item?.status !== "intake") return;
  const structured =
    result.subtype === "success" ? (result.structured_output as PrepContext | undefined) : undefined;
  const read = linearWasRead(session.id);
  if (!structured || !read) {
    const denied = deniedLinearTools(result.permission_denials);
    const reason = read
      ? `The intake agent did not return structured context (${result.subtype}).`
      : denied.length
        ? `Intake was refused Linear tools the factory does not allow (${denied.join(", ")}). The Linear MCP server has probably changed its tools; update agents/linear-tools.ts.`
        : "The Linear MCP server did not return the issue. Check that the issue exists and the Linear plugin is connected, then retry.";
    updateItem(item.id, { status: "intake_failed", status_reason: reason });
    notice(itemThread(item.id), "error", reason);
    notify(`${item.linear_key}: intake failed`, reason, threadPath(itemThread(item.id)));
    return;
  }
  updateItem(item.id, {
    title: structured.title,
    linear_url: structured.url || item.linear_url,
    prep_json: JSON.stringify(structured),
  });
  await provision(item.id);
}

// ---------- provisioning ----------

async function provision(itemId: string) {
  const item = getItemRow(itemId);
  const ws = getWorkspace(item.workspace_id);
  const thread = itemThread(itemId);
  const prep = item.prep_json ? (JSON.parse(item.prep_json) as PrepContext) : null;
  const branch =
    item.branch ??
    sanitizeBranch(
      prep?.branchName || `${item.linear_key.toLowerCase()}-${slugify(prep?.title ?? item.title ?? "work")}`,
    );
  updateItem(itemId, { status: "provisioning", status_reason: null, branch });
  try {
    const { path, adopted } = await createWorktree(ws, branch, item.base_branch);
    updateItem(itemId, { worktree_path: path });
    notice(thread, "info", `${adopted ? "Adopted existing" : "Created"} worktree on \`${branch}\``, path);
    const copied = await copyGlobs(ws, path);
    if (copied.length)
      notice(thread, "info", `Copied ${copied.length} local file(s) into the worktree`, copied.join("\n"));
    if (ws.setupScript?.trim()) {
      notice(thread, "info", "Running setup script");
      const res = await runScript(ws.setupScript, path);
      if (!res.ok) throw new Error(`Setup script failed:\n${truncate(res.output.slice(-8000), 8000)}`);
      notice(thread, "info", "Setup script finished", truncate(res.output.slice(-4000), 4000));
    }
  } catch (err) {
    const msg = errorMessage(err);
    updateItem(itemId, { status: "setup_failed", status_reason: msg.split("\n")[0] ?? msg });
    notice(thread, "error", "Worktree setup failed", msg);
    notify(`${item.linear_key}: setup failed`, msg.slice(0, 200), threadPath(thread));
    return;
  }
  enqueueJob("linear_status", { itemId, target: "started" });
  startPlanning(itemId);
}

function startPlanning(itemId: string) {
  const item = getItemRow(itemId);
  const ws = getWorkspace(item.workspace_id);
  const session = createSession({
    id: newId(),
    thread: itemThread(itemId),
    role: "build",
    cwd: item.worktree_path!,
    model: item.model,
    effort: item.effort,
    permissionMode: "plan",
  });
  updateItem(itemId, { session_id: session.id, mode: "planning", status: "running", status_reason: null });
  const prep = item.prep_json ? (JSON.parse(item.prep_json) as PrepContext) : null;
  supervisor.send(
    session.id,
    planningKickoff({ prep, linearKey: item.linear_key, branch: item.branch!, base: item.base_branch, ws }),
    { source: "factory" },
  );
}

// ---------- plan approval ----------

registerInteractionHandler("plan_approval", async (rec: InteractionRecord, response: InteractionResponse) => {
  if (response.kind !== "plan_approval") return;
  const itemId = itemIdFromThread(rec.thread);
  if (!itemId || !rec.sessionId) throw new BadRequest("Plan approval is not attached to an item.");
  const plan = (rec.request as { plan: string }).plan;
  if (response.decision === "approve") {
    updateItem(itemId, {
      plan_md: plan,
      plan_approved_at: now(),
      mode: "implement",
      status: "running",
      status_reason: null,
      nudged: 0,
    });
    // Switch to auto before allowing, so the rest of this turn already runs in Implement.
    await supervisor.setPermissionMode(rec.sessionId, "auto");
    if (resolvePlan(rec, true, undefined)) {
      setInteractionStatus(rec.id, "delivered", response);
    } else {
      setInteractionStatus(rec.id, "answered", response);
      supervisor.send(rec.sessionId, PLAN_APPROVED_BY_RESUME, { source: "factory" });
      setInteractionStatus(rec.id, "delivered");
    }
    return;
  }
  const feedback = response.feedback?.trim() || "Please revise the plan.";
  if (resolvePlan(rec, false, feedback)) {
    setInteractionStatus(rec.id, "delivered", response);
  } else {
    setInteractionStatus(rec.id, "answered", response);
    supervisor.send(rec.sessionId, `The user wants changes to the plan before approving it:\n\n${feedback}`, {
      source: "factory",
    });
    setInteractionStatus(rec.id, "delivered");
  }
});

// ---------- PR detection ----------

export async function onPrOpened(itemId: string, number: number) {
  const item = getItemRow(itemId);
  const ws = getWorkspace(item.workspace_id);
  const repo = { owner: ws.ghOwner, name: ws.ghRepo };
  const pr = await getPr(repo, number);
  if (pr.isDraft) await markReady(repo, number);
  const existing = db
    .prepare("SELECT id FROM prs WHERE workspace_id = ? AND number = ? AND role = 'item'")
    .get(ws.id, number) as { id: string } | undefined;
  const prId = existing?.id ?? newId();
  const ts = now();
  if (!existing) {
    db.prepare(
      `INSERT INTO prs (id, workspace_id, role, node_id, number, url, title, author, source, head_ref, head_sha, base_ref, state, is_draft, last_activity_at, next_poll_at, created_at, updated_at)
       VALUES (?, ?, 'item', ?, ?, ?, ?, ?, 'item', ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    ).run(
      prId,
      ws.id,
      pr.id,
      number,
      pr.url,
      pr.title,
      pr.author?.login ?? null,
      pr.headRefName,
      pr.headRefOid,
      pr.baseRefName,
      pr.state,
      ts,
      ts,
      ts,
      ts,
    );
  } else {
    updatePr(prId, {
      state: pr.state,
      head_sha: pr.headRefOid,
      is_draft: 0,
      title: pr.title,
      next_poll_at: ts,
    });
  }
  const wasRefining = item.mode === "refinement";
  updateItem(itemId, {
    pr_id: prId,
    mode: "refinement",
    status: "watching",
    status_reason: null,
    queued_mode: null,
  });
  if (!wasRefining) {
    notice(itemThread(itemId), "info", `PR opened: ${pr.url}. Now watching it for feedback.`);
    notify(`${item.linear_key}: PR opened`, pr.title, threadPath(itemThread(itemId)));
    enqueueJob("linear_status", { itemId, target: "review" });
  }
  return { url: pr.url, number };
}

async function checkForPr(item: ItemRow): Promise<boolean> {
  if (!item.branch) return false;
  const ws = getWorkspace(item.workspace_id);
  const pr = await findPrForBranch({ owner: ws.ghOwner, name: ws.ghRepo }, item.branch);
  if (pr && pr.state === "OPEN") {
    await onPrOpened(item.id, pr.number);
    return true;
  }
  return false;
}

// ---------- turn handling ----------

function statusAfterTurn(
  item: ItemRow,
  result: SDKResultMessage,
): { status: ItemRow["status"]; reason: string | null } {
  const thread = itemThread(item.id);
  if (pendingInteractions(thread).some((p) => p.status === "pending"))
    return { status: "waiting_user", reason: null };
  if (result.is_error) {
    if (isRateLimited()) return { status: "rate_limited", reason: "Paused until the usage limit resets" };
    if (
      result.subtype === "error_during_execution" &&
      ["aborted_streaming", "aborted_tools"].includes((result as any).terminal_reason)
    ) {
      return { status: "interrupted", reason: "Stopped" };
    }
    const errs = "errors" in result ? result.errors : [];
    return { status: "error", reason: errs[0] ?? result.subtype };
  }
  return { status: "idle", reason: null };
}

async function onBuildTurnEnd(session: SessionRow, result: SDKResultMessage) {
  const item = sessionItem(session);
  if (!item || item.session_id !== session.id || item.archived_at) return;
  if (item.mode === "refinement") return;

  if (item.queued_mode && item.queued_mode !== item.mode) {
    const target = item.queued_mode;
    updateItem(item.id, { queued_mode: null });
    await switchMode(item.id, target, "now");
    return;
  }

  let { status, reason } = statusAfterTurn(item, result);
  if (item.mode === "implement" && status === "idle") {
    const found = await checkForPr(item).catch((e) => {
      log.warn("PR check failed", errorMessage(e));
      return false;
    });
    if (found) return;
    if (!item.nudged) {
      updateItem(item.id, { nudged: 1 });
      supervisor.send(session.id, NO_PR_NUDGE, { source: "factory", background: true });
      return;
    }
    status = "waiting_user";
    reason = "The implementation turn ended without a PR";
  }
  updateItem(item.id, { status, status_reason: reason });
  const thread = itemThread(item.id);
  if (status === "error") notify(`${item.linear_key}: agent error`, reason ?? "", threadPath(thread));
  if (status === "waiting_user" && reason) notify(`${item.linear_key} needs you`, reason, threadPath(thread));
  if (status === "idle" && item.mode === "planning")
    notify(`${item.linear_key}: planning turn finished`, item.title ?? "", threadPath(thread));
}

agentEvents.on("turn_end", (session, result) => {
  const run = async () => {
    if (session.role === "prep") await onPrepDone(session, result);
    else if (session.role === "build") await onBuildTurnEnd(session, result);
  };
  run().catch((err) => log.error("turn_end handler failed", err));
});

agentEvents.on("run_state", (session, state) => {
  if (session.role !== "build") return;
  const item = sessionItem(session);
  if (!item || item.session_id !== session.id || item.mode === "refinement") return;
  if (state === "running" && item.status !== "running")
    updateItem(item.id, { status: "running", status_reason: null });
  if (state === "requires_action") updateItem(item.id, { status: "waiting_user", status_reason: null });
  if (state === "interrupted")
    updateItem(item.id, { status: "interrupted", status_reason: "The agent process stopped" });
});

agentEvents.on("interaction", (thread, kind, summary) => {
  const itemId = itemIdFromThread(thread);
  if (!itemId) return;
  const item = getItemRow(itemId);
  const title =
    kind === "plan_approval"
      ? `${item.linear_key}: plan ready`
      : kind === "question"
        ? `${item.linear_key} has a question`
        : `${item.linear_key} needs approval`;
  notify(title, summary, threadPath(thread));
});

onLimitCleared(() => {
  const rows = db
    .prepare("SELECT * FROM items WHERE status = 'rate_limited' AND archived_at IS NULL")
    .all() as ItemRow[];
  for (const item of rows) {
    const sid = item.mode === "refinement" ? item.refinement_session_id : item.session_id;
    if (!sid) continue;
    updateItem(item.id, { status: "running", status_reason: null });
    supervisor.send(sid, RESUME_AFTER_LIMIT, { source: "factory", background: true });
  }
});

// ---------- user actions ----------

function currentSessionId(item: ItemRow): string | null {
  return item.mode === "refinement" ? item.refinement_session_id : item.session_id;
}

export async function sendItemMessage(itemId: string, textBody: string) {
  const item = getItemRow(itemId);
  if (item.mode === "refinement") {
    const sid = ensureRefinementSession(item);
    supervisor.send(sid, textBody);
    updateItem(itemId, { status: "running", status_reason: null });
    return;
  }
  if (!item.session_id) throw new BadRequest("This item has no agent session yet.");
  supervisor.send(item.session_id, textBody);
  updateItem(itemId, { status: "running", status_reason: null });
}

export async function switchMode(itemId: string, mode: Mode, when: "now" | "after_turn") {
  const item = getItemRow(itemId);
  if (item.mode === mode && !item.queued_mode) return;
  if (mode === "refinement" && !item.pr_id)
    throw new BadRequest("Refinement needs an open PR. Switch to Implement and let the agent open one.");
  if (!item.session_id && mode !== "refinement") throw new BadRequest("This item has no agent session yet.");
  const sid = currentSessionId(item);
  if (when === "after_turn" && sid && supervisor.isRunning(sid)) {
    updateItem(itemId, { queued_mode: mode });
    return;
  }
  if (sid && supervisor.isRunning(sid)) await supervisor.stop(sid);
  cancelPendingInteractions(itemThread(itemId));
  const thread = itemThread(itemId);
  if (mode === "refinement") {
    updateItem(itemId, { mode, status: "watching", status_reason: null, queued_mode: null });
    notice(thread, "info", "Switched to Refinement. Watching the PR for feedback.");
    pollItemPrSoon(item.pr_id!);
    return;
  }
  const buildSid = item.session_id!;
  await supervisor.setPermissionMode(buildSid, mode === "planning" ? "plan" : "auto");
  updateItem(itemId, { mode, status: "running", status_reason: null, queued_mode: null, nudged: 0 });
  supervisor.send(buildSid, mode === "planning" ? PLANNING_SWITCH : IMPLEMENT_SWITCH, { source: "factory" });
}

export async function stopItem(itemId: string) {
  const item = getItemRow(itemId);
  for (const sid of [item.session_id, item.refinement_session_id]) if (sid) await supervisor.stop(sid);
  updateItem(itemId, { queued_mode: null });
}

export async function retryItem(itemId: string) {
  const item = getItemRow(itemId);
  switch (item.status) {
    case "intake_failed":
      return startPrep(itemId);
    case "setup_failed":
      return provision(itemId);
    default: {
      const sid = currentSessionId(item);
      if (!sid) {
        if (!item.worktree_path) return startPrep(itemId);
        return startPlanning(itemId);
      }
      updateItem(itemId, { status: "running", status_reason: null });
      supervisor.send(sid, "Continue where you left off.", { source: "factory" });
    }
  }
}

export async function updateItemSettings(itemId: string, patch: { model?: string; effort?: Effort }) {
  const item = getItemRow(itemId);
  updateItem(itemId, {
    ...(patch.model ? { model: patch.model } : {}),
    ...(patch.effort ? { effort: patch.effort } : {}),
  });
  for (const sid of [item.session_id, item.refinement_session_id]) {
    if (!sid) continue;
    if (patch.model) await supervisor.setModel(sid, patch.model);
    if (patch.effort) await supervisor.setEffort(sid, patch.effort);
  }
}

export async function archiveItem(itemId: string) {
  const item = getItemRow(itemId);
  for (const sid of [item.session_id, item.refinement_session_id]) if (sid) supervisor.close(sid);
  cancelPendingInteractions(itemThread(itemId));
  updateItem(itemId, { archived_at: now() });
  if (item.worktree_path) enqueueJob("worktree_cleanup", { itemId });
}

export async function cleanupWorktree(itemId: string) {
  const item = getItemRow(itemId);
  if (!item.worktree_path) return;
  const ws: Workspace = getWorkspace(item.workspace_id);
  const kept = await removeWorktree(ws, item.worktree_path, item.branch);
  if (kept) notice(itemThread(itemId), "warn", `Kept the worktree: ${kept}`, item.worktree_path);
  else {
    db.prepare("UPDATE items SET worktree_path = NULL WHERE id = ?").run(itemId);
    notice(itemThread(itemId), "info", "Removed the worktree");
    publishItem(itemId);
  }
}

registerJob("worktree_cleanup", ({ itemId }: { itemId: string }) => cleanupWorktree(itemId));

/** After a daemon restart: autonomous work resumes on its own, planning waits for the user. */
export function recoverItems(interrupted: SessionRow[]) {
  for (const s of interrupted) {
    const item = sessionItem(s);
    if (!item || item.archived_at) continue;
    if (s.role === "prep") {
      startPrep(item.id);
      continue;
    }
    if (pendingInteractions(itemThread(item.id)).some((p) => p.status === "pending")) {
      updateItem(item.id, { status: "waiting_user", status_reason: null });
      continue;
    }
    const autonomous = (s.role === "build" && item.mode === "implement") || s.role === "refinement";
    if (autonomous) {
      updateItem(item.id, { status: "running", status_reason: null });
      supervisor.send(s.id, RESUME_AFTER_RESTART, { source: "factory", background: true });
    } else {
      updateItem(item.id, { status: "interrupted", status_reason: "The factory restarted during this turn" });
    }
  }
  // Items stuck in provisioning were mid-setup.
  const stuck = db
    .prepare("SELECT id FROM items WHERE status = 'provisioning' AND archived_at IS NULL")
    .all() as { id: string }[];
  for (const { id } of stuck) void provision(id);
}

export function getBuildSession(itemId: string) {
  const item = getItemRow(itemId);
  return item.session_id ? getSessionRow(item.session_id) : null;
}
