import { describe, expect, it } from "vitest";
import {
  afterImplementTurn,
  heldBack,
  modeAfterPrOpened,
  OPEN_PR_TOOL,
  whenTurnedOn,
} from "../src/items/advance";

const on = { mode: "implement", auto_advance: 1 } as const;
const off = { mode: "implement", auto_advance: 0 } as const;

describe("when an Implement turn ends without a PR", () => {
  it("nudges once, then asks the user, with auto-advance on", () => {
    expect(afterImplementTurn({ ...on, nudged: 0 })).toBe("nudge");
    expect(afterImplementTurn({ ...on, nudged: 1 })).toBe("ask_user");
  });

  it("just stops with auto-advance off", () => {
    expect(afterImplementTurn({ ...off, nudged: 0 })).toBe("stop");
    expect(afterImplementTurn({ ...off, nudged: 1 })).toBe("stop");
  });
});

describe("when a PR opens", () => {
  it("moves on to Refinement only with auto-advance on", () => {
    expect(modeAfterPrOpened(on)).toBe("refinement");
    expect(modeAfterPrOpened(off)).toBe("implement");
  });

  it("never leaves Discuss on its own", () => {
    expect(modeAfterPrOpened({ mode: "discuss", auto_advance: 1 })).toBe("discuss");
  });

  it("stays in Refinement once there", () => {
    expect(modeAfterPrOpened({ mode: "refinement", auto_advance: 0 })).toBe("refinement");
  });
});

describe("when auto-advance is turned on", () => {
  const idle = { ...on, status: "idle", pr_id: null, plan_approved_at: null } as const;

  it("starts refinement when a PR is waiting for it", () => {
    expect(whenTurnedOn({ ...idle, pr_id: "pr" })).toBe("refinement");
    expect(whenTurnedOn({ ...idle, mode: "planning", pr_id: "pr" })).toBe("refinement");
  });

  it("implements a plan that was only approved", () => {
    expect(whenTurnedOn({ ...idle, mode: "planning", plan_approved_at: "now" })).toBe("implement");
    expect(whenTurnedOn({ ...idle, mode: "planning" })).toBeNull();
  });

  it("asks for the PR when the implementation stopped without one", () => {
    expect(whenTurnedOn(idle)).toBe("nudge");
  });

  it("changes nothing in Discuss, in Refinement, or while something is going on", () => {
    expect(whenTurnedOn({ ...idle, mode: "discuss", pr_id: "pr" })).toBeNull();
    expect(whenTurnedOn({ ...idle, mode: "refinement", pr_id: "pr" })).toBeNull();
    for (const status of ["running", "waiting_user", "interrupted", "error", "done_merged"] as const)
      expect(whenTurnedOn({ ...idle, status, pr_id: "pr" })).toBeNull();
  });
});

