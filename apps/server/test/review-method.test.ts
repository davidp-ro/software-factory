import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  skill: null as { plugin: string; dir: string } | null,
  roles: new Map<string, { options(session: unknown): any }>(),
  send: vi.fn(),
  close: vi.fn(),
  git: vi.fn(),
}));

vi.mock("../src/agents/supervisor", () => ({
  agentEvents: { on: vi.fn() },
  createSession: vi.fn((s: object) => s),
  registerRole: (role: string, def: { options(session: unknown): any }) => h.roles.set(role, def),
  supervisor: { send: h.send, close: h.close, isRunning: () => false },
}));
vi.mock("../src/agents/limits", () => ({ getHealth: () => ({ gh: { login: "me" } }) }));
vi.mock("../src/exec", () => ({ git: h.git }));
vi.mock("../src/github/poller", () => ({ addReviewPr: vi.fn() }));
vi.mock("../src/github/api", () => ({
  prFiles: async () => [],
  prDetails: async () => ({
    title: "Fix it",
    body: "Body",
    author: { login: "bob" },
    headRefName: "fix",
    baseRefName: "main",
    headRefOid: "head222",
    additions: 1,
    deletions: 1,
    changedFiles: 1,
  }),
  prSnapshot: async () => ({}),
}));
vi.mock("../src/reviews/discussion", () => ({ formatDiscussion: () => "" }));
vi.mock("../src/items/worktrees", () => ({
  ensureReviewWorktree: async () => ({ path: "/wt/review-pr-7", sha: "head222", ref: "r" }),
}));
vi.mock("../src/reviews/superpowers", async (original) => ({
  ...(await original<object>()),
  findReviewSkill: () => h.skill,
}));

const { db } = await import("../src/db");
const { getRound, latestRound, threadEvents, updateRound, updateSettings } = await import("../src/store");
const { newRound, startReview } = await import("../src/reviews/rounds");

const SKILL = { plugin: "superpowers@m", dir: "/plugins/sp/skills/requesting-code-review" };
const PR = "pr-1";

beforeEach(() => {
  vi.clearAllMocks();
  h.skill = SKILL;
  h.git.mockImplementation(async (_cwd: string, args: string[]) =>
    args[0] === "merge-base" ? "base111" : "",
  );
  updateSettings({ superpowersReviews: true });
  for (const t of ["events", "review_rounds", "prs", "workspaces"]) db.prepare(`DELETE FROM ${t}`).run();
  db.prepare(
    "INSERT INTO workspaces (id, name, repo_path, gh_owner, gh_repo, default_base, created_at) VALUES ('ws', 'W', '/repo', 'o', 'r', 'main', '')",
  ).run();
  db.prepare(
    "INSERT INTO prs (id, workspace_id, role, number, url, title, source, created_at, updated_at) VALUES (?, 'ws', 'review', 7, 'https://x/7', 'T', 'user', '', '')",
  ).run(PR);
});

/** Waits for the round's kickoff message and returns it. */
async function kickoff(n = 1): Promise<string> {
  await vi.waitFor(() => expect(h.send).toHaveBeenCalledTimes(n));
  return h.send.mock.calls[n - 1]![1];
}
const notices = () =>
  threadEvents(`review:${PR}`, null, 50)
    .events.filter((e) => e.kind === "notice")
    .map((e) => (e.payload as { text: string }).text);
const sessionOptions = () =>
  h.roles.get("review")!.options({ id: "s", thread: `review:${PR}`, cwd: "/wt/review-pr-7" });

describe("choosing the review method", () => {
  it("follows the setting", async () => {
    expect(startReview(PR).method).toBe("superpowers");
    await kickoff();
  });

  it("lets a round go against the setting", async () => {
    expect(startReview(PR, false).method).toBe("standard");
    expect(await kickoff()).not.toContain("superpowers");
  });

  it("falls back to a standard review and says so when the plugin is not installed", async () => {
    h.skill = null;
    expect(startReview(PR).method).toBe("standard");
    expect(await kickoff()).not.toContain("superpowers");
    expect(notices().join()).toContain("superpowers plugin is not installed");
  });

  it("keeps the method of a failed round when it is retried", async () => {
    const first = startReview(PR, false);
    await kickoff();
    updateRound(first.id, { status: "failed" });
    expect(startReview(PR).method).toBe("standard");
    await kickoff(2);
  });
});

