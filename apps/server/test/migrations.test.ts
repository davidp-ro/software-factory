import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openDb } from "../src/db";
import { migrations } from "../src/db/migrations";

/** The schema version before work could start without a ticket. */
const TICKETS_ONLY = 4;

const item = (id: string, key: string | null, archived: string | null = null) => ({
  id,
  workspace_id: "ws",
  linear_key: key,
  linear_url: `https://linear.app/x/issue/${key}`,
  title: "A title",
  mode: "implement",
  status: "running",
  status_reason: "why",
  queued_mode: "planning",
  base_branch: "main",
  branch: "b",
  worktree_path: "/wt",
  model: "opus",
  effort: "xhigh",
  prep_json: "{}",
  plan_md: "# Plan",
  plan_approved_at: "2026-12-01",
  pr_id: "pr",
  session_id: "s",
  refinement_session_id: "r",
  nudged: 1,
  guard_json: '{"checkFailures":{"lint":2}}',
  created_at: "2026-12-01",
  updated_at: "2026-12-02",
  archived_at: archived,
});
type Row = ReturnType<typeof item>;

function insert(db: Db, row: Row) {
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO items (${keys.join(", ")}) VALUES (${keys.map((k) => `@${k}`).join(", ")})`).run(
    row,
  );
}

describe("upgrading a database from before work without a ticket", () => {
  const rows = [item("a", "ENG-1"), item("b", "ENG-2"), item("c", "ENG-1", "2026-12-03")];
  let db: Db;

  beforeEach(() => {
    const path = join(mkdtempSync(join(tmpdir(), "sf-migrate-")), "db.sqlite");
    const old = new Database(path);
    old.pragma("foreign_keys = ON");
    for (const sql of migrations.slice(0, TICKETS_ONLY)) old.exec(sql);
    old.pragma(`user_version = ${TICKETS_ONLY}`);
    old
      .prepare(
        "INSERT INTO workspaces (id, name, repo_path, gh_owner, gh_repo, default_base, created_at) VALUES ('ws', 'W', '/repo', 'o', 'r', 'main', '')",
      )
      .run();
    for (const r of rows) insert(old, r);
    old.close();
    db = openDb(path);
  });

  it("keeps every item as it was", () => {
    expect(db.prepare("SELECT * FROM items ORDER BY id").all()).toEqual(
      rows.map((r) => expect.objectContaining(r)),
    );
  });

  it("keeps existing items advancing on their own", () => {
    expect(db.prepare("SELECT DISTINCT auto_advance AS a FROM items").all()).toEqual([{ a: 1 }]);
  });

  it("still allows one active item per ticket", () => {
    expect(() => insert(db, item("d", "ENG-2"))).toThrow(/UNIQUE/);
  });

  it("allows several items without a ticket", () => {
    insert(db, item("d", null));
    insert(db, item("e", null));
    expect(db.prepare("SELECT COUNT(*) AS n FROM items WHERE linear_key IS NULL").get()).toEqual({ n: 2 });
  });

  it("still deletes items with their workspace", () => {
    db.prepare("DELETE FROM workspaces").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM items").get()).toEqual({ n: 0 });
  });
});
