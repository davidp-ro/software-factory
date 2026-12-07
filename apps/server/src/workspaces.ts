import { homedir } from "node:os";
import { resolve } from "node:path";
import type { CreateWorkspaceBody, UpdateWorkspaceBody, Workspace } from "@sf/shared";
import { bus } from "./bus";
import { db } from "./db";
import { git } from "./exec";
import { detectRepo, remoteBranches } from "./github/api";
import { BadRequest, getWorkspace, publishWorkspace } from "./store";
import { errorMessage, newId, now } from "./util";

export async function createWorkspace(body: CreateWorkspaceBody): Promise<Workspace> {
  const input = body.repoPath.trim().replace(/^~(?=$|\/)/, homedir());
  let root: string;
  try {
    root = (await git(resolve(input), ["rev-parse", "--show-toplevel"])).trim();
  } catch {
    throw new BadRequest(`${input} is not a git repository`);
  }
  if (db.prepare("SELECT 1 FROM workspaces WHERE repo_path = ?").get(root))
    throw new BadRequest(`${root} is already a workspace`);
  let repo: Awaited<ReturnType<typeof detectRepo>>;
  try {
    repo = await detectRepo(root);
  } catch (err) {
    throw new BadRequest(`Could not find the GitHub repository for ${root}: ${errorMessage(err)}`);
  }
  const id = newId();
  db.prepare(
    `INSERT INTO workspaces (id, name, repo_path, gh_owner, gh_repo, owner_is_org, default_base, review_team_slug, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    body.name?.trim() || repo.name,
    root,
    repo.owner,
    repo.name,
    repo.ownerIsOrg ? 1 : 0,
    repo.defaultBranch,
    repo.ownerIsOrg ? "engineering" : null,
    now(),
  );
  publishWorkspace(id);
  return getWorkspace(id);
}

const COLUMNS: Record<keyof UpdateWorkspaceBody, string> = {
  name: "name",
  defaultBase: "default_base",
  reviewTeamSlug: "review_team_slug",
  setupScript: "setup_script",
  copyGlobs: "copy_globs",
  allowRules: "allow_rules",
  linearStatusMap: "linear_status_map",
};

export function updateWorkspace(id: string, patch: UpdateWorkspaceBody): Workspace {
  getWorkspace(id);
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [
    keyof UpdateWorkspaceBody,
    unknown,
  ][];
  if (entries.length) {
    const sets = entries.map(([k]) => `${COLUMNS[k]} = ?`).join(", ");
    const values = entries.map(([, v]) =>
      Array.isArray(v) || (v && typeof v === "object") ? JSON.stringify(v) : v,
    );
    db.prepare(`UPDATE workspaces SET ${sets} WHERE id = ?`).run(...values, id);
  }
  publishWorkspace(id);
  return getWorkspace(id);
}

const deleteHooks: ((workspaceId: string) => void)[] = [];
export function onWorkspaceDelete(fn: (workspaceId: string) => void) {
  deleteHooks.push(fn);
}

export function deleteWorkspace(id: string) {
  getWorkspace(id);
  const active = db
    .prepare("SELECT COUNT(*) AS n FROM items WHERE workspace_id = ? AND archived_at IS NULL")
    .get(id) as { n: number };
  if (active.n) throw new BadRequest(`Archive the workspace's ${active.n} active item(s) first.`);
  for (const hook of deleteHooks) hook(id);
  db.prepare("DELETE FROM workspaces WHERE id = ?").run(id);
  bus.publish({ type: "workspace_removed", id });
}

export async function listBranches(id: string): Promise<{ branches: string[]; defaultBase: string }> {
  const ws = getWorkspace(id);
  return { branches: await remoteBranches(ws.repoPath), defaultBase: ws.defaultBase };
}
