import { describe, expect, it } from "vitest";
import type { PrSnapshot } from "../src/github/api";
import { reviewersOf } from "../src/github/reviewers";

const user = (login: string) => ({ __typename: "User", login });

function snap(
  latest: { state: string; author: { __typename: string; login: string } | null }[],
  requested: { __typename: string; login?: string }[],
): PrSnapshot {
  return {
    latestReviews: { nodes: latest },
    reviewRequests: { nodes: requested.map((r) => ({ requestedReviewer: r })) },
  } as PrSnapshot;
}

describe("reviewersOf", () => {
  it("lists people with reviews or open requests, without bots or the viewer", () => {
    const list = reviewersOf(
      snap(
        [
          { state: "CHANGES_REQUESTED", author: user("kenny") },
          { state: "APPROVED", author: user("ali") },
          { state: "COMMENTED", author: { __typename: "Bot", login: "coderabbitai" } },
          { state: "COMMENTED", author: user("david") },
          { state: "COMMENTED", author: null },
        ],
        [user("Kenny"), user("maya"), { __typename: "Team" }],
      ),
      "David",
    );
    expect(list).toEqual([
      { login: "ali", state: "APPROVED", requested: false },
      { login: "kenny", state: "CHANGES_REQUESTED", requested: true },
      { login: "maya", state: null, requested: true },
    ]);
  });
});
