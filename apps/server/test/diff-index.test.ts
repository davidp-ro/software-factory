import { describe, expect, it } from "vitest";
import {
  annotateFiles,
  buildDiffIndex,
  parsePatch,
  permalink,
  resolveAnchor,
} from "../src/reviews/diff-index";

const patch = `@@ -10,6 +10,7 @@ export function a() {
 const x = 1;
-const y = 2;
+const y = 3;
+const z = 4;
 return x + y;
 }
 
@@ -40,3 +41,3 @@ function b() {
 let total = 0;
-total += 1;
+total += 2;
 done();`;

const files = [
  { filename: "src/a.ts", status: "modified", patch },
  { filename: "img/logo.png", status: "added" },
];
const index = buildDiffIndex(files);

describe("parsePatch", () => {
  it("numbers both sides and tracks hunks", () => {
    const lines = parsePatch(patch);
    expect(lines[0]).toMatchObject({ kind: "ctx", oldLine: 10, newLine: 10, hunk: 0 });
    expect(lines[1]).toMatchObject({ kind: "del", oldLine: 11, newLine: null });
    expect(lines[2]).toMatchObject({ kind: "add", oldLine: null, newLine: 11 });
    expect(lines[3]).toMatchObject({ kind: "add", newLine: 12 });
    expect(lines[4]).toMatchObject({ kind: "ctx", oldLine: 12, newLine: 13 });
    const second = lines.find((l) => l.text === "total += 2;");
    expect(second).toMatchObject({ newLine: 42, hunk: 1 });
  });
});

describe("annotateFiles", () => {
  it("labels lines with the side to comment on and flags files without a patch", () => {
    const text = annotateFiles(files);
    expect(text).toContain("   R11 + const y = 3;");
    expect(text).toContain("   L11 - const y = 2;");
    expect(text).toContain("...");
    expect(text).toContain("img/logo.png (added)\n(no textual diff");
  });
});

describe("resolveAnchor", () => {
  it("keeps a correct anchor", () => {
    const a = resolveAnchor(index, {
      path: "src/a.ts",
      side: "RIGHT",
      line: 11,
      startLine: null,
      quotedCode: "const y = 3;",
    });
    expect(a).toMatchObject({ status: "exact", line: 11, side: "RIGHT", note: null });
  });

  it("re-anchors to the quoted code when the line is off", () => {
    const a = resolveAnchor(index, {
      path: "src/a.ts",
      side: "RIGHT",
      line: 30,
      startLine: null,
      quotedCode: "total += 2;",
    });
    expect(a).toMatchObject({ status: "reanchored", line: 42, side: "RIGHT" });
  });

  it("finds removed code on the LEFT side", () => {
    const a = resolveAnchor(index, {
      path: "src/a.ts",
      side: "RIGHT",
      line: 5,
      startLine: null,
      quotedCode: "const y = 2;",
    });
    expect(a).toMatchObject({ status: "reanchored", side: "LEFT", line: 11 });
  });

  it("drops a range that crosses hunks", () => {
    const a = resolveAnchor(index, {
      path: "src/a.ts",
      side: "RIGHT",
      line: 42,
      startLine: 12,
      quotedCode: null,
    });
    expect(a.status).toBe("exact");
    expect(a.startLine).toBeNull();
    expect(a.note).toMatch(/range/);
  });

  it("keeps a valid multi-line range", () => {
    const a = resolveAnchor(index, {
      path: "src/a.ts",
      side: "RIGHT",
      line: 12,
      startLine: 11,
      quotedCode: "const y = 3;\nconst z = 4;",
    });
    expect(a).toMatchObject({ status: "exact", startLine: 11, line: 12 });
  });

  it("folds comments on lines outside the diff or files without a patch into the body", () => {
    expect(
      resolveAnchor(index, { path: "src/a.ts", side: "RIGHT", line: 99, startLine: null, quotedCode: "nope" })
        .status,
    ).toBe("body_only");
    expect(
      resolveAnchor(index, { path: "img/logo.png", side: "RIGHT", line: 1, startLine: null }).status,
    ).toBe("body_only");
    expect(resolveAnchor(index, { path: "missing.ts", side: "RIGHT", line: 1, startLine: null }).status).toBe(
      "body_only",
    );
  });
});

describe("permalink", () => {
  it("links to the reviewed commit", () => {
    expect(permalink("https://github.com/o/r/pull/7", "abc", "src/a.ts", 12, "RIGHT")).toBe(
      "https://github.com/o/r/blob/abc/src/a.ts#L12",
    );
  });
});
