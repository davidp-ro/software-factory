import { stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { OpenBody, OpenUrlBody } from "@sf/shared";
import { run } from "./exec";
import { ensureReviewWorktree, worktreePath } from "./items/worktrees";
import { BadRequest, getChatRow, getItemRow, getPrRow, getWorkspace, latestRound } from "./store";

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

/** The folder an entity lives in. A PR's checkout is created on first open if no review has made one yet. */
async function rootOf(target: OpenBody["target"]): Promise<string> {
  switch (target.kind) {
    case "workspace":
      return getWorkspace(target.id).repoPath;
    case "chat":
      return getWorkspace(getChatRow(target.id).workspace_id).repoPath;
    case "item": {
      const item = getItemRow(target.id);
      if (!item.worktree_path || !(await exists(item.worktree_path)))
        throw new BadRequest("This item has no worktree yet.");
      return item.worktree_path;
    }
    case "review": {
      const pr = getPrRow(target.id);
      if (pr.role !== "review") throw new BadRequest("Not a review.");
      const ws = getWorkspace(pr.workspace_id);
      const path = worktreePath(ws, `review-pr-${pr.number}`);
      if (await exists(path)) return path;
      return (await ensureReviewWorktree(ws, pr.number, latestRound(pr.id)?.roundNo ?? 0)).path;
    }
  }
}

/** Opens an item's worktree, a PR's checkout or a workspace's repo (a chat's too) in VS Code, Finder or Ghostty. */
export async function openIn(body: OpenBody) {
  const root = await rootOf(body.target);
  let file: string | null = null;
  if (body.file) {
    file = resolve(root, body.file);
    const rel = relative(root, file);
    if (rel.startsWith("..") || isAbsolute(rel)) throw new BadRequest("That file is outside the checkout.");
  }
  switch (body.app) {
    case "vscode":
      // The folder opens (or focuses) its own window; -g jumps to the file and line inside it.
      await run("code", file ? [root, "-g", `${file}:${body.line ?? 1}`] : [root]);
      return;
    case "finder":
      await run("open", file ? ["-R", file] : [root]);
      return;
    case "terminal":
      await run("open", ["-a", "Ghostty", root]);
      return;
  }
}

/** Opens a web link in the default browser. */
export async function openUrl({ url }: OpenUrlBody) {
  await run("open", [url]);
}
