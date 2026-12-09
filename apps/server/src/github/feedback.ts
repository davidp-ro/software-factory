import { createHash } from "node:crypto";
import type { Settings } from "@sf/shared";
import type { PrSnapshot, SnapshotContext } from "./api";

export const FACTORY_MARKER = "<!-- software-factory";
export const marker = (itemId: string) => `\n\n<!-- software-factory:item=${itemId} -->`;

export type FeedbackKind = "thread_comment" | "review" | "issue_comment" | "check" | "merge_conflict";

export interface FeedbackCandidate {
  kind: FeedbackKind;
  nodeId: string;
  threadId: string | null;
  author: string | null;
  authorType: "human" | "bot" | "system";
  association: string | null;
  path: string | null;
  line: number | null;
  body: string;
  url: string | null;
  createdAt: string | null;
  extra: Record<string, unknown> | null;
  /** null = actionable; otherwise why it is ignored. */
  ignoreReason: string | null;
}

export interface CheckSummary {
  pending: boolean;
  failing: {
    nodeId: string;
    name: string;
    url: string | null;
    runId: number | null;
    description: string | null;
  }[];
  state: string | null;
}

export const hashBody = (body: string) => createHash("sha256").update(body.trim()).digest("hex").slice(0, 16);

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

function isBot(author: { __typename: string; login: string } | null): boolean {
  if (!author) return false;
  return author.__typename === "Bot" || author.login.endsWith("[bot]");
}

function botLogin(login: string) {
  return login.endsWith("[bot]") ? login : `${login}[bot]`;
}

export function authorIgnoreReason(
  kind: FeedbackKind,
  author: { __typename: string; login: string } | null,
  association: string | null,
  bots: Settings["bots"],
): string | null {
  if (!author) return "deleted author";
  if (isBot(author)) {
    const login = botLogin(author.login);
    if (bots.ignored.includes(login)) return "ignored bot";
    if (bots.actionable.includes(login)) return null;
    // Unknown bots: inline review comments are review feedback, top-level comments are usually status noise.
    return kind === "thread_comment" ? null : "unlisted bot";
  }
  if (!association || !TRUSTED_ASSOCIATIONS.has(association)) return "author is not a repository member";
  return null;
}

export function summarizeChecks(contexts: SnapshotContext[], rollupState: string | null): CheckSummary {
  let pending = false;
  const failing: CheckSummary["failing"] = [];
  for (const c of contexts) {
    if (c.__typename === "CheckRun") {
      if (c.status !== "COMPLETED") {
        pending = true;
        continue;
      }
      if (["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED"].includes(c.conclusion ?? "")) {
        failing.push({
          nodeId: c.id,
          name: c.name ?? "check",
          url: c.detailsUrl ?? null,
          runId: c.checkSuite?.workflowRun?.databaseId ?? null,
          description: c.conclusion ?? null,
        });
      }
    } else {
      if (c.state === "PENDING" || c.state === "EXPECTED") {
        pending = true;
        continue;
      }
      if (c.state === "FAILURE" || c.state === "ERROR") {
        failing.push({
          nodeId: c.id,
          name: c.context ?? "status",
          url: c.targetUrl ?? null,
          runId: null,
          description: c.description ?? null,
        });
      }
    }
  }
  return { pending, failing, state: rollupState };
}

