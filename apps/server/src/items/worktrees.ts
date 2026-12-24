import { cp, glob, mkdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { Workspace } from "@sf/shared";
import { config } from "../config";
import { git } from "../exec";

export function sanitizeBranch(name: string): string {
  return name
    .trim()
    .replace(/[^A-Za-z0-9._/-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/\/{2,}/g, "/")
    .replace(/^[-./]+|[-./]+$/g, "")
    .slice(0, 120);
}

/** A plain branch name: no option-like leading dash, no ref syntax git would interpret. */
export function isSafeBranchName(name: string): boolean {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(name) &&
    !name.includes("..") &&
    !name.includes("//") &&
    !name.endsWith("/") &&
    !name.endsWith(".") &&
    !name.endsWith(".lock") &&
    name.length <= 200
  );
}

export function slugify(text: string, max = 40): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** Branch for work without a ticket. The id keeps it from adopting an unrelated branch of the same name. */
export const describedBranch = (title: string, itemId: string) =>
  `${slugify(title) || "work"}-${itemId.slice(0, 4)}`;

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

export function worktreePath(ws: Workspace, name: string) {
  return join(config.worktreesDir, ws.ghRepo, name.replace(/\//g, "__"));
}

async function refExists(repo: string, ref: string) {
  return git(repo, ["rev-parse", "--verify", "--quiet", ref]).then(
    () => true,
    () => false,
  );
}

const isAncestor = (path: string, commit: string, of: string) =>
  git(path, ["merge-base", "--is-ancestor", commit, of]).then(
    () => true,
    () => false,
  );

/** Creates the item's worktree on its own branch, off origin/<base> (or adopts an existing branch). */
export async function createWorktree(
  ws: Workspace,
  branch: string,
  base: string,
): Promise<{ path: string; adopted: boolean }> {
  const path = worktreePath(ws, branch);
  if (await exists(path)) {
    const current = await git(path, ["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => null);
    if (current === branch) return { path, adopted: true };
    throw new Error(`Worktree path ${path} already exists on another branch (${current ?? "unknown"})`);
  }
  await mkdir(dirname(path), { recursive: true });
  if (!isSafeBranchName(base)) throw new Error(`Not a valid base branch: ${base}`);
  // Full refspecs, so a name can never be read as a git option
  await git(ws.repoPath, ["fetch", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`], {
    timeoutMs: 300_000,
  });
  await git(ws.repoPath, ["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], {
    timeoutMs: 300_000,
  }).catch(() => {});

  if (await refExists(ws.repoPath, `refs/heads/${branch}`)) {
    await git(ws.repoPath, ["worktree", "add", path, branch]);
    return { path, adopted: true };
  }
  if (await refExists(ws.repoPath, `refs/remotes/origin/${branch}`)) {
    await git(ws.repoPath, ["worktree", "add", "--track", "-b", branch, path, `origin/${branch}`]);
    return { path, adopted: true };
  }
  await git(ws.repoPath, ["worktree", "add", "--no-track", "-b", branch, path, `origin/${base}`]);
  return { path, adopted: false };
}

/** Copies untracked local files (for example .env) from the main checkout into a worktree. */
export async function copyGlobs(ws: Workspace, target: string): Promise<string[]> {
  const copied: string[] = [];
  for (const pattern of ws.copyGlobs) {
    for await (const file of glob(pattern, {
      cwd: ws.repoPath,
      exclude: (p) => p.includes("node_modules"),
    })) {
      const src = join(ws.repoPath, file);
      const dest = join(target, relative(ws.repoPath, src));
      await mkdir(dirname(dest), { recursive: true });
      await cp(src, dest, { recursive: true, force: false, errorOnExist: false });
      copied.push(file);
    }
  }
  return copied;
}

export async function worktreeState(path: string) {
  const dirty = (await git(path, ["status", "--porcelain"])).length > 0;
  const branch = await git(path, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const head = await git(path, ["rev-parse", "HEAD"]);
  const remote = await git(path, ["ls-remote", "origin", `refs/heads/${branch}`]).catch(() => "");
  const remoteSha = remote.split("\t")[0] || null;
  const pushed = remoteSha === head || (remoteSha ? await isAncestor(path, "HEAD", remoteSha) : false);
  return { dirty, branch, head, remoteSha, pushed };
}

/** Removes a worktree only when nothing would be lost. Returns a reason when it keeps it. */
export async function removeWorktree(
  ws: Workspace,
  path: string,
  branch: string | null,
  base: string,
): Promise<string | null> {
  if (!(await exists(path))) return null;
  const state = await worktreeState(path).catch(() => null);
  if (!state) return "could not read worktree state";
  if (state.dirty) return "worktree has uncommitted changes";
  if (!state.pushed && !(await isAncestor(path, "HEAD", `refs/remotes/origin/${base}`)))
    return "worktree has unpushed commits";
  await git(ws.repoPath, ["worktree", "remove", path]);
  if (branch) await git(ws.repoPath, ["branch", "-D", branch]).catch(() => {});
  await git(ws.repoPath, ["worktree", "prune"]).catch(() => {});
  return null;
}

/** Detached checkout of a PR head for review. The ref is kept per round so force-pushes stay diffable. */
export async function ensureReviewWorktree(ws: Workspace, prNumber: number, roundNo: number) {
  const ref = `refs/sf/review/${prNumber}/r${roundNo}`;
  await git(ws.repoPath, ["fetch", "--no-tags", "origin", `+refs/pull/${prNumber}/head:${ref}`], {
    timeoutMs: 300_000,
  });
  const sha = await git(ws.repoPath, ["rev-parse", ref]);
  const path = worktreePath(ws, `review-pr-${prNumber}`);
  if (await exists(path)) {
    await git(path, ["checkout", "--detach", "--force", sha]);
  } else {
    await mkdir(dirname(path), { recursive: true });
    await git(ws.repoPath, ["worktree", "add", "--detach", path, sha]);
  }
  return { path, sha, ref };
}
