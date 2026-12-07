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
  parseLinearKey: (s: string) => s.match(/([A-Z]+-\d+)/)?.[1] ?? null,
}));
vi.mock("../src/notify", () => ({ notify: vi.fn(), threadPath: vi.fn() }));
vi.mock("../src/reviews/rounds", () => ({ addReview: h.addReview, startReview: h.startReview }));
vi.mock("../src/store", () => ({ latestRound: (id: string) => h.rounds.get(id) ?? null }));
vi.mock("../src/workspaces", () => ({ onWorkspaceDelete: vi.fn() }));

const { startImplementation, startReviews } = await import("../src/chats/chats");
const { chatPolicy } = await import("../src/chats/policy");
const { inboxEntries, inboxQueries } = await import("../src/github/api");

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
    expect(startImplementation("ws", "ENG-12")).toEqual({
      ref: "ENG-12",
      kind: "item",
      status: "started",
      id: "item-1",
      label: "ENG-12",
    });
    expect(h.createItem).toHaveBeenCalledWith({ workspaceId: "ws", linear: "ENG-12", baseBranch: undefined });
  });

  it("points at the existing item instead of failing", () => {
    h.activeItems.set("ENG-12", "item-0");
    expect(startImplementation("ws", "https://linear.app/x/issue/ENG-12/foo")).toMatchObject({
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
    expect(startImplementation("ws", "the login bug")).toMatchObject({
      status: "failed",
      message: "That does not look like a Linear issue ID or URL.",
    });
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
    chatPolicy(tool, input, repo)?.behavior;

  it("allows reading the repo, read-only commands, Linear reads and factory tools", () => {
    expect(decide("Read", { file_path: join(repo, "src", "a.ts") })).toBe("allow");
    expect(decide("Grep", { pattern: "x", path: "src" })).toBe("allow");
    expect(decide("Bash", { command: "git log --oneline -5" })).toBe("allow");
    expect(decide("mcp__plugin_linear_linear__list_issues")).toBe("allow");
    expect(decide("mcp__factory__start_reviews")).toBe("allow");
  });

  it("asks for everything else", () => {
    expect(decide("Edit", { file_path: join(repo, "src", "a.ts") })).toBeUndefined();
    expect(decide("Write", { file_path: join(repo, "b.ts") })).toBeUndefined();
    expect(decide("Read", { file_path: "/etc/hosts" })).toBeUndefined();
    expect(decide("Bash", { command: "rm -rf src" })).toBeUndefined();
    expect(decide("mcp__plugin_linear_linear__save_issue")).toBeUndefined();
    expect(decide("WebFetch", { url: "https://example.com" })).toBeUndefined();
    expect(decide("AskUserQuestion")).toBeUndefined();
  });
});

describe("review inbox", () => {
  const pr = (number: number, author: string) =>
    ({ id: `n${number}`, number, author: { login: author } }) as Parameters<
      typeof inboxEntries
    >[0]["user"][0];

  it("searches without David's own PRs", () => {
    const q = inboxQueries({ owner: "acme", name: "app" }, "engineering");
    expect(q.qUser).toContain("-author:@me");
    expect(q.qTeam).toContain("-author:@me");
    expect(q.qTeam).toContain("team-review-requested:acme/engineering");
    expect(inboxQueries({ owner: "acme", name: "app" }, null)).not.toHaveProperty("qTeam");
  });

  it("drops his own PRs and prefers personal requests", () => {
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