/** Everything on the PR that could be feedback, excluding what the factory itself posted. */
export function extractFeedback(
  snap: PrSnapshot,
  ownNodeIds: Set<string>,
  bots: Settings["bots"],
): { candidates: FeedbackCandidate[]; checks: CheckSummary } {
  const out: FeedbackCandidate[] = [];
  const own = (id: string, body: string) => ownNodeIds.has(id) || body.includes(FACTORY_MARKER);

  for (const thread of snap.reviewThreads.nodes) {
    for (const c of thread.comments.nodes) {
      if (own(c.id, c.body)) continue;
      const reason = thread.isResolved
        ? "thread resolved"
        : authorIgnoreReason("thread_comment", c.author, c.authorAssociation, bots);
      out.push({
        kind: "thread_comment",
        nodeId: c.id,
        threadId: thread.id,
        author: c.author?.login ?? null,
        authorType: isBot(c.author) ? "bot" : "human",
        association: c.authorAssociation,
        path: thread.path,
        line: thread.line ?? thread.originalLine,
        body: c.body,
        url: c.url,
        createdAt: c.publishedAt ?? c.createdAt,
        extra: thread.isOutdated ? { outdated: true } : null,
        ignoreReason: reason,
      });
    }
  }

  for (const r of snap.reviews.nodes) {
    if (!r.body.trim() || r.state === "PENDING" || own(r.id, r.body)) continue;
    out.push({
      kind: "review",
      nodeId: r.id,
      threadId: null,
      author: r.author?.login ?? null,
      authorType: isBot(r.author) ? "bot" : "human",
      association: r.authorAssociation,
      path: null,
      line: null,
      body: r.body,
      url: r.url,
      createdAt: r.submittedAt,
      extra: { state: r.state },
      ignoreReason: authorIgnoreReason("review", r.author, r.authorAssociation, bots),
    });
  }

  for (const c of snap.comments.nodes) {
    if (own(c.id, c.body)) continue;
    out.push({
      kind: "issue_comment",
      nodeId: c.id,
      threadId: null,
      author: c.author?.login ?? null,
      authorType: isBot(c.author) ? "bot" : "human",
      association: c.authorAssociation,
      path: null,
      line: null,
      body: c.body,
      url: c.url,
      createdAt: c.publishedAt ?? c.createdAt,
      extra: null,
      ignoreReason: c.isMinimized
        ? "minimized"
        : authorIgnoreReason("issue_comment", c.author, c.authorAssociation, bots),
    });
  }

  const commit = snap.commits.nodes[0]?.commit;
  const checks = summarizeChecks(
    commit?.statusCheckRollup?.contexts.nodes ?? [],
    commit?.statusCheckRollup?.state ?? null,
  );
  if (!checks.pending) {
    for (const f of checks.failing) {
      out.push({
        kind: "check",
        nodeId: `${snap.headRefOid}:${f.name}`,
        threadId: null,
        author: null,
        authorType: "system",
        association: null,
        path: null,
        line: null,
        body: `Check "${f.name}" failed${f.description ? ` (${f.description})` : ""}`,
        url: f.url,
        createdAt: null,
        extra: { name: f.name, runId: f.runId },
        ignoreReason: null,
      });
    }
  }

  if (snap.mergeStateStatus === "DIRTY") {
    out.push({
      kind: "merge_conflict",
      nodeId: `${snap.headRefOid}:${snap.baseRefName}`,
      threadId: null,
      author: null,
      authorType: "system",
      association: null,
      path: null,
      line: null,
      body: `The branch has merge conflicts with ${snap.baseRefName}.`,
      url: snap.url,
      createdAt: null,
      extra: { base: snap.baseRefName },
      ignoreReason: null,
    });
  }

  return { candidates: out, checks };
}

export interface BatchEntry {
  ref: string;
  kind: FeedbackKind;
  author: string | null;
  authorType: string;
  association: string | null;
  threadId: string | null;
  path: string | null;
  line: number | null;
  body: string;
  url: string | null;
  extra: Record<string, unknown> | null;
}

/** The message the refinement agent receives for one batch. */
export function formatBatch(
  entries: BatchEntry[],
  ctx: { prUrl: string; base: string; branch: string },
): string {
  const lines = entries.map((e): string => {
    const who = e.author
      ? `@${e.author} (${e.authorType}${e.association ? `, ${e.association}` : ""})`
      : e.authorType;
    switch (e.kind) {
      case "thread_comment":
        return `### [${e.ref}] Review thread comment by ${who}
Thread: ${e.threadId} - ${e.path}${e.line ? `:${e.line}` : ""}${e.extra?.outdated ? " (outdated)" : ""}
${e.url ?? ""}
${quote(e.body)}`;
      case "review":
        return `### [${e.ref}] Review (${e.extra?.state ?? ""}) by ${who}
${e.url ?? ""}
${quote(e.body)}`;
      case "issue_comment":
        return `### [${e.ref}] PR comment by ${who}
${e.url ?? ""}
${quote(e.body)}`;
      case "check":
        return `### [${e.ref}] Failing check: ${e.extra?.name}
${e.body}${e.extra?.runId ? `\nLogs: \`gh run view ${e.extra.runId} --log-failed\`` : ""}${e.url ? `\n${e.url}` : ""}`;
      default: // merge_conflict
        return `### [${e.ref}] Merge conflict
${e.body} Merge \`origin/${ctx.base}\` into \`${ctx.branch}\` (do not rebase), resolve the conflicts, re-run checks and push.`;
    }
  });
  return `New feedback on ${ctx.prUrl} (${entries.length} item${entries.length === 1 ? "" : "s"}):

${lines.join("\n\n")}

Handle every entry: implement what is relevant, push, update the PR description with \`update_pr_description\` if it needs to change, reply to each review thread entry with \`pr_reply_thread\` (resolve the ones you fixed), then call \`pr_post_overview\` once with the outcome of each id (${entries.map((e) => e.ref).join(", ")}).`;
}

function quote(body: string) {
  return body
    .trim()
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
}
