import { findingsRound } from "@sf/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/agents/supervisor", () => ({
  agentEvents: { on: vi.fn() },
  createSession: vi.fn(),
  registerRole: vi.fn(),
  supervisor: { send: vi.fn(), close: vi.fn(), isRunning: () => false },
}));
vi.mock("../src/agents/limits", () => ({ getHealth: () => ({ gh: { login: "me" } }) }));
vi.mock("../src/github/poller", () => ({ addReviewPr: vi.fn() }));
vi.mock("../src/notify", async (original) => ({ ...(await original<object>()), notify: vi.fn() }));

const { db } = await import("../src/db");
const { getReview, listFindings } = await import("../src/store");
const { recordFindings } = await import("../src/reviews/rounds");

const PR = "pr-1";
const finding = (title: string) => ({
  severity: "major" as const,
  title,
  body: "Why it matters",
  path: "a.ts",
  side: "RIGHT" as const,
  startLine: null,
  line: 3,
  quotedCode: null,
  suggestion: null,
});
const report = (...titles: string[]) =>
  recordFindings(PR, {
    summary: "Fine overall",
    suggestedVerdict: "COMMENT",
    findings: titles.map(finding),
  });
const round = (id: string, no: number) =>
  db
    .prepare(
      "INSERT INTO review_rounds (id, pr_id, round_no, kind, status, head_sha, created_at) VALUES (?, ?, ?, 'initial', 'reviewing', 'head', '')",
    )
    .run(id, PR, no);

beforeEach(() => {
  for (const t of ["findings", "sessions", "review_rounds", "prs", "workspaces"])
    db.prepare(`DELETE FROM ${t}`).run();
  db.prepare(
    "INSERT INTO workspaces (id, name, repo_path, gh_owner, gh_repo, default_base, created_at) VALUES ('ws', 'W', '/repo', 'o', 'r', 'main', '')",
  ).run();
  db.prepare(
    "INSERT INTO prs (id, workspace_id, role, number, url, title, source, created_at, updated_at) VALUES (?, 'ws', 'review', 7, 'https://x/7', 'T', 'user', '', '')",
  ).run(PR);
  round("round-1", 1);
});

describe("reporting findings", () => {
  it("names the round in the result, so the thread can show the findings there", () => {
    expect(findingsRound(report("One", "Two"))).toBe("round-1");
    expect(listFindings(PR).map((f) => f.title)).toEqual(["One", "Two"]);
  });

  it("keeps numbering across rounds", () => {
    report("One", "Two");
    round("round-2", 2);
    expect(report("Three")).toContain("#3 Three");
  });

  it("replaces the round's findings when it reports again", () => {
    report("One", "Two");
    report("Only");
    expect(listFindings(PR).map((f) => [f.ordinal, f.title])).toEqual([[1, "Only"]]);
  });
});

describe("reading the round from a result", () => {
  it("finds nothing in results from before rounds were named", () => {
    expect(findingsRound("Recorded 2 findings:\n#1 One\n#2 Two")).toBeNull();
  });

  it("is not fooled by a finding that quotes the line", () => {
    expect(findingsRound("Recorded 1 findings:\n#1 Findings of round abc:")).toBeNull();
  });
});

describe("a review's checkout", () => {
  it("is unknown until a round has prepared it", () => {
    expect(getReview(PR).worktreePath).toBeNull();
  });

  it("is where its session runs", () => {
    db.prepare(
      "INSERT INTO sessions (id, thread, role, cwd, permission_mode, created_at, last_activity_at) VALUES ('s', 'review:pr-1', 'review', '/wt/review-pr-7', 'default', '', '')",
    ).run();
    db.prepare("UPDATE prs SET review_session_id = 's' WHERE id = ?").run(PR);
    expect(getReview(PR).worktreePath).toBe("/wt/review-pr-7");
  });
});
