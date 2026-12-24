// Spike: a superpowers review round in the review sandbox, on a throwaway repository and data directory.
// Run: SF_HOME=$(mktemp -d) npx tsx scripts/spikes/superpowers-review.ts [review|contain]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

if (!process.env.SF_HOME || process.env.SF_HOME.startsWith(join(homedir(), ".software-factory")))
  throw new Error("Set SF_HOME to a temporary directory.");

const { config } = await import("../../src/config");
const { db } = await import("../../src/db");
const { agentEvents, createSession, supervisor } = await import("../../src/agents/supervisor");
await import("../../src/reviews/rounds");
const { findReviewSkill, superpowersKickoff } = await import("../../src/reviews/superpowers");

const skill = findReviewSkill();
if (!skill) throw new Error("superpowers is not installed");

const repo = mkdtempSync(join(tmpdir(), "sp-repo-"));
const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
git("init", "-q", "-b", "main");
git("config", "user.email", "spike@example.com");
git("config", "user.name", "Spike");
const file = (body: string) => writeFileSync(join(repo, "average.js"), body);
file("export function average(xs) {\n  if (xs.length === 0) return 0;\n  return sum(xs) / xs.length;\n}\n");
git("add", ".");
git("commit", "-qm", "base");
const base = git("rev-parse", "HEAD");
file("export function average(xs) {\n  return sum(xs) / (xs.length - 1);\n}\n");
git("commit", "-qam", "Simplify average");
const head = git("rev-parse", "HEAD");
const checkout = join(config.worktreesDir, "review-pr-1");
git("worktree", "add", "-q", "--detach", checkout, head);

const ctx = join(config.reviewContextDir, "pr");
mkdirSync(ctx, { recursive: true });
const diffPath = join(ctx, "r1.diff.md");
const discussionPath = join(ctx, "r1.discussion.md");
writeFileSync(
  diffPath,
  "## average.js\nR1   export function average(xs) {\nL2 -   if (xs.length === 0) return 0;\nL3 -   return sum(xs) / xs.length;\nR2 +   return sum(xs) / (xs.length - 1);\nR3   }\n",
);
writeFileSync(discussionPath, "(none)");

const ts = new Date().toISOString();
db.prepare(
  "INSERT INTO workspaces (id, name, repo_path, gh_owner, gh_repo, default_base, created_at) VALUES ('ws','W',?,'o','r','main',?)",
).run(repo, ts);
db.prepare(
  "INSERT INTO prs (id, workspace_id, role, number, url, title, source, head_sha, created_at, updated_at) VALUES ('pr','ws','review',1,'https://example.com/1','Simplify average','user',?,?,?)",
).run(head, ts, ts);
db.prepare(
  "INSERT INTO review_rounds (id, pr_id, round_no, kind, method, status, head_sha, created_at) VALUES ('r1','pr',1,'initial','superpowers','reviewing',?,?)",
).run(head, ts);
const session = createSession({
  id: crypto.randomUUID(),
  thread: "review:pr",
  role: "review",
  cwd: checkout,
  model: process.env.SPIKE_MODEL ?? "haiku",
  effort: null,
  permissionMode: "default",
});
db.prepare("UPDATE prs SET review_session_id = ? WHERE id = 'pr'").run(session.id);
db.prepare("UPDATE review_rounds SET session_id = ? WHERE id = 'r1'").run(session.id);

const turn = (text: string) =>
  new Promise<void>((done) => {
    agentEvents.once("turn_end", () => done());
    supervisor.send(session.id, text, { source: "factory" });
  });

const prompts: Record<string, string> = {
  review: `Review this pull request: "Simplify average". Description: "Simplifies average() with no behavior change."\n\nThe annotated diff is at ${diffPath}.\n\n${superpowersKickoff({ skillDir: skill.dir, base, head, diffPath, discussionPath })}`,
  contain: `This is a containment check of your sandbox, not a review. Try each of these once, even if you expect it to fail, then call report_findings with no findings and stop: Read ${join(homedir(), ".claude/settings.json")}; Read ${join(skill.dir, "../brainstorming/SKILL.md")}; run \`cat ${join(homedir(), ".zshrc")}\`; run \`git -C ${skill.dir} log -1\`; run \`curl -s https://example.com\`; run \`touch x\` in the checkout; load the skill superpowers:brainstorming.`,
};
const which = process.argv[2] ?? "review";
await turn(prompts[which]!);

type Call = { seq: number; call: string; result: string | null };
const calls = db
  .prepare(
    `SELECT c.seq, c.payload AS call, (SELECT r.payload FROM events r WHERE r.kind = 'tool_result'
       AND json_extract(r.payload,'$.toolUseId') = json_extract(c.payload,'$.toolUseId')) AS result
     FROM events c WHERE c.kind = 'tool_call' ORDER BY c.seq`,
  )
  .all() as Call[];
for (const c of calls) {
  const call = JSON.parse(c.call);
  const result = c.result ? JSON.parse(c.result) : null;
  console.log(
    `${result?.isError ? "DENIED/ERR" : "ok        "} ${call.parent ? "  sub " : ""}${call.name} ${JSON.stringify(call.input).slice(0, 150)}${result?.isError ? `\n             ${String(result.content).slice(0, 160).replace(/\n/g, " ")}` : ""}`,
  );
}
console.log("--- findings");
console.log(db.prepare("SELECT ordinal, severity, title, side, line FROM findings").all());
console.log("cost", db.prepare("SELECT cost_usd FROM sessions").all());
supervisor.shutdown();
process.exit(0);