describe("what waits for the user", () => {
  const discuss = { mode: "discuss", auto_advance: 1 } as const;
  const asks = (item: Parameters<typeof heldBack>[0], command: string) =>
    heldBack(item, "Bash", { command }) !== null;

  it("is nothing while the item advances by itself", () => {
    expect(heldBack(on, OPEN_PR_TOOL, { title: "x" })).toBeNull();
    expect(asks(on, "gh pr create --fill")).toBe(false);
  });

  it("is opening the PR, with auto-advance off and always in Discuss", () => {
    expect(heldBack(off, OPEN_PR_TOOL, { title: "x" })).toBe("Auto-advance is off for this item.");
    expect(heldBack(discuss, OPEN_PR_TOOL, { title: "x" })).toBe("This item is in Discuss.");
  });

  it.each([
    "gh pr create --fill",
    "git push && gh pr create",
    "gh -R o/r pr create",
    "gh --repo=o/r pr new",
    'gh "pr" create',
    "gh pr \\\n  create --fill",
    "GH_TOKEN=x gh pr create",
    "/opt/homebrew/bin/gh pr create",
    "bash -c 'gh pr create'",
    "if true; then gh pr create; fi",
    "url=$(gh pr create --fill)",
    "echo 12 | xargs -n1 gh pr merge",
    "gh pr comment 12 --body hi",
    "gh stack submit",
    "gh api repos/o/r/pulls -X POST",
    "gh api -XPOST repos/o/r/pulls",
    "gh api --method=PATCH repos/o/r/pulls/1",
    "gh api repos/o/r/pulls -f title=x",
    "gh api repos/o/r/pulls -ftitle=x",
    "gh api repos/o/r/pulls --input body.json",
    "gh api graphql -f query='mutation { createPullRequest }'",
    "gh auth token",
    "timeout 60 gh pr create --fill",
    "eval 'gh pr create'",
    "caffeinate -i gh pr create",
    "nice -n 5 bash -lc 'cd app && gh pr create'",
    ">out.txt gh pr create",
    'git commit -m "$(gh pr create --fill)"',
    "gh api repos/o/r/pulls -iX POST",
    "gh api -X GET repos/o/r/pulls -X POST",
    "gh api repos/o/r/pulls -H 'x: -X GET' -f title=x",
    "gh api repos/o/r/pulls -q '. --method GET' --field title=x",
    "gh --unknown value pr create",
    "# it's fine\ngh pr create",
    "echo it # don't\ngh pr create",
    'echo "$(gh pr create --title "$T")"',
    "bash -c 'gh pr create' gh",
    "git rebase -x 'gh pr create' main",
    "git -c alias.p='!gh pr create' p",
    "echo $'it\\'s'; gh pr create",
    'g"h" pr create',
    "gh pr view $(gh pr create)",
    "echo x\n>/dev/null gh pr create",
    "echo 'gh pr create' | sh",
    "echo 'gh pr create' | head -1 | sh",
  ])("is any other write to GitHub: %s", (command) => {
    expect(asks(off, command)).toBe(true);
    expect(asks(discuss, command)).toBe(true);
  });

  it.each([
    "gh pr view 12 --json title --jq '.title | length'",
    "gh pr list && echo create",
    "gh -R o/r pr checks 12",
    "gh run view 1 --log-failed | tail -20",
    "gh api repos/o/r/pulls/12/comments",
    "gh api -X GET search/issues -f q=bug",
    "gh search issues bug",
    "gh auth status",
    "gh --version",
    'git commit -m "Say how gh pr create is used"',
    "git commit -m 'Use -X POST with gh api'",
    "gh api repos/o/r/pulls -H 'Accept: application/json' --jq '.[] | select(.title | test(\"-X POST\"))'",
    "grep -rn gh src | sort | head -5",
    "gh pr view 12 2>/dev/null",
    "gh pr checks 12 2>&1 | tail -5",
    "pnpm vitest run test/gh.test.ts && git log gh-pages",
    "which gh",
    "echo create",
    "pnpm test",
  ])("is not a read or a local command: %s", (command) => {
    expect(asks(off, command)).toBe(false);
    expect(asks(discuss, command)).toBe(false);
  });

  it.each([
    "git push",
    "git -C . push -u origin HEAD",
    "git commit -am x && git push",
    "env git push",
    "timeout 60 git push",
    "git --git-dir .git --work-tree . push",
    "git -c 'user.name=A B' push",
    "sh -c 'git push'",
    "git subtree push --prefix x origin y",
    "sh -c 'git push' git",
    "# don't\ngit push",
    "git push > out.txt",
    "git submodule foreach 'git push'",
    "git rebase -x 'git push' main",
    "echo git push | bash",
    "echo git push | grep git | bash",
    "git fetch --upload-pack='git push origin HEAD;' .",
  ])("is a push only in Discuss: %s", (command) => {
    expect(asks(discuss, command)).toBe(true);
    expect(asks(off, command)).toBe(false);
  });

  it.each([
    "mcp__factory__update_pr_description",
    "mcp__factory__request_review",
    "mcp__plugin_github_github__create_pull_request",
    "mcp__plugin_github_github__pull_request_review_write",
    "mcp__plugin_github_github__push_files",
    "mcp__plugin_github_github__mark_all_notifications_read",
    "mcp__plugin_linear_linear__MergePullRequest",
    "mcp__plugin_linear_linear__EnablePullRequestAutoMerge",
  ])("is a tool that changes something on GitHub: %s", (tool) => {
    expect(heldBack(off, tool, {})).not.toBeNull();
    expect(heldBack(discuss, tool, {})).not.toBeNull();
    expect(heldBack(on, tool, {})).toBeNull();
  });

  it.each([
    "mcp__plugin_github_github__get_file_contents",
    "mcp__plugin_github_github__pull_request_read",
    "mcp__plugin_github_github__actions_list",
    "mcp__plugin_github_github__search_code",
    "mcp__plugin_linear_linear__GetPullRequestDiff",
    "mcp__plugin_linear_linear__ListPullRequests",
    "mcp__plugin_linear_linear__ListIssues",
    "mcp__plugin_linear_linear__PostComment",
    "Read",
    "Edit",
  ])("is not another tool: %s", (tool) => {
    expect(heldBack(off, tool, {})).toBeNull();
    expect(heldBack(discuss, tool, {})).toBeNull();
  });

  it("is a command that runs in the background too", () => {
    expect(heldBack(off, "Monitor", { command: "gh pr merge 12" })).not.toBeNull();
    expect(heldBack(discuss, "Monitor", { command: "git push" })).not.toBeNull();
    expect(heldBack(off, "Monitor", { command: "gh pr checks 12 --watch" })).toBeNull();
  });

  it("is not a command that only mentions a push", () => {
    expect(heldBack(discuss, "Bash", {})).toBeNull();
    expect(asks(discuss, "git log --grep push && git stash push -m x")).toBe(false);
    expect(asks(discuss, "git status && pnpm vitest run push-notifications")).toBe(false);
  });
});
