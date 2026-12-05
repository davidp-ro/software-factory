import { describe, expect, it } from "vitest";
import { isReadOnlyCommand, reviewPolicy } from "../src/reviews/policy";

describe("isReadOnlyCommand", () => {
  it.each([
    "git log --oneline -20",
    "git diff main...HEAD -- src/a.ts",
    "git branch -a",
    "gh pr view 12 --comments",
    "gh api repos/o/r/pulls/12/comments",
    "rg -n 'foo' src | head -50",
    "cd packages/api && git blame src/x.ts",
    "find . -name '*.ts'",
  ])("allows %s", (cmd) => expect(isReadOnlyCommand(cmd)).toBe(true));

  it.each([
    "pnpm test",
    "git push origin HEAD",
    "git branch -D main",
    "git diff --output=/tmp/x",
    "gh api -X POST repos/o/r/issues/1/comments -f body=hi",
    "gh api graphql -f query='mutation {}'",
    "gh pr comment 12 --body hi",
    "find . -execdir rm {} +",
    "find . -delete",
    "sort -o out.txt in.txt",
    "rg --pre ./evil.sh foo",
    "cat a > b",
    "echo $(rm -rf .)",
    "ls | xargs rm",
    "git log\nrm -rf .",
    "FOO=1 git log",
  ])("denies %s", (cmd) => expect(isReadOnlyCommand(cmd)).toBe(false));
});

describe("reviewPolicy", () => {
  it("asks David for questions, allows reads, denies edits", () => {
    expect(reviewPolicy("AskUserQuestion", {})).toBeNull();
    expect(reviewPolicy("Read", { file_path: "a" })).toMatchObject({ behavior: "allow" });
    expect(reviewPolicy("mcp__factory__report_findings", {})).toMatchObject({ behavior: "allow" });
    expect(reviewPolicy("Edit", {})).toMatchObject({ behavior: "deny" });
    expect(reviewPolicy("Bash", { command: "pnpm install" })).toMatchObject({ behavior: "deny" });
  });
});
