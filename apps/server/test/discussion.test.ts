import { describe, expect, it } from "vitest";
import type { PrSnapshot } from "../src/github/api";
import { formatDiscussion } from "../src/reviews/discussion";

const author = (login: string) => ({ __typename: "User", login });
const c = (id: string, login: string, body: string) =>
  ({
    id,
    body,
    author: author(login),
    authorAssociation: "MEMBER",
    url: "",
    createdAt: "2026-12-01T10:00:00Z",
    publishedAt: null,
    lastEditedAt: null,
  }) as any;

describe("formatDiscussion", () => {
  it("renders reviews, threads and comments", () => {
    const text = formatDiscussion({
      url: "https://github.com/o/r/pull/7",
      reviews: {
        nodes: [
          {
            id: "R1",
            state: "CHANGES_REQUESTED",
            body: "Needs tests",
            submittedAt: "2026-12-01T11:00:00Z",
            url: "",
            authorAssociation: "MEMBER",
            author: author("david"),
          },
          {
            id: "R2",
            state: "PENDING",
            body: "draft",
            submittedAt: null,
            url: "",
            authorAssociation: "MEMBER",
            author: author("david"),
          },
        ],
      },
      reviewThreads: {
        nodes: [
          {
            id: "T1",
            isResolved: true,
            isOutdated: false,
            path: "src/a.ts",
            line: 4,
            originalLine: 4,
            comments: { nodes: [c("C1", "david", "rename"), c("C2", "ana", "done")] },
          },
        ],
      },
      comments: {
        nodes: [
          { ...c("I1", "ana", "ready again"), isMinimized: false },
          { ...c("I2", "spam", "x"), isMinimized: true },
        ],
      },
    } as unknown as PrSnapshot);
    expect(text).toContain("### @david - CHANGES_REQUESTED (2026-12-01 11:00)\n> Needs tests");
    expect(text).not.toContain("draft");
    expect(text).toContain("### src/a.ts:4 (resolved)");
    expect(text).toContain("**@ana** (2026-12-01 10:00):\n> done");
    expect(text).toContain("> ready again");
    expect(text).not.toContain("spam");
  });

  it("says when there is nothing yet", () => {
    const empty = {
      url: "u",
      reviews: { nodes: [] },
      reviewThreads: { nodes: [] },
      comments: { nodes: [] },
    } as unknown as PrSnapshot;
    expect(formatDiscussion(empty)).toContain("(no reviews or comments yet)");
  });
});
