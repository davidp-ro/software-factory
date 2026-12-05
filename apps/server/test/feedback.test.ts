import { describe, expect, it } from "vitest";
import type { PrSnapshot } from "../src/github/api";
import {
  authorIgnoreReason,
  extractFeedback,
  FACTORY_MARKER,
  formatBatch,
  summarizeChecks,
} from "../src/github/feedback";

const bots = { actionable: ["coderabbitai[bot]"], ignored: ["github-actions[bot]"] };
const human = (login: string) => ({ __typename: "User", login });
const bot = (login: string) => ({ __typename: "Bot", login });

function snapshot(over: Partial<PrSnapshot> = {}): PrSnapshot {
  return {
    id: "PR_1",
    number: 7,
    url: "https://github.com/o/r/pull/7",
    title: "t",
    state: "OPEN",
    isDraft: false,
    merged: false,
    headRefName: "feat",
    headRefOid: "sha1",
    baseRefName: "main",
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    reviewDecision: null,
    reviewThreads: { nodes: [] },
    reviews: { nodes: [] },
    comments: { nodes: [] },
    commits: { nodes: [] },
    ...over,
  } as PrSnapshot;
}

const comment = (
  id: string,
  author: { __typename: string; login: string } | null,
  body: string,
  association = "MEMBER",
) =>
  ({
    id,
    body,
    author,
    authorAssociation: association,
    url: `u/${id}`,
    createdAt: "2026-01-01",
    publishedAt: "2026-01-01",
  }) as any;

describe("authorIgnoreReason", () => {
  it("trusts members and listed bots", () => {
    expect(authorIgnoreReason("issue_comment", human("a"), "MEMBER", bots)).toBeNull();
    expect(authorIgnoreReason("issue_comment", bot("coderabbitai"), "NONE", bots)).toBeNull();
  });
  it("ignores outsiders, ignored bots and unlisted bots outside threads", () => {
    expect(authorIgnoreReason("issue_comment", human("x"), "CONTRIBUTOR", bots)).toMatch(
      /not a repository member/,
    );
    expect(authorIgnoreReason("issue_comment", bot("github-actions"), null, bots)).toBe("ignored bot");
    expect(authorIgnoreReason("issue_comment", bot("random"), null, bots)).toBe("unlisted bot");
    expect(authorIgnoreReason("thread_comment", bot("random"), null, bots)).toBeNull();
    expect(authorIgnoreReason("review", null, null, bots)).toBe("deleted author");
  });
});

describe("extractFeedback", () => {
  it("skips the factory's own comments by node id and marker", () => {
    const snap = snapshot({
      comments: {
        nodes: [
          { ...comment("C1", human("david"), "please fix"), isMinimized: false },
          { ...comment("C2", human("david"), "posted by us"), isMinimized: false },
          { ...comment("C3", human("david"), `done ${FACTORY_MARKER}:item=1 -->`), isMinimized: false },
        ],
      },
    });
    const { candidates } = extractFeedback(snap, new Set(["C2"]), bots);
    expect(candidates.map((c) => c.nodeId)).toEqual(["C1"]);
  });

  it("marks comments in resolved threads as ignored", () => {
    const snap = snapshot({
      reviewThreads: {
        nodes: [
          {
            id: "T1",
            isResolved: true,
            isOutdated: false,
            path: "a.ts",
            line: 3,
            originalLine: 3,
            comments: { nodes: [comment("RC1", human("a"), "x")] },
          },
          {
            id: "T2",
            isResolved: false,
            isOutdated: true,
            path: "b.ts",
            line: null,
            originalLine: 9,
            comments: { nodes: [comment("RC2", human("a"), "y")] },
          },
        ],
      } as any,
    });
    const { candidates } = extractFeedback(snap, new Set(), bots);
    expect(candidates[0]).toMatchObject({ nodeId: "RC1", ignoreReason: "thread resolved" });
    expect(candidates[1]).toMatchObject({
      nodeId: "RC2",
      ignoreReason: null,
      line: 9,
      threadId: "T2",
      extra: { outdated: true },
    });
  });

  it("reports failing checks only once nothing is pending, keyed by head sha", () => {
    const failing = {
      __typename: "CheckRun",
      id: "CR1",
      name: "test",
      status: "COMPLETED",
      conclusion: "FAILURE",
      detailsUrl: "d",
      checkSuite: { workflowRun: { databaseId: 42 } },
    };
    const pending = {
      __typename: "CheckRun",
      id: "CR2",
      name: "lint",
      status: "IN_PROGRESS",
      conclusion: null,
    };
    const withChecks = (nodes: any[]) =>
      snapshot({
        commits: {
          nodes: [{ commit: { oid: "sha1", statusCheckRollup: { state: "FAILURE", contexts: { nodes } } } }],
        },
      });

    expect(extractFeedback(withChecks([failing, pending]), new Set(), bots).candidates).toHaveLength(0);
    const { candidates, checks } = extractFeedback(withChecks([failing]), new Set(), bots);
    expect(checks.pending).toBe(false);
    expect(candidates[0]).toMatchObject({
      kind: "check",
      nodeId: "sha1:test",
      extra: { name: "test", runId: 42 },
    });
  });

  it("reports merge conflicts", () => {
    const { candidates } = extractFeedback(snapshot({ mergeStateStatus: "DIRTY" }), new Set(), bots);
    expect(candidates[0]).toMatchObject({ kind: "merge_conflict", nodeId: "sha1:main" });
  });
});

describe("summarizeChecks", () => {
  it("treats status contexts too", () => {
    const s = summarizeChecks(
      [
        {
          __typename: "StatusContext",
          id: "S1",
          context: "ci/x",
          state: "ERROR",
          targetUrl: null,
          description: "boom",
        } as any,
      ],
      "ERROR",
    );
    expect(s.failing[0]).toMatchObject({ name: "ci/x", description: "boom" });
  });
});

describe("formatBatch", () => {
  it("lists every entry with its ref and the closing instructions", () => {
    const text = formatBatch(
      [
        {
          ref: "F-1",
          kind: "thread_comment",
          author: "a",
          authorType: "human",
          association: "MEMBER",
          threadId: "PRRT_1",
          path: "a.ts",
          line: 3,
          body: "rename\nthis",
          url: "u",
          extra: null,
        },
        {
          ref: "F-2",
          kind: "check",
          author: null,
          authorType: "system",
          association: null,
          threadId: null,
          path: null,
          line: null,
          body: 'Check "test" failed',
          url: null,
          extra: { name: "test", runId: 42 },
        },
      ],
      { prUrl: "https://github.com/o/r/pull/7", base: "main", branch: "feat" },
    );
    expect(text).toContain("[F-1] Review thread comment by @a (human, MEMBER)");
    expect(text).toContain("Thread: PRRT_1 - a.ts:3");
    expect(text).toContain("> rename\n> this");
    expect(text).toContain("gh run view 42 --log-failed");
    expect(text).toContain("(F-1, F-2)");
  });
});