describe("a superpowers round", () => {
  it("reviews from the merge base to the PR head", async () => {
    startReview(PR);
    const text = await kickoff();
    expect(text).toContain("BASE_SHA: base111");
    expect(text).toContain("HEAD_SHA: head222");
  });

  it("still starts when the base branch cannot be fetched", async () => {
    h.git.mockRejectedValue(new Error("no such ref"));
    startReview(PR);
    expect(await kickoff()).toContain("BASE_SHA: not available");
  });

  it("uses the base branch it already has when another review is fetching it", async () => {
    h.git.mockImplementation(async (_cwd: string, args: string[]) => {
      if (args[0] === "fetch") throw new Error("cannot lock ref");
      return args[0] === "merge-base" ? "base111" : "";
    });
    startReview(PR);
    expect(await kickoff()).toContain("BASE_SHA: base111");
  });

  it("starts an incremental round at the last reviewed commit", async () => {
    const first = startReview(PR);
    await kickoff();
    updateRound(first.id, { status: "posted" });
    db.prepare("UPDATE prs SET last_reviewed_sha = 'old000' WHERE id = ?").run(PR);
    newRound(PR, false);
    expect(await kickoff(2)).toContain("BASE_SHA: old000");
  });

  it("loads only the review skill, inside the read-only sandbox", async () => {
    startReview(PR);
    await kickoff();
    const o = sessionOptions();
    expect(o.settings.enabledPlugins).toEqual({ "superpowers@m": true });
    expect(o.skills).toEqual(["superpowers:requesting-code-review"]);
    expect(o.settings.permissions).toEqual({
      blockReadsOutsideWorkingDirectories: true,
      blockReadsExemptPaths: [SKILL.dir],
    });
    expect(o.sandbox.filesystem.allowRead).toContain(SKILL.dir);
    expect(o.sandbox.network.allowedDomains).toEqual([]);
    expect(o.sandbox.filesystem.denyWrite).toContain("/wt/review-pr-7");
  });
});

describe("every review session", () => {
  it("runs subagents in the foreground, so the turn only ends once they are done", async () => {
    startReview(PR);
    await kickoff();
    expect(sessionOptions().env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe("1");
  });

  it("starts every command in the checkout, where the policy expects it", async () => {
    startReview(PR);
    await kickoff();
    expect(sessionOptions().env.CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR).toBe("1");
  });

  it("has one tool for reporting findings: the factory's", async () => {
    startReview(PR);
    await kickoff();
    expect(sessionOptions().disallowedTools).toContain("ReportFindings");
  });
});

describe("a standard round", () => {
  it("opens nothing outside the checkout", async () => {
    startReview(PR, false);
    await kickoff();
    const o = sessionOptions();
    expect(o.skills).toBeUndefined();
    expect(o.settings.enabledPlugins).toBeUndefined();
    expect(o.settings.permissions).toEqual({ blockReadsOutsideWorkingDirectories: true });
    expect(o.sandbox.filesystem.allowRead).not.toContain(SKILL.dir);
  });
});

describe("switching method on the same session", () => {
  async function nextRound(from: boolean, to: boolean) {
    const first = startReview(PR, from);
    await kickoff();
    const sessionId = getRound(first.id).sessionId;
    updateRound(first.id, { status: "posted" });
    h.close.mockClear();
    newRound(PR, false, to);
    await kickoff(2);
    expect(latestRound(PR)!.sessionId).toBe(sessionId);
    return sessionId;
  }

  it("restarts the process, since plugins only load when it starts", async () => {
    const sessionId = await nextRound(false, true);
    expect(h.close).toHaveBeenCalledWith(sessionId);
  });

  it("leaves the process alone when the method stays the same", async () => {
    await nextRound(true, true);
    expect(h.close).not.toHaveBeenCalled();
  });
});
