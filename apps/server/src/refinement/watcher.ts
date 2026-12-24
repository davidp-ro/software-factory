import {
  createSdkMcpServer,
  type HookCallback,
  type SDKResultMessage,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { isRateLimited } from "../agents/limits";
import { refinementContract, workName } from "../agents/prompts";
import { agentEvents, createSession, registerRole, type SessionRow, supervisor } from "../agents/supervisor";
import { voiceError } from "../agents/voice";
import { db, tx } from "../db";
import { git } from "../exec";
import { addComment, type PrSnapshot, replyToThread, resolveThread } from "../github/api";
import {
  type BatchEntry,
  type CheckSummary,
  extractFeedback,
  formatBatch,
  hashBody,
  marker,
} from "../github/feedback";
import { pollItemPrSoon } from "../github/poller";
import { PR_DESCRIPTION_TOOL, REQUEST_REVIEW_TOOL } from "../items/advance";
import { prDescriptionTool } from "../items/pr-description";
import { requestReviewPolicy, requestReviewTool, rerequestAfterBatch } from "../items/reviewers";
import { notify, threadPath } from "../notify";
import {
  getItemRow,
  getPrRow,
  getSettings,
  getWorkspace,
  type ItemRow,
  itemThread,
  notice,
  type PrRow,
  pendingInteractions,
  rowLabel,
  updateItem,
  userName,
} from "../store";
import { errorMessage, log, newId, now, parseJson } from "../util";

type FeedbackRow = {
  id: string;
  pr_id: string;
  kind: BatchEntry["kind"];
  node_id: string;
  thread_id: string | null;
  author: string | null;
  author_type: string;
  association: string | null;
  path: string | null;
  line: number | null;
  body: string;
  body_hash: string;
  url: string | null;
  extra: string | null;
  state: string;
  batch_id: string | null;
};

type BatchRow = {
  id: string;
  pr_id: string;
  item_id: string;
  seq: number;
  status: "collecting" | "running" | "done";
  opened_at: string;
  quiet_deadline: string;
  hard_deadline: string;
  human: number;
};

const refOf = (row: { id: string }) => `F-${row.id.slice(0, 8)}`;

// ---------- refinement role ----------

const GH_WRITE =
  /\bgh\s+(pr\s+(comment|review|edit|close|merge|ready)|issue\s+comment|api\b[^|;&]*(-X\s*(POST|PATCH|PUT|DELETE)|--method\s+(POST|PATCH|PUT|DELETE)|\s-f\s|\s-F\s|--field|--raw-field|--input|graphql))/i;

const guardHook: HookCallback = async (input) => {
  if (input.hook_event_name !== "PreToolUse") return {};
  const toolInput = input.tool_input as Record<string, any>;
  if (input.tool_name === "Bash" && GH_WRITE.test(String(toolInput.command ?? ""))) {
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Post to GitHub only through the factory tools (pr_reply_thread, pr_post_overview, update_pr_description).",
      },
    };
  }
  const path = String(toolInput.file_path ?? "");
  if (["Edit", "Write", "MultiEdit"].includes(input.tool_name) && path.includes(".github/workflows/")) {
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: "Changes to CI workflows need the user's approval.",
      },
    };
  }
  return {};
};

registerRole("refinement", {
  options: (session) => {
    const item = itemFor(session);
    const ws = item ? getWorkspace(item.workspace_id) : null;
    return {
      systemPrompt: { type: "preset", preset: "claude_code", append: refinementContract(userName()) },
      allowedTools: [
        "mcp__factory__pr_reply_thread",
        "mcp__factory__pr_post_overview",
        PR_DESCRIPTION_TOOL,
        ...(ws?.allowRules ?? []),
      ],
      mcpServers: { factory: refinementTools(session) },
      hooks: { PreToolUse: [{ matcher: "Bash|Edit|Write|MultiEdit", hooks: [guardHook] }] },
    };
  },
  policy: (session, toolName, input) =>
    toolName === REQUEST_REVIEW_TOOL ? requestReviewPolicy(itemFor(session), input) : null,
});

