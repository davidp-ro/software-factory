import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Workspace } from "@sf/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createWorktree, describedBranch, isSafeBranchName, removeWorktree } from "../src/items/worktrees";

describe("branch names for work without a ticket", () => {
  it("combines the title and part of the item id", () => {
    expect(describedBranch("Export button: dead in Safari!", "3f9ac2d1-0000")).toBe(
      "export-button-dead-in-safari-3f9a",
    );
  });

  it("stays usable whatever the title", () => {
    for (const title of ["", "修复导出按钮", "-- --", "a/../b", "x".repeat(200)])
      expect(isSafeBranchName(describedBranch(title, "3f9ac2d1"))).toBe(true);
    expect(describedBranch("", "3f9ac2d1")).toBe("work-3f9a");
  });
});

describe("removing a worktree", () => {
  let ws: Workspace;
  let git: (cwd: string, ...args: string[]) => string;

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "sf-wt-"));
    git = (cwd, ...args) =>
      execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", "-C", cwd, ...args], {
        encoding: "utf8",
      }).trim();
    const origin = join(dir, "origin.git");
    const repo = join(dir, "repo");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
    execFileSync("git", ["clone", "-q", origin, repo], { stdio: "ignore" });
    git(repo, "commit", "-q", "--allow-empty", "-m", "first");
    git(repo, "push", "-q", "origin", "HEAD:main");
    ws = { repoPath: repo, ghRepo: `r-${Date.now()}-${Math.random()}` } as Workspace;
  });

  it("removes one that has no commits of its own", async () => {
    const { path } = await createWorktree(ws, "look-3f9a", "main");
    expect(await removeWorktree(ws, path, "look-3f9a", "main")).toBeNull();
    expect(existsSync(path)).toBe(false);
  });

  it("keeps one with commits that were never pushed", async () => {
    const { path } = await createWorktree(ws, "fix-3f9a", "main");
    git(path, "commit", "-q", "--allow-empty", "-m", "work");
    expect(await removeWorktree(ws, path, "fix-3f9a", "main")).toMatch(/unpushed/);
    expect(existsSync(path)).toBe(true);
  });

  it("keeps one with uncommitted changes", async () => {
    const { path } = await createWorktree(ws, "try-3f9a", "main");
    writeFileSync(join(path, "notes.txt"), "x");
    expect(await removeWorktree(ws, path, "try-3f9a", "main")).toMatch(/uncommitted/);
  });
});
