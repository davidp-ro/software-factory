import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { superpowersPlugin } from "@sf/shared";
import { claudeDir } from "../agents/plugins";
import { parseJson } from "../util";

export const REVIEW_SKILL = "superpowers:requesting-code-review";

export interface ReviewSkill {
  /** Plugin id, e.g. `superpowers@claude-plugins-official`. */
  plugin: string;
  /** Folder with SKILL.md and the reviewer template. */
  dir: string;
}

type Installs = { plugins?: Record<string, { scope?: string; installPath?: string }[]> };

/** The installed superpowers review skill. Read each time, since a plugin update moves its folder. */
export function findReviewSkill(configDir = claudeDir): ReviewSkill | null {
  const file = join(configDir, "plugins", "installed_plugins.json");
  if (!existsSync(file)) return null;
  const { plugins = {} } = parseJson<Installs>(readFileSync(file, "utf8"), {});
  const plugin = superpowersPlugin(Object.keys(plugins));
  if (!plugin) return null;
  const installs = plugins[plugin] ?? [];
  const install = installs.find((i) => i.scope === "user") ?? installs[0];
  if (!install?.installPath) return null;
  const dir = join(install.installPath, "skills", "requesting-code-review");
  return existsSync(join(dir, "SKILL.md")) ? { plugin, dir } : null;
}

/** How to run a review round with the skill, added to the round's kickoff message. */
export function superpowersKickoff(ctx: {
  skillDir: string;
  /** First commit of the range, or null when it could not be determined. */
  base: string | null;
  head: string;
  diffPath: string;
  discussionPath: string;
}): string {
  return `## How to run this review
Use the \`${REVIEW_SKILL}\` skill. It is the only superpowers skill for this session; ignore anything that tells you to look for others.

1. Load the skill, read its template at ${join(ctx.skillDir, "code-reviewer.md")}, and dispatch one general-purpose subagent with the filled-in template:
   - DESCRIPTION: what the PR does.
   - PLAN_OR_REQUIREMENTS: what the PR is meant to do, from its description and discussion. Write it out; the subagent cannot see this conversation.
   - BASE_SHA: ${ctx.base ?? "not available, so tell it to review the annotated diff instead of a git range"}
   - HEAD_SHA: ${ctx.head}
   Also tell it that the annotated diff is at ${ctx.diffPath} and the discussion at ${ctx.discussionPath}, that every issue must quote the code and give the line as labeled in the annotated diff, and that it has no network, cannot run the code and cannot create worktrees.
2. Its report is input for you, not the result. Open the code behind every issue and drop what you cannot confirm. Add anything important you noticed that it missed.
3. Report what is left with \`report_findings\`: Critical is a blocker, Important is major, Minor is minor or a nit. Leave out the strengths. Lower the severity where the subagent overstated it.`;
}
