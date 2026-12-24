import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  activeItems: new Map<string, string>(),
  rounds: new Map<string, { status: string } | null>(),
  createItem: vi.fn(),
  addReview: vi.fn(),
  startReview: vi.fn(),
}));

vi.mock("../src/agents/supervisor", () => ({
  agentEvents: { on: vi.fn() },
  createSession: vi.fn(),
  registerRole: vi.fn(),
  supervisor: {},
}));
vi.mock("../src/db", () => ({
  db: {
    prepare: () => ({
      get: (_ws: string, key: string) => {
        const id = h.activeItems.get(key);
        return id ? { id } : undefined;
      },
    }),
  },
}));
vi.mock("../src/items/lifecycle", () => ({
  createItem: h.createItem,
}));
vi.mock("../src/notify", () => ({ notify: vi.fn(), threadPath: vi.fn() }));
vi.mock("../src/reviews/rounds", () => ({ addReview: h.addReview, startReview: h.startReview }));
vi.mock("../src/store", () => ({ latestRound: (id: string) => h.rounds.get(id) ?? null }));
vi.mock("../src/workspaces", () => ({ onWorkspaceDelete: vi.fn() }));

const { startImplementation, startReviews } = await import("../src/chats/chats");
const { chatPolicy } = await import("../src/chats/policy");
const { inboxEntries, inboxQueries } = await import("../src/github/api");
const { isSafeBranchName } = await import("../src/items/worktrees");
const { parseLinearKey } = await import("../src/linear-key");

beforeEach(() => {
  h.activeItems.clear();
  h.rounds.clear();
  h.createItem.mockReset();
  h.addReview.mockReset();
  h.startReview.mockReset();
});

describe("startImplementation", () => {
  it("creates an item", () => {
    h.createItem.mockReturnValue("item-1");
    expect(startImplementation("ws", { linear: "ENG-12" })).toEqual({
      ref: "ENG-12",
      kind: "item",
      status: "started",
      id: "item-1",
      label: "ENG-12",
    });
    expect(h.createItem).toHaveBeenCalledWith({ workspaceId: "ws", linear: "ENG-12" });
  });

  it("points at the existing item instead of failing", () => {
    h.activeItems.set("ENG-12", "item-0");
    expect(startImplementation("ws", { linear: "https://linear.app/x/issue/ENG-12/foo" })).toMatchObject({
      status: "exists",
      id: "item-0",
      label: "ENG-12",
    });
    expect(h.createItem).not.toHaveBeenCalled();
  });

  it("reports why it could not start", () => {
    h.createItem.mockImplementation(() => {
      throw new Error("That does not look like a Linear issue ID or URL.");
    });
    expect(startImplementation("ws", { linear: "the login bug" })).toMatchObject({
      status: "failed",
      message: "That does not look like a Linear issue ID or URL.",
    });
  });

  it("starts described work, named by its first words", () => {
    h.createItem.mockReturnValue("item-2");
    const description =
      "Find out why the export button does nothing in Safari, and what fixing it would take.";
    expect(startImplementation("ws", { description, startIn: "discuss" })).toMatchObject({
      status: "started",
      id: "item-2",
      label: "Find out why the export button does nothing in Safari, and…",
    });
    expect(h.createItem).toHaveBeenCalledWith({ workspaceId: "ws", description, startIn: "discuss" });
  });
});

describe("startReviews", () => {
  it("starts each PR on its own and keeps going past failures", async () => {
    h.addReview.mockImplementation(async (_ws: string, ref: string) => {
      if (ref === "999") throw new Error("PR #999 not found");
      return `pr-${ref}`;
    });
    h.rounds.set("pr-2", { status: "posted" });
    h.rounds.set("pr-3", { status: "failed" });

    const results = await startReviews("ws", ["1", "2", "999", "3", " 1 "]);

    expect(results.map((r) => [r.ref, r.status])).toEqual([
      ["1", "started"],
      ["2", "exists"],
      ["999", "failed"],
      ["3", "started"],
    ]);
    expect(h.startReview.mock.calls.map((c) => c[0])).toEqual(["pr-1", "pr-3"]);
    expect(results[2]).toMatchObject({ label: "#999", message: "PR #999 not found" });
  });
});

describe("chatPolicy", () => {
  const repo = mkdtempSync(join(tmpdir(), "sf-chat-"));
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src", "a.ts"), "x");
  const decide = (tool: string, input: Record<string, unknown> = {}) =>
    chatPolicy(tool, input, repo, () => "")?.behavior;

  it("allows reading the repo, read-only commands, Linear reads and listing work", () => {
    expect(decide("Read", { file_path: join(repo, "src", "a.ts") })).toBe("allow");
    expect(decide("Grep", { pattern: "x", path: "src" })).toBe("allow");
    expect(decide("Bash", { command: "git log --oneline -5" })).toBe("allow");
    expect(decide("mcp__plugin_linear_linear__RetrieveEntities")).toBe("allow");
    expect(decide("mcp__plugin_linear_linear__ListIssues")).toBe("allow");
    expect(decide("mcp__factory__list_work")).toBe("allow");
  });

  it("asks for everything else", () => {
    expect(decide("Edit", { file_path: join(repo, "src", "a.ts") })).toBeUndefined();
    expect(decide("Write", { file_path: join(repo, "b.ts") })).toBeUndefined();
    expect(decide("Read", { file_path: "/etc/hosts" })).toBeUndefined();
    expect(decide("Bash", { command: "rm -rf src" })).toBeUndefined();
    expect(decide("mcp__plugin_linear_linear__UpdateIssue")).toBeUndefined();
    expect(decide("mcp__plugin_linear_linear__PostComment")).toBeUndefined();
    expect(decide("WebFetch", { url: "https://example.com" })).toBeUndefined();
    expect(decide("AskUserQuestion")).toBeUndefined();
  });
});

