import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isReadOnlyCommand, reviewPolicy, tokenize } from "../src/reviews/policy";

const roots = { cwd: "/wt/review-pr-7", extra: ["/ctx/pr-1"] };
const ro = (cmd: string) => isReadOnlyCommand(cmd, roots);

describe("tokenize", () => {
  it("splits words and operators and keeps quoted text", () => {
    expect(tokenize(`rg -n 'a | b' src | head -5`)).toEqual([
      { word: "rg" },
      { word: "-n" },
      { word: "a | b" },
      { word: "src" },
      { op: "|" },
      { word: "head" },
      { word: "-5" },
    ]);
  });
  it.each([
    "a & b",
    "a $(b)",
    "a `b`",
    "a > b",
    "(a)",
    "{ a; }",
    "ls *",
    String.raw`a \; b`,
    'echo "$HOME"',
    "a # b",
    "cat ~/x",
    "'open",
  ])("rejects %s", (cmd) => expect(tokenize(cmd)).toBeNull());
});

describe("isReadOnlyCommand", () => {
  it.each([
    "git log --oneline -20",
    "git diff main...HEAD -- src/a.ts",
    "git log main..HEAD",
    "git branch -a",
    "rg -n 'foo' src | head -50",
    "cd packages/api && git blame src/x.ts",
    "find . -name '*.ts'",
    "cat /ctx/pr-1/r1.diff.md",
    "ls -la; git status",
    "git branch --contains abc123",
    "git branch --list 'feat/x'",
    "head -n 20 src/a.ts",
    "sort -k2 -t, a.csv | uniq -c",
    "git log --pretty=format:%h --date=short",
    "rg -g '*.ts' -C 3 foo src",
  ])("allows %s", (cmd) => expect(ro(cmd)).toBe(true));

  it.each([
    "pnpm test",
    "gh pr view 12 --comments",
    "gh api repos/o/r/pulls/12/comments",
    "git log & rm -rf .",
    "git push origin HEAD",
    "git -c core.pager=sh log",
    "git branch -D main",
    "git diff --output=/tmp/x",
    "git diff --no-index /etc/passwd a",
    "gh api -X POST repos/o/r/issues/1/comments",
    "gh api -XPOST repos/o/r/issues/1/comments",
    "gh api --method=PATCH repos/o/r",
    "gh api repos/o/r/issues -fbody=hi",
    "gh api graphql",
    "gh api https://evil.example/x",
    "gh pr view 1 -R other/repo",
    "gh pr comment 12 --body hi",
    "find . -execdir rm {} +",
    "find . -delete",
    "sort -o out.txt in.txt",
    "sort -uo out.txt in.txt",
    "uniq in.txt out.txt",
    "rg --pre ./evil.sh foo",
    "rg --hostname-bin ./evil.sh foo",
    "rg -z foo",
    "sort --compress-program=./evil.sh a",
    "git grep -nO foo",
    "git branch newbranch",
    "git branch -f main HEAD",
    "tail -f log",
    "git log --pretty -c core.pager=sh",
    "git log --color --output=/tmp/x",
    "grep --include /etc/passwd x",
    "diff -r a b",
    "diff a b",
    "head -n /etc/passwd",
    "cat /etc/passwd",
    "cat ../../../.ssh/id_rsa",
    "cd / && cat etc/passwd",
    "cat a > b",
    "echo $(rm -rf .)",
    "ls | xargs rm",
    "git log\nrm -rf .",
    "FOO=1 git log",
    "",
  ])("denies %s", (cmd) => expect(ro(cmd)).toBe(false));
});

describe("reviewPolicy", () => {
  it("asks the user for questions and web access", () => {
    expect(reviewPolicy("AskUserQuestion", {}, roots)).toBeNull();
    expect(reviewPolicy("WebFetch", { url: "https://x" }, roots)).toBeNull();
    expect(reviewPolicy("WebSearch", { query: "x" }, roots)).toBeNull();
  });
  it("allows reads inside the checkout and context dir only", () => {
    expect(reviewPolicy("Read", { file_path: "/wt/review-pr-7/src/a.ts" }, roots)).toMatchObject({
      behavior: "allow",
    });
    expect(reviewPolicy("Read", { file_path: "/ctx/pr-1/r1.diff.md" }, roots)).toMatchObject({
      behavior: "allow",
    });
    expect(reviewPolicy("Grep", { pattern: "x" }, roots)).toMatchObject({ behavior: "allow" });
    expect(reviewPolicy("Read", { file_path: "/Users/me/.ssh/id_rsa" }, roots)).toMatchObject({
      behavior: "deny",
    });
    expect(reviewPolicy("Grep", { pattern: "x", path: "/wt/review-pr-7/../other" }, roots)).toMatchObject({
      behavior: "deny",
    });
  });
  it("denies edits and other tools", () => {
    expect(reviewPolicy("mcp__factory__report_findings", {}, roots)).toMatchObject({ behavior: "allow" });
    expect(reviewPolicy("Edit", {}, roots)).toMatchObject({ behavior: "deny" });
    expect(reviewPolicy("mcp__plugin_x__write", {}, roots)).toMatchObject({ behavior: "deny" });
    expect(reviewPolicy("Bash", { command: "pnpm install" }, roots)).toMatchObject({ behavior: "deny" });
  });
});

describe("symlinks", () => {
  it("follows links committed in the checkout before checking confinement", () => {
    const base = mkdtempSync(join(tmpdir(), "sf-policy-"));
    const wt = join(base, "wt");
    mkdirSync(wt);
    writeFileSync(join(base, "secret"), "x");
    writeFileSync(join(wt, "ok.ts"), "x");
    symlinkSync(join(base, "secret"), join(wt, "link"));
    const r = { cwd: wt, extra: [] };
    expect(isReadOnlyCommand("cat ok.ts", r)).toBe(true);
    expect(isReadOnlyCommand("cat link", r)).toBe(false);
    expect(reviewPolicy("Read", { file_path: join(wt, "link") }, r)).toMatchObject({ behavior: "deny" });
  });
});
