import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  createSdkMcpServer,
  type HookCallback,
  type Options,
  type SDKResultMessage,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import {
  type DraftComment,
  type Finding,
  findingsHeading,
  type InteractionResponse,
  type ReviewDetail,
  type ReviewDraft,
  type ReviewEvent,
  type ReviewPostRequest,
  type ReviewRound,
} from "@sf/shared";
import { z } from "zod";
import { registerInteractionHandler } from "../agents/interactions";
import { getHealth } from "../agents/limits";
import { reviewContract } from "../agents/prompts";
import { agentEvents, createSession, registerRole, type SessionRow, supervisor } from "../agents/supervisor";
import { firstPerson } from "../agents/voice";
import { config } from "../config";
import { db, tx } from "../db";
import { git } from "../exec";
import {
  getPr,
  type PrFile,
  prDetails,
  prFiles,
  prSnapshot,
  submitReview,
  viewerLogin,
  viewerPendingReview,
} from "../github/api";
import { addReviewPr } from "../github/poller";
import { ensureReviewWorktree } from "../items/worktrees";
import { notify, threadPath } from "../notify";
import {
  BadRequest,
  cancelPendingInteractions,
  createInteraction,
  getPrRow,
  getReview,
  getRound,
  getSettings,
  getWorkspace,
  type InteractionRecord,
  latestRound,
  listFindings,
  listRounds,
  notice,
  pendingInteractions,
  publishReview,
  reviewThread,
  setInteractionStatus,
  updatePr,
  updateRound,
  userName,
} from "../store";
import { errorMessage, log, newId, now, truncate } from "../util";
import { annotateFiles, buildDiffIndex, permalink, resolveAnchor, type Side } from "./diff-index";
import { formatDiscussion } from "./discussion";
import { READ_ONLY_SHELL_ENV, type ReviewRoots, reviewPolicy } from "./policy";
import { findReviewSkill, REVIEW_SKILL, type ReviewSkill, superpowersKickoff } from "./superpowers";

const ACTIVE: ReviewRound["status"][] = ["preparing", "reviewing", "posting"];

function contextDir(prId: string) {
  return join(config.reviewContextDir, prId);
}

const filesPath = (prId: string, roundNo: number) => join(contextDir(prId), `r${roundNo}.files.json`);
const diffPath = (prId: string, roundNo: number) => join(contextDir(prId), `r${roundNo}.diff.md`);
const discussionPath = (prId: string, roundNo: number) => join(contextDir(prId), `r${roundNo}.discussion.md`);

function prIdOf(session: SessionRow): string {
  return session.thread.slice("review:".length);
}

function currentRound(prId: string): ReviewRound {
  const round = latestRound(prId);
  if (!round) throw new BadRequest("This PR has no review round yet.");
  return round;
}

/** The review skill when the session's current round uses it. */
function skillOf(session: SessionRow): ReviewSkill | null {
  return latestRound(prIdOf(session))?.method === "superpowers" ? findReviewSkill() : null;
}

const rootsOf = (session: SessionRow, skill = skillOf(session)): ReviewRoots => ({
  cwd: session.cwd,
  extra: [contextDir(prIdOf(session)), ...(skill ? [skill.dir] : [])],
});

function readOnlyHook(roots: ReviewRoots): HookCallback {
  return async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const decision = reviewPolicy(input.tool_name, input.tool_input as Record<string, unknown>, roots);
    if (decision?.behavior !== "deny") return {};
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: decision.message,
      },
    };
  };
}

/** OS-level containment beneath the policy: no writes, no reads outside the checkout, no network. */
function reviewSandbox(session: SessionRow, skill: ReviewSkill | null): Options["sandbox"] {
  const repoPath = getWorkspace(getPrRow(prIdOf(session)).workspace_id).repoPath;
  return {
    enabled: true,
    autoAllowBashIfSandboxed: false,
    allowUnsandboxedCommands: false,
    filesystem: {
      denyWrite: [session.cwd, contextDir(prIdOf(session))],
      allowRead: [join(repoPath, ".git"), join(homedir(), ".gitconfig"), ...(skill ? [skill.dir] : [])],
    },
    network: { allowedDomains: [] },
  };
}

