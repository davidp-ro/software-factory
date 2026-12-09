import type { PrReviewer } from "@sf/shared";
import type { PrSnapshot } from "./api";

const STATES = new Set<PrReviewer["state"]>(["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED"]);

const isBot = (a: { __typename: string; login: string }) =>
  a.__typename === "Bot" || a.login.endsWith("[bot]");

/** The people reviewing a PR: everyone with a review or a pending request, minus bots and the viewer. */
export function reviewersOf(snap: PrSnapshot, viewer: string | null): PrReviewer[] {
  const me = viewer?.toLowerCase();
  const byLogin = new Map<string, PrReviewer>();
  for (const r of snap.latestReviews.nodes) {
    if (!r.author || isBot(r.author) || r.author.login.toLowerCase() === me) continue;
    const state = STATES.has(r.state as PrReviewer["state"]) ? (r.state as PrReviewer["state"]) : null;
    byLogin.set(r.author.login.toLowerCase(), { login: r.author.login, state, requested: false });
  }
  for (const n of snap.reviewRequests.nodes) {
    const login = n.requestedReviewer?.__typename === "User" ? n.requestedReviewer.login : undefined;
    if (!login || login.toLowerCase() === me) continue;
    const prior = byLogin.get(login.toLowerCase());
    byLogin.set(
      login.toLowerCase(),
      prior ? { ...prior, requested: true } : { login, state: null, requested: true },
    );
  }
  return [...byLogin.values()].sort((a, b) => a.login.localeCompare(b.login));
}