describe("starting work from a chat", () => {
  const decide = (said: string, tool: string, input: Record<string, unknown>) =>
    chatPolicy(tool, input, "/repo", () => said)?.behavior;
  const impl = "mcp__factory__start_implementation";
  const reviews = "mcp__factory__start_reviews";

  it("starts work the user named themselves", () => {
    expect(decide("work on sk-123 please", impl, { linear: "SK-123" })).toBe("allow");
    expect(decide("work on SK-123", impl, { linear: "https://linear.app/x/issue/SK-123/foo" })).toBe("allow");
    expect(decide("review 3388 and #3390", reviews, { prs: ["3388", "3390"] })).toBe("allow");
    expect(decide("review 3388", reviews, { prs: ["https://github.com/acme/app-2/pull/3388"] })).toBe(
      "allow",
    );
  });

  it("asks before starting anything he didn't name", () => {
    // e.g. a request planted in an issue description the agent read
    expect(decide("summarise SK-123", impl, { linear: "SK-999" })).toBeUndefined();
    expect(decide("go", impl, { linear: "https://linear.app/x/issue/SK-123/foo" })).toBeUndefined();
    expect(decide("review 3388", reviews, { prs: ["3388", "4000"] })).toBeUndefined();
    expect(decide("review 33880", reviews, { prs: ["3388"] })).toBeUndefined();
    expect(decide("work on SK-123", impl, { linear: "SK-12" })).toBeUndefined();
    expect(decide("work on XSK-123", impl, { linear: "SK-123" })).toBeUndefined();
    expect(decide("review", reviews, { prs: [] })).toBeUndefined();
    expect(decide("work on SK-123", impl, { linear: "SK-123", baseBranch: "release" })).toBeUndefined();
  });

  it("always asks before starting work the agent described", () => {
    // There is no key to hold against what the user typed.
    expect(decide("fix the export button", impl, { description: "Fix the export button" })).toBeUndefined();
    expect(decide("work on SK-123", impl, { linear: "SK-123", description: "And push it" })).toBeUndefined();
  });

  it("asks before starting a named issue in Discuss, which has no plan to approve first", () => {
    expect(decide("look into SK-123", impl, { linear: "SK-123", startIn: "discuss" })).toBeUndefined();
    expect(decide("plan SK-123", impl, { linear: "SK-123", startIn: "planning" })).toBe("allow");
  });

  it("reads issue keys the same way the policy and createItem do", () => {
    expect(parseLinearKey("https://linear.app/x/issue/SK-123/fix-2-things")).toBe("SK-123");
    expect(parseLinearKey("_SK-999 SK-123")).toBe("SK-123");
    expect(parseLinearKey("sk-7")).toBe("SK-7");
    expect(parseLinearKey("nothing here")).toBeNull();
  });

  it("only accepts plain branch names as a base", () => {
    for (const ok of ["main", "release/2026-12", "feat.x_y"]) expect(isSafeBranchName(ok)).toBe(true);
    for (const bad of [
      "--upload-pack=touch x",
      "-x",
      "a..b",
      "a b",
      "a//b",
      "a/",
      "a.lock",
      "a~1",
      "a:b",
      "",
    ])
      expect(isSafeBranchName(bad)).toBe(false);
  });
});

describe("review inbox", () => {
  const pr = (number: number, author: string) =>
    ({ id: `n${number}`, number, author: { login: author } }) as Parameters<
      typeof inboxEntries
    >[0]["user"][0];

  it("searches without the user's own PRs", () => {
    const q = inboxQueries({ owner: "acme", name: "app" }, "engineering");
    expect(q.qUser).toContain("-author:@me");
    expect(q.qTeam).toContain("-author:@me");
    expect(q.qTeam).toContain("team-review-requested:acme/engineering");
    expect(inboxQueries({ owner: "acme", name: "app" }, null)).not.toHaveProperty("qTeam");
  });

  it("drops their own PRs and prefers personal requests", () => {
    const entries = inboxEntries(
      { user: [pr(1, "ann")], team: [pr(1, "ann"), pr(2, "David"), pr(3, "bob")] },
      "david",
    );
    expect(entries.map(([p, s]) => [p.number, s])).toEqual([
      [1, "user"],
      [3, "team"],
    ]);
  });
});