registerRole("review", {
  options: (session) => {
    const skill = skillOf(session);
    return {
      systemPrompt: { type: "preset", preset: "claude_code", append: reviewContract(userName()) },
      // The checkout is the PR author's code: never load its project settings, hooks, MCP servers or skills.
      settingSources: ["user"],
      mcpServers: { factory: reviewTools(session) },
      allowedTools: ["mcp__factory__report_findings", "mcp__factory__propose_review"],
      // ReportFindings is Claude Code's own; findings have to go through the factory's tool.
      disallowedTools: ["Edit", "Write", "MultiEdit", "NotebookEdit", "ReportFindings"],
      // A subagent in the background would end the turn before its review is in.
      env: { ...READ_ONLY_SHELL_ENV, CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1" },
      additionalDirectories: [contextDir(prIdOf(session))],
      sandbox: reviewSandbox(session, skill),
      settings: {
        ...(skill ? { enabledPlugins: { [skill.plugin]: true } } : {}),
        permissions: {
          blockReadsOutsideWorkingDirectories: true,
          ...(skill ? { blockReadsExemptPaths: [skill.dir] } : {}),
        },
      },
      ...(skill ? { skills: [REVIEW_SKILL] } : {}),
      // Permission rules from the user's own settings could auto-allow commands; hooks run before them.
      hooks: { PreToolUse: [{ hooks: [readOnlyHook(rootsOf(session, skill))] }] },
    };
  },
  policy: (session, toolName, input) => reviewPolicy(toolName, input, rootsOf(session)),
});

// ---------- tools ----------

const text = (t: string, isError = false) => ({
  content: [{ type: "text" as const, text: t }],
  ...(isError ? { isError } : {}),
});

const FindingInput = z.object({
  severity: z.enum(["blocker", "major", "minor", "nit", "question", "praise"]),
  title: z.string().describe("One line"),
  body: z.string().describe("Explanation and the suggested fix, in markdown"),
  path: z.string().nullable().describe("File path, or null for PR-level findings"),
  side: z.enum(["LEFT", "RIGHT"]).nullable().describe("RIGHT for R-labeled lines, LEFT for L-labeled lines"),
  startLine: z.number().int().nullable().describe("First line of a multi-line range, or null"),
  line: z.number().int().nullable().describe("The labeled line number the finding is about"),
  quotedCode: z
    .string()
    .nullable()
    .describe("The exact code at those lines, copied from the diff without the labels"),
  suggestion: z.string().nullable().describe("Replacement code for a GitHub suggestion, or null"),
});

const FindingsInput = z.object({
  summary: z.string().describe("2-5 sentences: what the PR does and your overall assessment"),
  suggestedVerdict: z.enum(["APPROVE", "REQUEST_CHANGES", "COMMENT"]),
  findings: z.array(FindingInput),
});

const CommentInput = z.object({
  path: z.string(),
  side: z.enum(["LEFT", "RIGHT"]),
  line: z.number().int().describe("Labeled line number (last line for a range)"),
  startLine: z.number().int().nullable().describe("First line of a range, or null"),
  body: z.string().describe("The comment exactly as it should be posted"),
  quotedCode: z
    .string()
    .nullable()
    .describe("The exact code at those lines, used to re-anchor if the line is off"),
  findingOrdinal: z.number().int().nullable().describe("The finding number this comment comes from, or null"),
});

/** Stores what the current round found and returns what the agent is told. */
export function recordFindings(
  prId: string,
  { summary, suggestedVerdict, findings }: z.infer<typeof FindingsInput>,
): string {
  const round = currentRound(prId);
  const prior = db
    .prepare(
      `SELECT COALESCE(MAX(f.ordinal), 0) AS n FROM findings f JOIN review_rounds r ON r.id = f.round_id WHERE r.pr_id = ? AND r.id != ?`,
    )
    .get(prId, round.id) as { n: number };
  tx(() => {
    db.prepare("DELETE FROM findings WHERE round_id = ?").run(round.id);
    findings.forEach((f, i) => {
      db.prepare(
        `INSERT INTO findings (id, round_id, ordinal, severity, title, body, path, side, start_line, line, quoted_code, suggestion, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        newId(),
        round.id,
        prior.n + i + 1,
        f.severity,
        f.title,
        f.body,
        f.path,
        f.side,
        f.startLine,
        f.line,
        f.quotedCode,
        f.suggestion,
        now(),
      );
    });
  });
  const pr = getPrRow(prId);
  updatePr(prId, { last_reviewed_sha: round.headSha });
  updateRound(round.id, {
    status: "findings_ready",
    summary,
    suggested_verdict: suggestedVerdict,
    error: null,
  });
  notify(
    `Review ready: #${pr.number}`,
    `${findings.length} finding(s), suggested ${suggestedVerdict.toLowerCase().replace("_", " ")}`,
    threadPath(reviewThread(prId)),
  );
  const numbered = findings.map((f, i) => `#${prior.n + i + 1} ${f.title}`).join("\n");
  return `${findingsHeading(round.id)}\n${numbered || "No findings."}\n\nRefer to them by these numbers. The user sees the summary and every finding in full right here, so do not repeat them. Stop now and wait for the user.`;
}

function reviewTools(session: SessionRow) {
  const prId = prIdOf(session);
  return createSdkMcpServer({
    name: "factory",
    alwaysLoad: true,
    tools: [
      tool(
        "report_findings",
        "Record the findings of this review round for the user. Call once when the review is complete, then stop.",
        FindingsInput.shape,
        async (report) => text(recordFindings(prId, report)),
      ),
      tool(
        "propose_review",
        "Propose the exact review to post, as the user instructed. The factory validates the comment anchors and shows the user a confirmation card; nothing is posted until they confirm.",
        {
          event: z.enum(["APPROVE", "REQUEST_CHANGES", "COMMENT"]),
          body: z
            .string()
            .describe("Top-level review body in markdown (may be empty for an approval without remarks)"),
          comments: z.array(CommentInput),
        },
        async (input) => {
          try {
            const draft = await proposeReview(prId, session.id, input);
            const flagged = draft.comments.filter((c) => c.anchorStatus !== "exact").length;
            return text(
              `The review is now shown to the user for confirmation${flagged ? ` (${flagged} comment(s) were re-anchored or moved into the body)` : ""}${
                draft.warnings.length ? `\nWarnings: ${draft.warnings.join("; ")}` : ""
              }. Stop and wait. Call propose_review again only if the user asks for changes.`,
            );
          } catch (err) {
            return text(`Error: ${errorMessage(err)}`, true);
          }
        },
      ),
    ],
  });
}

// ---------- drafting ----------

async function loadFiles(prId: string, roundNo: number): Promise<PrFile[]> {
  return JSON.parse(await readFile(filesPath(prId, roundNo), "utf8")) as PrFile[];
}

async function isOwnPr(author: string | null): Promise<boolean> {
  if (!author) return false;
  const login = getHealth().gh.login ?? (await viewerLogin().catch(() => null));
  return !!login && login.toLowerCase() === author.toLowerCase();
}

async function proposeReview(
  prId: string,
  sessionId: string,
  input: { event: ReviewEvent; body: string; comments: z.infer<typeof CommentInput>[] },
): Promise<ReviewDraft> {
  const round = currentRound(prId);
  if (!round.headSha) throw new Error("The round has no reviewed commit.");
  if (round.status === "posting" || round.status === "posted")
    throw new Error(`This round is already ${round.status}. The user can start a new round.`);
  const pr = getPrRow(prId);
  const index = buildDiffIndex(await loadFiles(prId, round.roundNo));
  const warnings: string[] = [];
  const comments: DraftComment[] = input.comments.map((c) => {
    const a = resolveAnchor(index, {
      path: c.path,
      side: c.side as Side,
      line: c.line,
      startLine: c.startLine,
      quotedCode: c.quotedCode,
    });
    return {
      path: c.path,
      side: a.side,
      line: a.line,
      startLine: a.startLine,
      body: c.body,
      findingOrdinal: c.findingOrdinal,
      anchorStatus: a.status,
      note: a.note,
    };
  });

  let body = input.body.trim();
  const folded = comments.filter((c) => c.anchorStatus === "body_only");
  if (folded.length) {
    const lines = folded.map(
      (c) =>
        `**[\`${c.path}${c.line ? `:${c.line}` : ""}\`](${permalink(pr.url, round.headSha!, c.path, c.line, c.side)})**\n\n${c.body.trim()}`,
    );
    body = `${body}${body ? "\n\n---\n\n" : ""}${lines.join("\n\n")}`;
    warnings.push(
      `${folded.length} comment(s) could not be placed on a diff line and were moved into the review body`,
    );
  }

  let event = input.event;
  if (event !== "COMMENT" && (await isOwnPr(pr.author))) {
    warnings.push(
      `GitHub does not allow ${event === "APPROVE" ? "approving" : "requesting changes on"} your own PR; this will post as a comment`,
    );
    event = "COMMENT";
  }
  if (event === "REQUEST_CHANGES" && !body) throw new Error("A review requesting changes needs a body.");
  if (pr.head_sha && pr.head_sha !== round.headSha) {
    warnings.push(
      `New commits were pushed since this round (reviewed ${round.headSha.slice(0, 7)}, now ${pr.head_sha.slice(0, 7)}); comments stay pinned to the reviewed commit`,
    );
  }

  const voice = firstPerson([body, ...comments.map((c) => c.body)].join("\n\n"));
  if (voice.length)
    warnings.push(
      `Reads as you speaking (${voice.map((w) => `"${w}"`).join(", ")}); ask for a neutral rewording if needed`,
    );

  const draft: ReviewDraft = { event, body, comments, commitSha: round.headSha, warnings };
  const thread = reviewThread(prId);
  for (const p of pendingInteractions(thread))
    if (p.kind === "review_post" && p.status === "pending") setInteractionStatus(p.id, "cancelled");
  updateRound(round.id, { status: "awaiting_confirm", draft_json: JSON.stringify(draft), error: null });
  const request: ReviewPostRequest = { ...draft, roundId: round.id, prUrl: pr.url };
  createInteraction({ thread, sessionId, kind: "review_post", toolUseId: null, request });
  notify(
    `Confirm review: #${pr.number}`,
    `${event.toLowerCase().replace("_", " ")} with ${comments.length} comment(s)`,
    threadPath(thread),
  );
  return draft;
}

// ---------- posting ----------

registerInteractionHandler("review_post", async (rec: InteractionRecord, response: InteractionResponse) => {
  if (response.kind !== "review_post") return;
  const req = rec.request as ReviewPostRequest;
  const round = getRound(req.roundId);
  const prId = round.prId;
  if (response.decision === "cancel") {
    setInteractionStatus(rec.id, "delivered", response);
    updateRound(round.id, { status: "chatting" });
    notice(rec.thread, "info", "Posting cancelled. Nothing was sent to GitHub.");
    const sid = getPrRow(prId).review_session_id;
    if (sid)
      supervisor.note(
        sid,
        "(The user cancelled the proposed review; nothing was posted. Wait for their next message.)",
      );
    return;
  }
  await postReview(rec, req, round);
});

async function postReview(rec: InteractionRecord, req: ReviewPostRequest, round: ReviewRound) {
  if (round.postedUrl) {
    setInteractionStatus(rec.id, "delivered", { kind: "review_post", decision: "post" });
    return;
  }
  if (round.status === "posting") throw new BadRequest("This review is already being posted.");
  const pr = getPrRow(round.prId);
  const ws = getWorkspace(pr.workspace_id);
  const live = await getPr({ owner: ws.ghOwner, name: ws.ghRepo }, pr.number);
  if (live.state !== "OPEN")
    throw new BadRequest(`The PR is ${live.state.toLowerCase()}; nothing was posted.`);
  if (await viewerPendingReview(live.id)) {
    throw new BadRequest(
      "You have an unsubmitted review on this PR on GitHub. Submit or discard it there first, then post again.",
    );
  }
  const event =
    req.event !== "COMMENT" && (await isOwnPr(live.author?.login ?? null)) ? "COMMENT" : req.event;

  updateRound(round.id, { status: "posting", error: null });
  try {
    const threads = req.comments
      .filter((c) => c.anchorStatus !== "body_only" && c.line != null)
      .map((c) => ({
        path: c.path,
        line: c.line!,
        side: c.side,
        ...(c.startLine != null ? { startLine: c.startLine, startSide: c.side } : {}),
        body: c.body,
      }));
    const posted = await submitReview({
      pullRequestId: live.id,
      commitOID: req.commitSha,
      event,
      body: req.body,
      threads,
    });
    updateRound(round.id, {
      status: "posted",
      posted_review_id: posted.id,
      posted_url: posted.url,
      posted_verdict: event,
      posted_at: now(),
    });
    setInteractionStatus(rec.id, "delivered", { kind: "review_post", decision: "post" });
    notice(rec.thread, "info", `Posted the review (${event.toLowerCase().replace("_", " ")}): ${posted.url}`);
    if (live.headRefOid !== req.commitSha) {
      notice(
        rec.thread,
        "warn",
        `The PR head moved to ${live.headRefOid.slice(0, 7)}; the review is pinned to ${req.commitSha.slice(0, 7)}.`,
      );
    }
    const sid = pr.review_session_id;
    if (sid) supervisor.note(sid, `(The user posted the review: ${posted.url})`);
  } catch (err) {
    updateRound(round.id, { status: "awaiting_confirm", error: errorMessage(err) });
    throw new BadRequest(`GitHub rejected the review: ${errorMessage(err)}`);
  }
}

// ---------- rounds ----------

/** The commit the PR branched from, or null when git cannot tell (for example a deleted base branch). */
async function mergeBase(repoPath: string, base: string, head: string): Promise<string | null> {
  // A fetch that fails, for example because another review holds the lock, leaves the base from the last one.
  await git(repoPath, ["fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`], {
    timeoutMs: 300_000,
  }).catch((err) => log.warn(`could not fetch ${base}`, errorMessage(err)));
  try {
    return (await git(repoPath, ["merge-base", `refs/remotes/origin/${base}`, head])) || null;
  } catch (err) {
    log.warn(`no merge base with ${base}`, errorMessage(err));
    return null;
  }
}

async function prepareRound(
  prId: string,
  round: ReviewRound,
  kind: ReviewRound["kind"],
  previous: ReviewRound | null,
) {
  const pr = getPrRow(prId);
  const ws = getWorkspace(pr.workspace_id);
  const repo = { owner: ws.ghOwner, name: ws.ghRepo };
  const thread = reviewThread(prId);
  try {
    const wt = await ensureReviewWorktree(ws, pr.number, round.roundNo);
    let files = await prFiles(repo, pr.number);
    const details = await prDetails(repo, pr.number);
    if (details.headRefOid !== wt.sha) {
      // The PR moved between fetch and file listing: pin both to the newest head.
      const again = await ensureReviewWorktree(ws, pr.number, round.roundNo);
      files = await prFiles(repo, pr.number);
      wt.sha = again.sha;
    }
    await mkdir(contextDir(prId), { recursive: true });
    await writeFile(filesPath(prId, round.roundNo), JSON.stringify(files));
    await writeFile(diffPath(prId, round.roundNo), annotateFiles(files));
    await writeFile(discussionPath(prId, round.roundNo), formatDiscussion(await prSnapshot(repo, pr.number)));

    let incremental = "";
    let baseSha: string | null = null;
    if (kind === "incremental" && pr.last_reviewed_sha && pr.last_reviewed_sha !== wt.sha) {
      baseSha = pr.last_reviewed_sha;
      const since = await git(wt.path, ["diff", `${baseSha}..${wt.sha}`]).catch(() => null);
      if (since != null) {
        const p = join(contextDir(prId), `r${round.roundNo}.since-last.diff`);
        await writeFile(p, since);
        incremental = p;
      }
    }

    let sessionId = pr.review_session_id;
    if (kind !== "incremental" || !sessionId) {
      const d = getSettings().defaults.review;
      sessionId = createSession({
        id: newId(),
        thread,
        role: "review",
        cwd: wt.path,
        model: d.model,
        effort: d.effort,
        permissionMode: "default",
      }).id;
      updatePr(prId, { review_session_id: sessionId });
    } else if (previous && previous.method !== round.method) {
      // Plugins and sandbox paths are fixed when the process starts; it resumes with this round's.
      supervisor.close(sessionId);
    }
    const skill = round.method === "superpowers" ? findReviewSkill() : null;
    const method = skill
      ? superpowersKickoff({
          skillDir: skill.dir,
          base: incremental ? baseSha : await mergeBase(ws.repoPath, details.baseRefName, wt.sha),
          head: wt.sha,
          diffPath: diffPath(prId, round.roundNo),
          discussionPath: discussionPath(prId, round.roundNo),
        })
      : "";
    updateRound(round.id, {
      status: "reviewing",
      session_id: sessionId,
      head_sha: wt.sha,
      base_sha: baseSha,
    });
    supervisor.send(
      sessionId,
      kickoff({ pr, details, round: { ...round, headSha: wt.sha }, kind, incremental, method }),
      { source: "factory" },
    );
  } catch (err) {
    log.error("review preparation failed", err);
    updateRound(round.id, { status: "failed", error: errorMessage(err) });
    notice(thread, "error", `Could not prepare the review: ${errorMessage(err)}`);
  }
}

function priorDigest(prId: string, exceptRound: string): string {
  const rounds = listRounds(prId).filter((r) => r.id !== exceptRound);
  const findings = listFindings(prId).filter((f) => f.roundId !== exceptRound);
  if (!rounds.length) return "";
  const byRound = rounds.map((r) => {
    const posted = new Set(
      (r.draft?.comments ?? []).map((c) => c.findingOrdinal).filter((n): n is number => n != null),
    );
    const fs = findings
      .filter((f) => f.roundId === r.id)
      .map(
        (f) =>
          `  - #${f.ordinal} [${f.severity}] ${f.title}${f.path ? ` (${f.path}${f.line ? `:${f.line}` : ""})` : ""}${r.postedUrl ? (posted.has(f.ordinal) ? " - posted" : " - not posted") : ""}`,
      );
    return `- Round ${r.roundNo} (${r.kind}, ${r.headSha?.slice(0, 7) ?? "?"}): ${r.postedUrl ? `posted as ${r.postedVerdict} ${r.postedUrl}` : `not posted (${r.status})`}\n${fs.join("\n")}`;
  });
  return byRound.join("\n");
}

function kickoff(ctx: {
  pr: ReturnType<typeof getPrRow>;
  details: Awaited<ReturnType<typeof prDetails>>;
  round: ReviewRound;
  kind: ReviewRound["kind"];
  incremental: string;
  /** Instructions for reviewing with superpowers, or empty. */
  method: string;
}): string {
  const { pr, details, round } = ctx;
  const head = `PR ${pr.url}: "${details.title}" by @${details.author.login}
\`${details.headRefName}\` -> \`${details.baseRefName}\`, ${details.changedFiles} files, +${details.additions} -${details.deletions}. The checkout is at the PR head (${round.headSha?.slice(0, 7)}).

## PR description
${truncate(details.body?.trim() || "(empty)", 8000)}

## Annotated diff
Read ${diffPath(pr.id, round.roundNo)} first. Inline comments must use its labels (R<n> = RIGHT side, L<n> = LEFT side).

## Discussion
Reviews, review threads and comments so far are in ${discussionPath(pr.id, round.roundNo)}. You have no GitHub or network access; everything you need is in the checkout and these files.${ctx.method ? `\n\n${ctx.method}` : ""}`;

  if (ctx.kind !== "incremental") {
    return `Review this pull request.\n\n${head}\n\nWhen you are done, call report_findings.`;
  }
  return `New review round ${round.roundNo} for this PR. The user posted (or closed) the previous round; the author may have pushed changes and replied.

${head}

## Previous rounds
${priorDigest(pr.id, round.id)}

${ctx.incremental ? `## Changes since the last reviewed commit\nRead ${ctx.incremental} for what changed since ${pr.last_reviewed_sha?.slice(0, 7)}.` : "No new commits since the last reviewed commit."}
Check the discussion file for the author's replies to earlier comments.

Focus on what changed and whether earlier findings were addressed. Do not repeat findings that were already posted unless they are still unaddressed (say so). Then call report_findings with this round's findings only.`;
}

function startRound(prId: string, kind: ReviewRound["kind"], superpowers?: boolean): ReviewRound {
  const pr = getPrRow(prId);
  if (pr.role !== "review") throw new BadRequest("Not a review PR.");
  const latest = latestRound(prId);
  if (latest && ACTIVE.includes(latest.status))
    throw new BadRequest(`A review round is already ${latest.status}.`);
  const thread = reviewThread(prId);
  cancelPendingInteractions(thread);
  if (kind === "fresh" && pr.review_session_id) {
    supervisor.close(pr.review_session_id);
    updatePr(prId, { review_session_id: null });
  }
  const id = newId();
  const roundNo = (latest?.roundNo ?? 0) + 1;
  const wanted = superpowers ?? getSettings().superpowersReviews;
  const method: ReviewRound["method"] = wanted && findReviewSkill() ? "superpowers" : "standard";
  db.prepare(
    "INSERT INTO review_rounds (id, pr_id, round_no, kind, method, status, created_at) VALUES (?, ?, ?, ?, ?, 'preparing', ?)",
  ).run(id, prId, roundNo, kind, method, now());
  if (wanted && method === "standard")
    notice(thread, "warn", "The superpowers plugin is not installed, so this is a standard review.");
  publishReview(prId);
  const round = getRound(id);
  void prepareRound(prId, round, kind, latest);
  return round;
}

/** The "Start review" button. Retries a failed first round. */
export function startReview(prId: string, superpowers?: boolean): ReviewRound {
  const latest = latestRound(prId);
  if (!latest) return startRound(prId, "initial", superpowers);
  if (["failed", "interrupted", "cancelled"].includes(latest.status))
    return startRound(prId, latest.kind, superpowers ?? latest.method === "superpowers");
  throw new BadRequest("This PR already has a review. Use New round.");
}

export function newRound(prId: string, fresh: boolean, superpowers?: boolean): ReviewRound {
  const pr = getPrRow(prId);
  const kind = fresh || !pr.review_session_id ? (latestRound(prId) ? "fresh" : "initial") : "incremental";
  return startRound(prId, kind, superpowers);
}

export function sendReviewMessage(prId: string, text: string) {
  const pr = getPrRow(prId);
  const round = currentRound(prId);
  if (!pr.review_session_id) throw new BadRequest("Start a review first.");
  if (round.status === "posting") throw new BadRequest("The review is being posted.");
  if (
    ["findings_ready", "awaiting_confirm", "posted", "failed", "interrupted", "cancelled"].includes(
      round.status,
    )
  ) {
    updateRound(round.id, { status: round.status === "posted" ? "posted" : "chatting" });
  }
  supervisor.send(pr.review_session_id, text, { source: "user" });
}

export async function stopReview(prId: string) {
  const pr = getPrRow(prId);
  if (pr.review_session_id) await supervisor.stop(pr.review_session_id);
  const round = latestRound(prId);
  if (round && (round.status === "preparing" || round.status === "reviewing"))
    updateRound(round.id, { status: "interrupted" });
}

export function dismissReview(prId: string) {
  const pr = getPrRow(prId);
  if (pr.review_session_id) supervisor.close(pr.review_session_id);
  cancelPendingInteractions(reviewThread(prId));
  updatePr(prId, { dismissed_at: now() });
  publishReview(prId);
}

export async function addReview(workspaceId: string, ref: string): Promise<string> {
  return addReviewPr(getWorkspace(workspaceId), ref);
}

export function getReviewDetail(prId: string): ReviewDetail {
  return { pr: getReview(prId), rounds: listRounds(prId), findings: listFindings(prId) as Finding[] };
}

// ---------- turn handling ----------

const nudged = new Set<string>();

agentEvents.on("turn_end", (session: SessionRow, result: SDKResultMessage) => {
  if (session.role !== "review") return;
  const prId = prIdOf(session);
  const pr = getPrRow(prId);
  if (pr.review_session_id !== session.id) return;
  const round = latestRound(prId);
  if (!round || round.sessionId !== session.id) {
    publishReview(prId);
    return;
  }
  if (result.is_error) {
    const aborted = ["aborted_streaming", "aborted_tools"].includes((result as any).terminal_reason);
    if (round.status === "reviewing") {
      updateRound(
        round.id,
        aborted
          ? { status: "interrupted" }
          : { status: "failed", error: ("errors" in result ? result.errors[0] : null) ?? result.subtype },
      );
    }
    return;
  }
  if (round.status === "reviewing") {
    if (!nudged.has(round.id)) {
      nudged.add(round.id);
      supervisor.send(
        session.id,
        "Finish the review and call report_findings with your findings (an empty list is fine if there are none).",
        {
          source: "factory",
        },
      );
      return;
    }
    updateRound(round.id, { status: "chatting", error: "The reviewer ended without reporting findings" });
  }
  publishReview(prId);
});

agentEvents.on("interaction", (thread, kind, summary) => {
  if (!thread.startsWith("review:") || kind === "review_post") return;
  const pr = getPrRow(thread.slice("review:".length));
  notify(`Review #${pr.number} needs you`, summary, threadPath(thread));
});

/** After a restart, rounds that were mid-review are marked interrupted; the user restarts them. */
export function recoverReviews() {
  const rows = db
    .prepare("SELECT id FROM review_rounds WHERE status IN ('preparing','reviewing','posting')")
    .all() as { id: string }[];
  for (const { id } of rows) {
    const r = getRound(id);
    updateRound(
      id,
      r.status === "posting"
        ? {
            status: "awaiting_confirm",
            error: "The factory restarted while posting; check GitHub before posting again",
          }
        : { status: "interrupted" },
    );
  }
}
