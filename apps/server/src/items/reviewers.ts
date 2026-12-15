import { type PermissionResult, tool } from "@anthropic-ai/claude-agent-sdk";
import type { PrReviewer } from "@sf/shared";
import { z } from "zod";
import { getHealth } from "../agents/limits";
import { db } from "../db";
import { requestReviewers } from "../github/api";
import { pollItemPrSoon } from "../github/poller";
import {
  BadRequest,
  getPrRow,
  getSettings,
  getWorkspace,
  type ItemRow,
  itemThread,
  notice,
  publishItem,
  updatePr,
} from "../store";
import { errorMessage, parseJson } from "../util";

const same = (a: string, b: string | null | undefined) => !!b && a.toLowerCase() === b.toLowerCase();

/** Asks these people to review the item's PR again (or for the first time). */
export async function requestReview(item: ItemRow, logins: string[]): Promise<string[]> {
  if (!item.pr_id) throw new BadRequest("This item has no PR yet.");
  const pr = getPrRow(item.pr_id);
  if (pr.state !== "OPEN") throw new BadRequest(`The PR is ${pr.state.toLowerCase()}.`);
  const me = getHealth().gh.login;
  const wanted = logins.filter((l, i) => !same(l, me) && logins.findIndex((o) => same(o, l)) === i);
  if (wanted.length === 0) throw new BadRequest("You can't request a review from yourself.");

  const ws = getWorkspace(pr.workspace_id);
  await requestReviewers({ owner: ws.ghOwner, name: ws.ghRepo }, pr.number, wanted);

  // Show the request right away; the next poll brings the authoritative list.
  const reviewers = parseJson<PrReviewer[]>(pr.reviewers_json, []);
  const next = [
    ...reviewers.map((r) => (wanted.some((l) => same(l, r.login)) ? { ...r, requested: true } : r)),
    ...wanted
      .filter((l) => !reviewers.some((r) => same(l, r.login)))
      .map((login) => ({ login, state: null, requested: true })),
  ];
  updatePr(pr.id, { reviewers_json: JSON.stringify(next) });
  publishItem(item.id);
  pollItemPrSoon(pr.id);
  notice(itemThread(item.id), "info", `Requested a review from ${wanted.map((l) => `@${l}`).join(", ")}`);
  return wanted;
}

/**
 * After a refinement batch, re-requests review from the people whose feedback was addressed, unless they
 * already approved or still have a request open.
 */
export async function rerequestAfterBatch(item: ItemRow, batchId: string) {
  if (!getSettings().rerequestReviews || !item.pr_id) return;
  const me = getHealth().gh.login;
  const reviewers = parseJson<PrReviewer[]>(getPrRow(item.pr_id).reviewers_json, []);
  const authors = (
    db
      .prepare(
        "SELECT DISTINCT author FROM gh_feedback WHERE batch_id = ? AND state = 'addressed' AND author_type = 'human' AND author IS NOT NULL",
      )
      .all(batchId) as { author: string }[]
  ).map((r) => r.author);
  const logins = authors.filter((login) => {
    if (same(login, me)) return false;
    const r = reviewers.find((x) => same(login, x.login));
    return !r || (r.state !== "APPROVED" && !r.requested);
  });
  if (logins.length === 0) return;
  try {
    await requestReview(item, logins);
  } catch (err) {
    notice(
      itemThread(item.id),
      "warn",
      `Couldn't re-request a review from ${logins.map((l) => `@${l}`).join(", ")}`,
      errorMessage(err),
    );
  }
}

/** People who already took part in the PR: its reviewers and the humans whose feedback the factory saw. */
function knownPeople(item: ItemRow): string[] {
  if (!item.pr_id) return [];
  const reviewers = parseJson<PrReviewer[]>(getPrRow(item.pr_id).reviewers_json, []).map((r) => r.login);
  const authors = (
    db
      .prepare(
        "SELECT DISTINCT author FROM gh_feedback WHERE pr_id = ? AND author_type = 'human' AND author IS NOT NULL",
      )
      .all(item.pr_id) as { author: string }[]
  ).map((r) => r.author);
  return [...reviewers, ...authors];
}

export const REQUEST_REVIEW_TOOL = "mcp__factory__request_review";

/** Requests from people already on the PR go through; anyone else becomes an approval card for the user. */
export function requestReviewPolicy(
  item: ItemRow | null,
  input: Record<string, unknown>,
): PermissionResult | null {
  if (!item) return null;
  const logins = Array.isArray(input.reviewers) ? input.reviewers.map(String) : [];
  const known = knownPeople(item);
  if (logins.length === 0 || !logins.every((l) => known.some((k) => same(l, k)))) return null;
  return { behavior: "allow", updatedInput: input };
}

const text = (t: string, isError = false) => ({
  content: [{ type: "text" as const, text: t }],
  ...(isError ? { isError } : {}),
});

export function requestReviewTool(itemOf: () => ItemRow | null) {
  return tool(
    "request_review",
    "Ask people to review this item's PR again (or for the first time). Only when the user asks; after a feedback batch the factory re-requests reviews by itself.",
    {
      reviewers: z.array(z.string().min(1)).min(1).describe("GitHub logins, without the @"),
    },
    async ({ reviewers }) => {
      const item = itemOf();
      if (!item) return text("Error: this session has no item.", true);
      try {
        const asked = await requestReview(item, reviewers);
        return text(`Requested a review from ${asked.map((l) => `@${l}`).join(", ")}.`);
      } catch (err) {
        return text(`Error: ${errorMessage(err)}`, true);
      }
    },
  );
}