function itemFor(session: SessionRow): ItemRow | null {
  if (!session.thread.startsWith("item:")) return null;
  try {
    return getItemRow(session.thread.slice(5));
  } catch {
    return null;
  }
}

const text = (t: string, isError = false) => ({
  content: [{ type: "text" as const, text: t }],
  ...(isError ? { isError } : {}),
});

function currentBatch(prId: string): BatchRow | null {
  return (
    (db
      .prepare("SELECT * FROM gh_batches WHERE pr_id = ? AND status = 'running' ORDER BY seq DESC LIMIT 1")
      .get(prId) as BatchRow) ?? null
  );
}

function recordOutbound(
  prId: string,
  kind: string,
  target: string | null,
  key: string,
  node: { id: string; url: string },
) {
  db.prepare(
    "INSERT OR IGNORE INTO gh_outbound (id, pr_id, kind, target_id, created_node_id, idempotency_key, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(newId(), prId, kind, target, node.id, key, node.url, now());
}

function refinementTools(session: SessionRow) {
  return createSdkMcpServer({
    name: "factory",
    tools: [
      tool(
        "pr_reply_thread",
        "Reply in a review thread on this PR (what you changed, or why you did not). Optionally resolve the thread when you fixed it.",
        {
          threadId: z.string().describe("The review thread id from the feedback entry (starts with PRRT_)"),
          body: z.string().min(1).describe("Reply in markdown"),
          resolve: z.boolean().describe("Resolve the thread (only when the feedback is fully addressed)"),
        },
        async ({ threadId, body, resolve }) => {
          const item = itemFor(session);
          if (!item?.pr_id) return text("Error: no PR for this item.", true);
          const known = db
            .prepare("SELECT 1 FROM gh_feedback WHERE pr_id = ? AND thread_id = ? LIMIT 1")
            .get(item.pr_id, threadId);
          if (!known) return text(`Error: thread ${threadId} is not a known review thread on this PR.`, true);
          const voice = voiceError(body);
          if (voice) return text(voice, true);
          const batch = currentBatch(item.pr_id);
          const key = `${batch?.id ?? "manual"}:${threadId}:reply`;
          const prior = db.prepare("SELECT url FROM gh_outbound WHERE idempotency_key = ?").get(key) as
            | { url: string }
            | undefined;
          if (prior) return text(`Already replied in this batch: ${prior.url}`);
          try {
            const comment = await replyToThread(threadId, `${body.trim()}${marker(item.id)}`);
            recordOutbound(item.pr_id, "reply", threadId, key, comment);
            if (resolve) await resolveThread(threadId);
            return text(`Replied${resolve ? " and resolved" : ""}: ${comment.url}`);
          } catch (err) {
            return text(`Error: ${errorMessage(err)}`, true);
          }
        },
      ),
      tool(
        "pr_post_overview",
        "Post the single summary comment for this feedback batch and report the outcome of every feedback id. Call exactly once per batch, after pushing.",
        {
          body: z
            .string()
            .min(1)
            .describe("Markdown summary comment for the PR: what changed and what was declined, briefly"),
          outcomes: z
            .array(
              z.object({
                id: z.string().describe("Feedback id, e.g. F-1a2b3c4d"),
                outcome: z.enum(["addressed", "declined", "not_applicable"]),
                note: z.string().describe("One line explaining the outcome"),
              }),
            )
            .describe("One entry per feedback id in the batch"),
        },
        async ({ body, outcomes }) => {
          const item = itemFor(session);
          if (!item?.pr_id) return text("Error: no PR for this item.", true);
          const pr = getPrRow(item.pr_id);
          const batch = currentBatch(pr.id);
          const key = `${batch?.id ?? `manual-${Date.now()}`}:overview`;
          const prior = db.prepare("SELECT url FROM gh_outbound WHERE idempotency_key = ?").get(key) as
            | { url: string }
            | undefined;
          if (prior) return text(`Overview already posted for this batch: ${prior.url}`);
          if (!pr.node_id) return text("Error: PR node id unknown.", true);
          const voice = voiceError(body);
          if (voice) return text(voice, true);
          try {
            const comment = await addComment(pr.node_id, `${body.trim()}${marker(item.id)}`);
            recordOutbound(pr.id, "overview", null, key, comment);
            const rows = batch
              ? (db.prepare("SELECT * FROM gh_feedback WHERE batch_id = ?").all(batch.id) as FeedbackRow[])
              : [];
            for (const o of outcomes) {
              const row = rows.find((r) => refOf(r) === o.id);
              if (!row) continue;
              db.prepare("UPDATE gh_feedback SET state = ?, outcome_note = ? WHERE id = ?").run(
                o.outcome === "addressed" ? "addressed" : "declined",
                o.note,
                row.id,
              );
            }
            if (batch) {
              db.prepare("UPDATE gh_batches SET overview_url = ? WHERE id = ?").run(comment.url, batch.id);
              void rerequestAfterBatch(getItemRow(item.id), batch.id);
            }
            return text(`Posted ${comment.url}. This batch is complete.`);
          } catch (err) {
            return text(`Error: ${errorMessage(err)}`, true);
          }
        },
      ),
      prDescriptionTool(() => itemFor(session)),
      requestReviewTool(() => itemFor(session)),
    ],
  });
}

// ---------- ingest ----------

function ownNodeIds(prId: string): Set<string> {
  const rows = db.prepare("SELECT created_node_id FROM gh_outbound WHERE pr_id = ?").all(prId) as {
    created_node_id: string;
  }[];
  return new Set(rows.map((r) => r.created_node_id));
}

/** Stores new feedback from a snapshot. Returns the number of new actionable entries. */
export function ingest(pr: PrRow, snap: PrSnapshot): { added: number; checks: CheckSummary } {
  const { candidates, checks } = extractFeedback(snap, ownNodeIds(pr.id), getSettings().bots);
  let added = 0;
  tx(() => {
    for (const c of candidates) {
      const hash = hashBody(c.body);
      const existing = db
        .prepare(
          "SELECT id, body_hash, state, author_type FROM gh_feedback WHERE pr_id = ? AND kind = ? AND node_id = ?",
        )
        .get(pr.id, c.kind, c.nodeId) as
        | { id: string; body_hash: string; state: string; author_type: string }
        | undefined;
      if (existing) {
        // Humans editing a comment re-raise it; bots editing in place (status updates) do not.
        if (
          existing.body_hash !== hash &&
          c.authorType === "human" &&
          !c.ignoreReason &&
          existing.state !== "new"
        ) {
          db.prepare(
            "UPDATE gh_feedback SET body = ?, body_hash = ?, state = 'new', batch_id = NULL WHERE id = ?",
          ).run(c.body, hash, existing.id);
          added++;
        }
        continue;
      }
      db.prepare(
        `INSERT INTO gh_feedback (id, pr_id, kind, node_id, thread_id, author, author_type, association, path, line, body, body_hash, url, extra, state, ignore_reason, created_at_gh, seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        newId(),
        pr.id,
        c.kind,
        c.nodeId,
        c.threadId,
        c.author,
        c.authorType,
        c.association,
        c.path,
        c.line,
        c.body,
        hash,
        c.url,
        c.extra ? JSON.stringify(c.extra) : null,
        c.ignoreReason ? "ignored" : "new",
        c.ignoreReason,
        c.createdAt,
        now(),
      );
      if (!c.ignoreReason) added++;
    }
    // Feedback in threads a human resolved before we got to it no longer needs work.
    const resolved = snap.reviewThreads.nodes.filter((t) => t.isResolved).map((t) => t.id);
    for (const id of resolved) {
      db.prepare(
        "UPDATE gh_feedback SET state = 'superseded' WHERE pr_id = ? AND thread_id = ? AND state = 'new'",
      ).run(pr.id, id);
    }
    // Failing checks on an old head are superseded by the new push.
    db.prepare(
      "UPDATE gh_feedback SET state = 'superseded' WHERE pr_id = ? AND kind IN ('check','merge_conflict') AND state = 'new' AND node_id NOT LIKE ?",
    ).run(pr.id, `${snap.headRefOid}:%`);
  });
  return { added, checks };
}

// ---------- batching ----------

export function ensureRefinementSession(item: ItemRow): string {
  if (item.refinement_session_id) return item.refinement_session_id;
  const stage = getSettings().defaults.refinement;
  const d = item.agent_by_hand
    ? { model: item.model ?? stage.model, effort: item.effort ?? stage.effort }
    : stage;
  const session = createSession({
    id: newId(),
    thread: itemThread(item.id),
    role: "refinement",
    cwd: item.worktree_path!,
    model: d.model,
    effort: d.effort,
    permissionMode: "auto",
    parentId: item.session_id,
  });
  updateItem(item.id, { refinement_session_id: session.id, model: d.model, effort: d.effort });
  return session.id;
}

async function seedContext(item: ItemRow, pr: PrRow): Promise<string> {
  const stat = await git(item.worktree_path!, ["diff", "--stat", `origin/${item.base_branch}...HEAD`]).catch(
    () => "",
  );
  return `You are taking over PR ${pr.url} (branch \`${item.branch}\`, base \`${item.base_branch}\`) for ${workName(item)}.

${item.plan_md ? `## Approved plan\n${item.plan_md}\n` : ""}
## Changes on the branch
\`\`\`
${stat.slice(0, 6000)}
\`\`\`
Read the code you need before acting on feedback.

`;
}

function trailingBotOnlyBatches(prId: string): number {
  const rows = db
    .prepare("SELECT human FROM gh_batches WHERE pr_id = ? AND status = 'done' ORDER BY seq DESC LIMIT 20")
    .all(prId) as { human: number }[];
  let n = 0;
  for (const r of rows) {
    if (r.human) break;
    n++;
  }
  return n;
}

function escalate(item: ItemRow, reason: string) {
  updateItem(item.id, { status: "waiting_user", status_reason: reason });
  notice(itemThread(item.id), "warn", reason);
  notify(`${rowLabel(item)} needs you`, reason, threadPath(itemThread(item.id)));
}

/** Opens/extends the batch for new feedback and dispatches it when the window closes. */
export async function maybeDispatch(item: ItemRow, pr: PrRow, opts: { added: number; checks: CheckSummary }) {
  const s = getSettings();
  const t = Date.now();
  if (!opts.checks.pending) resetPassingChecks(item, opts.checks);
  let batch = db
    .prepare("SELECT * FROM gh_batches WHERE pr_id = ? AND status = 'collecting' LIMIT 1")
    .get(pr.id) as BatchRow | undefined;
  const fresh = db
    .prepare("SELECT * FROM gh_feedback WHERE pr_id = ? AND state = 'new' AND batch_id IS NULL")
    .all(pr.id) as FeedbackRow[];
  if (!batch && fresh.length === 0) return;
  if (!batch) {
    const seq =
      ((db.prepare("SELECT MAX(seq) AS s FROM gh_batches WHERE pr_id = ?").get(pr.id) as { s: number | null })
        .s ?? 0) + 1;
    batch = {
      id: newId(),
      pr_id: pr.id,
      item_id: item.id,
      seq,
      status: "collecting",
      opened_at: new Date(t).toISOString(),
      quiet_deadline: new Date(t + s.batch.quietSec * 1000).toISOString(),
      hard_deadline: new Date(t + s.batch.capSec * 1000).toISOString(),
      human: 0,
    };
    db.prepare(
      "INSERT INTO gh_batches (id, pr_id, item_id, seq, status, opened_at, quiet_deadline, hard_deadline) VALUES (?, ?, ?, ?, 'collecting', ?, ?, ?)",
    ).run(batch.id, pr.id, item.id, seq, batch.opened_at, batch.quiet_deadline, batch.hard_deadline);
  } else if (opts.added > 0) {
    batch.quiet_deadline = new Date(
      Math.min(t + s.batch.quietSec * 1000, Date.parse(batch.hard_deadline)),
    ).toISOString();
    db.prepare("UPDATE gh_batches SET quiet_deadline = ? WHERE id = ?").run(batch.quiet_deadline, batch.id);
  }
  for (const r of fresh) db.prepare("UPDATE gh_feedback SET batch_id = ? WHERE id = ?").run(batch.id, r.id);
  if (fresh.length)
    updateItem(
      item.id,
      item.mode === "refinement" && item.status === "watching" ? { status: "collecting" } : {},
    );

  if (item.mode !== "refinement" || !["watching", "collecting"].includes(getItemRow(item.id).status)) return;
  const sid = item.refinement_session_id;
  if (sid && supervisor.isRunning(sid)) return;
  if (pendingInteractions(itemThread(item.id)).some((p) => p.status === "pending")) return;
  const ready = t >= Date.parse(batch.quiet_deadline) || t >= Date.parse(batch.hard_deadline);
  if (!ready) return;
  if (opts.checks.pending && t < Date.parse(batch.opened_at) + s.batch.checksWaitCapSec * 1000) return;
  await dispatch(item, pr, batch);
}

/** A check that passes on the current head no longer counts toward the repeated-failure guard. */
function resetPassingChecks(item: ItemRow, checks: CheckSummary) {
  const guard = parseJson<{ checkFailures?: Record<string, number> }>(item.guard_json, {});
  const failures = guard.checkFailures ?? {};
  const failing = new Set(checks.failing.map((f) => f.name));
  const kept = Object.fromEntries(Object.entries(failures).filter(([name]) => failing.has(name)));
  if (Object.keys(kept).length !== Object.keys(failures).length) {
    updateItem(item.id, { guard_json: JSON.stringify({ ...guard, checkFailures: kept }) });
  }
}

async function dispatch(item: ItemRow, pr: PrRow, batch: BatchRow) {
  const s = getSettings();
  let rows = db
    .prepare("SELECT * FROM gh_feedback WHERE batch_id = ? AND state = 'new'")
    .all(batch.id) as FeedbackRow[];

  // Loop guard: threads where the agent already replied too often go to the user.
  const escalated: FeedbackRow[] = [];
  rows = rows.filter((r) => {
    if (!r.thread_id) return true;
    const replies = (
      db
        .prepare("SELECT COUNT(*) AS n FROM gh_outbound WHERE pr_id = ? AND kind = 'reply' AND target_id = ?")
        .get(pr.id, r.thread_id) as { n: number }
    ).n;
    if (replies >= s.guards.maxAgentRepliesPerThread && r.author_type === "bot") {
      escalated.push(r);
      return false;
    }
    return true;
  });

  // Loop guard: the same check failing after repeated pushes.
  const guard = parseJson<{ checkFailures?: Record<string, number> }>(item.guard_json, {});
  const failures = guard.checkFailures ?? {};
  rows = rows.filter((r) => {
    if (r.kind !== "check") return true;
    const name = String(parseJson<Record<string, unknown>>(r.extra, {}).name ?? r.node_id);
    failures[name] = (failures[name] ?? 0) + 1;
    if (failures[name]! > s.guards.maxSameCheckFailures) {
      escalated.push(r);
      return false;
    }
    return true;
  });
  updateItem(item.id, { guard_json: JSON.stringify({ ...guard, checkFailures: failures }) });

  for (const r of escalated) db.prepare("UPDATE gh_feedback SET state = 'escalated' WHERE id = ?").run(r.id);

  const human = rows.some((r) => r.author_type === "human");
  if (rows.length && !human && trailingBotOnlyBatches(pr.id) >= s.guards.maxBotOnlyBatches) {
    db.prepare("UPDATE gh_batches SET status = 'done', finished_at = ? WHERE id = ?").run(now(), batch.id);
    for (const r of rows) db.prepare("UPDATE gh_feedback SET state = 'escalated' WHERE id = ?").run(r.id);
    updateItem(item.id, {
      status: "paused",
      status_reason: `Paused after ${s.guards.maxBotOnlyBatches} bot-only feedback rounds. Review the PR and send a message to continue.`,
    });
    notify(
      `${rowLabel(item)} paused`,
      "Bots keep commenting; the refinement loop is waiting for you.",
      threadPath(itemThread(item.id)),
    );
    return;
  }

  if (escalated.length) {
    escalate(
      item,
      `${escalated.length} feedback item(s) need your decision (repeated bot replies or a check that keeps failing).`,
    );
  }
  if (!rows.length) {
    db.prepare("UPDATE gh_batches SET status = 'done', finished_at = ? WHERE id = ?").run(now(), batch.id);
    return;
  }

  const sid = ensureRefinementSession(getItemRow(item.id));
  const first = !db
    .prepare("SELECT 1 FROM gh_batches WHERE item_id = ? AND status IN ('running','done') LIMIT 1")
    .get(item.id);
  const entries: BatchEntry[] = rows.map((r) => ({
    ref: refOf(r),
    kind: r.kind,
    author: r.author,
    authorType: r.author_type,
    association: r.association,
    threadId: r.thread_id,
    path: r.path,
    line: r.line,
    body: r.body,
    url: r.url,
    extra: parseJson(r.extra, null),
  }));
  const message =
    (first ? await seedContext(item, pr) : "") +
    formatBatch(entries, { prUrl: pr.url, base: item.base_branch, branch: item.branch! });
  tx(() => {
    db.prepare("UPDATE gh_batches SET status = 'running', human = ?, head_sha = ? WHERE id = ?").run(
      human ? 1 : 0,
      pr.head_sha,
      batch.id,
    );
    for (const r of rows) db.prepare("UPDATE gh_feedback SET state = 'batched' WHERE id = ?").run(r.id);
  });
  updateItem(item.id, { status: "running", status_reason: null });
  supervisor.send(sid, message, { source: "factory", background: true });
}

async function onRefinementTurnEnd(session: SessionRow, result: SDKResultMessage) {
  const item = itemFor(session);
  if (!item?.pr_id || item.refinement_session_id !== session.id) return;
  const batch = currentBatch(item.pr_id);
  if (batch) {
    db.prepare(
      "UPDATE gh_feedback SET state = 'addressed', outcome_note = COALESCE(outcome_note, 'no outcome reported') WHERE batch_id = ? AND state = 'batched'",
    ).run(batch.id);
    db.prepare("UPDATE gh_batches SET status = 'done', finished_at = ? WHERE id = ?").run(now(), batch.id);
  }
  const fresh = getItemRow(item.id);
  if (fresh.mode !== "refinement" || ["done_merged", "closed_unmerged", "paused"].includes(fresh.status))
    return;
  const pending = pendingInteractions(itemThread(item.id)).some((p) => p.status === "pending");
  if (pending) updateItem(item.id, { status: "waiting_user" });
  else if (result.is_error) {
    updateItem(
      item.id,
      isRateLimited()
        ? { status: "rate_limited", status_reason: "Paused until the usage limit resets" }
        : {
            status: "error",
            status_reason: ("errors" in result ? result.errors[0] : null) ?? result.subtype,
          },
    );
  } else if (fresh.status === "running") updateItem(item.id, { status: "watching", status_reason: null });
  pollItemPrSoon(item.pr_id);
}

agentEvents.on("turn_end", (session, result) => {
  if (session.role !== "refinement") return;
  onRefinementTurnEnd(session, result).catch((err) => log.error("refinement turn_end failed", err));
});

agentEvents.on("run_state", (session, state) => {
  if (session.role !== "refinement") return;
  const item = itemFor(session);
  if (!item || item.refinement_session_id !== session.id) return;
  if (state === "requires_action") updateItem(item.id, { status: "waiting_user" });
  if (state === "running" && item.status === "waiting_user") updateItem(item.id, { status: "running" });
});
