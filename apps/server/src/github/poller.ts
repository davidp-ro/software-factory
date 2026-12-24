import type { Workspace } from "@sf/shared";
import { getHealth } from "../agents/limits";
import { supervisor } from "../agents/supervisor";
import { db } from "../db";
import { enqueueJob } from "../jobs";
import { notify, threadPath } from "../notify";
import { ingest, maybeDispatch } from "../refinement/watcher";
import {
  getItemRow,
  getPrRow,
  getSettings,
  type ItemRow,
  itemThread,
  kvGet,
  kvSet,
  listWorkspaces,
  notice,
  type PrRow,
  publishItem,
  publishReview,
  reviewThread,
  rowLabel,
  updateItem,
  updatePr,
} from "../store";
import { errorMessage, log, newId, now } from "../util";
import {
  getPr,
  type InboxPr,
  inboxEntries,
  prSnapshot,
  prsByNodeId,
  type RepoRef,
  reviewInbox,
  sameLogin,
} from "./api";
import { reviewersOf } from "./reviewers";

const repoOf = (ws: Workspace): RepoRef => ({ owner: ws.ghOwner, name: ws.ghRepo });

// ---------- review inbox ----------

function upsertReviewPr(
  ws: Workspace,
  pr: InboxPr,
  source: "user" | "team" | "manual",
): { id: string; requested: boolean } {
  const existing = db
    .prepare("SELECT * FROM prs WHERE workspace_id = ? AND number = ? AND role = 'review'")
    .get(ws.id, pr.number) as PrRow | undefined;
  const ts = now();
  const requestActive = source === "manual" ? (existing?.request_active ?? 0) : 1;
  if (!existing) {
    const id = newId();
    db.prepare(
      `INSERT INTO prs (id, workspace_id, role, node_id, number, url, title, author, source, request_active, head_ref, head_sha, base_ref, state, review_decision, is_draft, updated_at_gh, created_at, updated_at)
       VALUES (?, ?, 'review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      ws.id,
      pr.id,
      pr.number,
      pr.url,
      pr.title,
      pr.author?.login ?? null,
      source,
      requestActive,
      pr.headRefName,
      pr.headRefOid,
      pr.baseRefName,
      pr.state,
      pr.reviewDecision,
      pr.isDraft ? 1 : 0,
      pr.updatedAt,
      ts,
      ts,
    );
    publishReview(id);
    return { id, requested: requestActive === 1 };
  }
  const reRequested = existing.request_active === 0 && requestActive === 1;
  updatePr(existing.id, {
    node_id: pr.id,
    title: pr.title,
    url: pr.url,
    author: pr.author?.login ?? null,
    head_ref: pr.headRefName,
    head_sha: pr.headRefOid,
    base_ref: pr.baseRefName,
    state: pr.state,
    review_decision: pr.reviewDecision,
    is_draft: pr.isDraft ? 1 : 0,
    updated_at_gh: pr.updatedAt,
    request_active: requestActive,
    // A team request does not override a personal one.
    ...(source !== "manual" && existing.source !== "user" ? { source } : {}),
    ...(reRequested ? { dismissed_at: null } : {}),
  });
  publishReview(existing.id);
  return { id: existing.id, requested: reRequested };
}

async function pollInbox(ws: Workspace) {
  const repo = repoOf(ws);
  const inbox = await reviewInbox(repo, ws.reviewTeamSlug);
  const seededKey = `inbox_seeded:${ws.id}`;
  const seeded = kvGet(seededKey, false);
  const viewer = getHealth().gh.login;
  const seen = new Set<number>();
  for (const [pr, source] of inboxEntries(inbox, viewer)) {
    seen.add(pr.number);
    const { id, requested } = upsertReviewPr(ws, pr, source);
    if (requested && seeded) {
      notify(
        `Review requested: ${ws.ghRepo}#${pr.number}`,
        `${pr.title} (by ${pr.author?.login ?? "unknown"})`,
        threadPath(reviewThread(id)),
      );
    }
  }
  if (!seeded) kvSet(seededKey, true);

  const listed = db
    .prepare("SELECT * FROM prs WHERE workspace_id = ? AND role = 'review' AND dismissed_at IS NULL")
    .all(ws.id) as PrRow[];
  const isOwn = (r: PrRow) => r.source !== "manual" && sameLogin(r.author, viewer);

  // The user's own PRs that came in through a team request before they were filtered out.
  for (const row of listed.filter(isOwn)) {
    updatePr(row.id, { dismissed_at: now() });
    publishReview(row.id);
  }

  // Rows that left the inbox: the request was removed or fulfilled, or the PR closed.
  const stale = listed.filter((r) => r.state === "OPEN" && !seen.has(r.number) && !isOwn(r));
  for (const row of stale) if (row.request_active) updatePr(row.id, { request_active: 0 });
  const fresh = new Map<string, InboxPr>();
  try {
    const ids = stale.map((r) => r.node_id).filter((id): id is string => !!id);
    for (const pr of await prsByNodeId(ids)) fresh.set(pr.id, pr);
  } catch (err) {
    log.warn(`refresh of ${ws.ghRepo} review PRs failed`, errorMessage(err));
  }
  for (const row of stale) {
    let pr = row.node_id ? fresh.get(row.node_id) : undefined;
    if (!pr && !row.node_id) pr = await getPr(repo, row.number).catch(() => undefined);
    if (pr) {
      updatePr(row.id, {
        state: pr.state,
        review_decision: pr.reviewDecision,
        title: pr.title,
        head_sha: pr.headRefOid,
        head_ref: pr.headRefName,
        is_draft: pr.isDraft ? 1 : 0,
        updated_at_gh: pr.updatedAt,
      });
    }
    publishReview(row.id);
  }
}

