import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pluginSettings } from "../src/agents/plugins";
import { isReadOnlyCommand, reviewPolicy } from "../src/reviews/policy";
import { findReviewSkill, superpowersKickoff } from "../src/reviews/superpowers";

/** A Claude config folder with the given plugins installed; the review skill is on disk unless `skill` is false. */
function configDir(plugins: Record<string, { scope: string }[]>, skill = true) {
  const dir = mkdtempSync(join(tmpdir(), "claude-"));
  const installs = Object.entries(plugins).map(([id, entries]) => {
    const [name] = id.split("@") as [string];
    return [
      id,
      entries.map((e, i) => {
        const installPath = join(dir, "plugins", "cache", name, String(i));
        if (skill) {
          const skillDir = join(installPath, "skills", "requesting-code-review");
          mkdirSync(skillDir, { recursive: true });
          writeFileSync(join(skillDir, "SKILL.md"), "skill");
          writeFileSync(join(skillDir, "code-reviewer.md"), "template");
        }
        return { ...e, installPath };
      }),
    ];
  });
  mkdirSync(join(dir, "plugins"), { recursive: true });
  writeFileSync(
    join(dir, "plugins", "installed_plugins.json"),
    JSON.stringify({ version: 2, plugins: Object.fromEntries(installs) }),
  );
  return dir;
}

describe("findReviewSkill", () => {
  it("finds the skill folder of the installed plugin", () => {
    const dir = configDir({ "superpowers@some-marketplace": [{ scope: "user" }] });
    expect(findReviewSkill(dir)).toEqual({
      plugin: "superpowers@some-marketplace",
      dir: join(dir, "plugins/cache/superpowers/0/skills/requesting-code-review"),
    });
  });

  it("prefers the install for the whole user account over one for a project", () => {
    const dir = configDir({ "superpowers@m": [{ scope: "project" }, { scope: "user" }] });
    expect(findReviewSkill(dir)?.dir).toContain("cache/superpowers/1/");
  });

  it("finds nothing when the plugin is missing, its files are gone, or nothing was ever installed", () => {
    expect(findReviewSkill(configDir({ "linear@m": [{ scope: "user" }] }))).toBeNull();
    expect(findReviewSkill(configDir({ "superpowers@m": [{ scope: "user" }] }, false))).toBeNull();
    expect(findReviewSkill(mkdtempSync(join(tmpdir(), "claude-")))).toBeNull();
  });
});

describe("pluginSettings", () => {
  it("turns off the plugins on the denylist", () => {
    expect(pluginSettings(["a@m", "b@m"], undefined)).toEqual({
      enabledPlugins: { "a@m": false, "b@m": false },
    });
  });

  it("lets a session turn on a plugin that is off for everyone else", () => {
    expect(
      pluginSettings(["superpowers@m", "b@m"], {
        enabledPlugins: { "superpowers@m": true },
        permissions: {},
      }),
    ).toEqual({ enabledPlugins: { "superpowers@m": true, "b@m": false }, permissions: {} });
  });
});

describe("reading the skill from a review session", () => {
  const claude = configDir({ "superpowers@m": [{ scope: "user" }] });
  const skill = findReviewSkill(claude)!;
  const roots = { cwd: "/wt/review-pr-7", extra: ["/ctx/pr-1", skill.dir] };

  it("allows the reviewer template", () => {
    const template = join(skill.dir, "code-reviewer.md");
    expect(reviewPolicy("Read", { file_path: template }, roots)?.behavior).toBe("allow");
    expect(isReadOnlyCommand(`cat ${template}`, roots)).toBe(true);
  });

  it("still denies everything else in the Claude config folder", () => {
    for (const path of [
      join(claude, "settings.json"),
      join(claude, "plugins", "installed_plugins.json"),
      join(skill.dir, "..", "brainstorming", "SKILL.md"),
    ])
      expect(reviewPolicy("Read", { file_path: path }, roots)?.behavior).toBe("deny");
  });

  it("still denies writing to it", () => {
    const input = { file_path: join(skill.dir, "code-reviewer.md"), content: "x" };
    expect(reviewPolicy("Write", input, roots)?.behavior).toBe("deny");
  });
});

describe("superpowersKickoff", () => {
  const text = superpowersKickoff({
    skillDir: "/plugins/superpowers/skills/requesting-code-review",
    base: "aaaa111",
    head: "bbbb222",
    diffPath: "/ctx/r1.diff.md",
    discussionPath: "/ctx/r1.discussion.md",
  });

  it("names the skill, its template and the exact range to review", () => {
    expect(text).toContain("superpowers:requesting-code-review");
    expect(text).toContain("/plugins/superpowers/skills/requesting-code-review/code-reviewer.md");
    expect(text).toContain("BASE_SHA: aaaa111");
    expect(text).toContain("HEAD_SHA: bbbb222");
    expect(text).toContain("/ctx/r1.diff.md");
  });

  it("points the reviewer at the annotated diff alone when the base is unknown", () => {
    const noBase = superpowersKickoff({
      skillDir: "/s",
      base: null,
      head: "bbbb222",
      diffPath: "/ctx/r1.diff.md",
      discussionPath: "/ctx/r1.discussion.md",
    });
    expect(noBase).not.toContain("null");
    expect(noBase).toContain("BASE_SHA: not available");
  });
});