/** Adds a PR to the review inbox by number or URL. */
export async function addReviewPr(ws: Workspace, ref: string): Promise<string> {
  const match = ref.trim().match(/(?:pull\/)?#?(\d+)\/?$/);
  if (!match) throw new Error(`Not a PR number or URL: ${ref}`);
  const urlRepo = ref.match(/github\.com\/([^/]+)\/([^/]+)\/pull\//);
  if (
    urlRepo &&
    (urlRepo[1]!.toLowerCase() !== ws.ghOwner.toLowerCase() ||
      urlRepo[2]!.toLowerCase() !== ws.ghRepo.toLowerCase())
  ) {
    throw new Error(`That PR belongs to ${urlRepo[1]}/${urlRepo[2]}, not ${ws.ghOwner}/${ws.ghRepo}`);
  }
  const pr = await getPr(repoOf(ws), Number(match[1]));
  const { id } = upsertReviewPr(ws, pr, "manual");
  // Added by hand, so the own-PR filter leaves it alone.
  const own = sameLogin(pr.author?.login, getHealth().gh.login);
  updatePr(id, { dismissed_at: null, ...(own ? { source: "manual" } : {}) });
  publishReview(id);
  return id;
}

// ---------- item PRs ----------

const inFlight = new Set<string>();

function nextPollDelaySec(item: ItemRow, pr: PrRow, checksPending: boolean): number {
  const p = getSettings().poll;
  const collecting = db
    .prepare("SELECT 1 FROM gh_batches WHERE pr_id = ? AND status = 'collecting' LIMIT 1")
    .get(pr.id);
  if (collecting || checksPending || ["running", "collecting"].includes(item.status)) return p.prHotSec;
  const last = Date.parse(pr.last_activity_at ?? pr.created_at);
  if (Date.now() - last < 2 * 3600_000) return p.prWarmSec;
  return p.prColdSec;
}

async function pollItemPr(prId: string) {
  if (inFlight.has(prId)) return;
  inFlight.add(prId);
  try {
    const pr = getPrRow(prId);
    const item = db.prepare("SELECT * FROM items WHERE pr_id = ? AND archived_at IS NULL").get(prId) as
      | ItemRow
      | undefined;
    if (!item) {
      updatePr(prId, { next_poll_at: null });
      return;
    }
    const ws = listWorkspaces().find((w) => w.id === pr.workspace_id)!;
    const snap = await prSnapshot(repoOf(ws), pr.number);
    const commit = snap.commits.nodes[0]?.commit;
    const headChanged = snap.headRefOid !== pr.head_sha;
    updatePr(prId, {
      node_id: snap.id,
      title: snap.title,
      url: snap.url,
      state: snap.state,
      is_draft: snap.isDraft ? 1 : 0,
      head_ref: snap.headRefName,
      head_sha: snap.headRefOid,
      base_ref: snap.baseRefName,
      merge_state: snap.mergeStateStatus,
      review_decision: snap.reviewDecision,
      reviewers_json: JSON.stringify(reviewersOf(snap, getHealth().gh.login)),
      checks_state: commit?.statusCheckRollup?.state ?? null,
      ...(headChanged ? { last_activity_at: now() } : {}),
    });

    if (snap.state !== "OPEN") {
      await onPrClosed(item, getPrRow(prId), snap.merged);
      return;
    }

    const fresh = getPrRow(prId);
    const { added, checks } = ingest(fresh, snap);
    if (added) updatePr(prId, { last_activity_at: now() });
    publishItem(item.id);
    await maybeDispatch(getItemRow(item.id), getPrRow(prId), { added, checks });
    const after = getItemRow(item.id);
    updatePr(prId, {
      next_poll_at: new Date(
        Date.now() + nextPollDelaySec(after, getPrRow(prId), checks.pending) * 1000,
      ).toISOString(),
    });
  } catch (err) {
    log.warn(`poll of PR ${prId} failed`, errorMessage(err));
    updatePr(prId, {
      next_poll_at: new Date(Date.now() + getSettings().poll.prColdSec * 1000).toISOString(),
    });
  } finally {
    inFlight.delete(prId);
  }
}

async function onPrClosed(item: ItemRow, pr: PrRow, merged: boolean) {
  updatePr(pr.id, { next_poll_at: null });
  if (item.refinement_session_id) supervisor.close(item.refinement_session_id);
  if (item.session_id) supervisor.close(item.session_id);
  db.prepare(
    "UPDATE gh_batches SET status = 'done', finished_at = ? WHERE pr_id = ? AND status != 'done'",
  ).run(now(), pr.id);
  const thread = itemThread(item.id);
  if (merged) {
    if (item.status === "done_merged") return;
    updateItem(item.id, { status: "done_merged", status_reason: null });
    notice(thread, "info", `PR merged: ${pr.url}`);
    notify(`${rowLabel(item)} merged`, pr.title, threadPath(thread));
    if (item.worktree_path) enqueueJob("worktree_cleanup", { itemId: item.id });
  } else {
    if (item.status === "closed_unmerged") return;
    updateItem(item.id, { status: "closed_unmerged", status_reason: "The PR was closed without merging" });
    notice(thread, "warn", `PR closed without merging: ${pr.url}`);
    notify(`${rowLabel(item)}: PR closed`, pr.title, threadPath(thread));
  }
}

/** Polls an item's PR on the next tick (after a turn, a push or a mode switch). */
export function pollItemPrSoon(prId: string) {
  updatePr(prId, { next_poll_at: now() });
  void tickItems();
}

let itemsBusy = false;
async function tickItems() {
  if (itemsBusy) return;
  itemsBusy = true;
  try {
    const due = db
      .prepare(
        `SELECT p.id FROM prs p JOIN items i ON i.pr_id = p.id
         WHERE p.role = 'item' AND p.state = 'OPEN' AND i.archived_at IS NULL AND p.next_poll_at IS NOT NULL AND p.next_poll_at <= ?
         ORDER BY p.next_poll_at LIMIT 10`,
      )
      .all(now()) as { id: string }[];
    await Promise.all(due.map((d) => pollItemPr(d.id)));
  } finally {
    itemsBusy = false;
  }
}

let inboxBusy = false;
async function tickInbox() {
  if (inboxBusy) return;
  inboxBusy = true;
  try {
    for (const ws of listWorkspaces()) {
      await pollInbox(ws).catch((err) => log.warn(`inbox poll for ${ws.name} failed`, errorMessage(err)));
    }
  } finally {
    inboxBusy = false;
  }
}

/** POST /api/poll: refresh everything now. */
export async function pollNow() {
  db.prepare(
    "UPDATE prs SET next_poll_at = ? WHERE role = 'item' AND state = 'OPEN' AND next_poll_at IS NOT NULL",
  ).run(now());
  await Promise.all([tickInbox(), tickItems()]);
}

export function startPoller() {
  // Open item PRs without a schedule (e.g. after a crash mid-poll) get one.
  db.prepare(
    "UPDATE prs SET next_poll_at = ? WHERE role = 'item' AND state = 'OPEN' AND next_poll_at IS NULL",
  ).run(now());
  setInterval(() => void tickItems(), 5_000).unref();
  let lastInbox = 0;
  setInterval(() => {
    if (Date.now() - lastInbox < getSettings().poll.inboxSec * 1000) return;
    lastInbox = Date.now();
    void tickInbox();
  }, 5_000).unref();
}
