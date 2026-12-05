import type { AnchorStatus } from "@sf/shared";
import type { PrFile } from "../github/api";

export type Side = "LEFT" | "RIGHT";

interface DiffLine {
  kind: "add" | "del" | "ctx";
  oldLine: number | null;
  newLine: number | null;
  text: string;
  hunk: number;
}

interface FileIndex {
  path: string;
  status: string;
  lines: DiffLine[];
  /** side -> line number -> diff line */
  bySide: Record<Side, Map<number, DiffLine>>;
}

export type DiffIndex = Map<string, FileIndex>;

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parsePatch(patch: string): DiffLine[] {
  const out: DiffLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  let hunk = -1;
  for (const raw of patch.split("\n")) {
    const h = raw.match(HUNK);
    if (h) {
      oldNo = Number(h[1]);
      newNo = Number(h[2]);
      hunk++;
      continue;
    }
    if (hunk < 0 || raw.startsWith("\\")) continue;
    const marker = raw[0];
    const text = raw.slice(1);
    if (marker === "+") out.push({ kind: "add", oldLine: null, newLine: newNo++, text, hunk });
    else if (marker === "-") out.push({ kind: "del", oldLine: oldNo++, newLine: null, text, hunk });
    else out.push({ kind: "ctx", oldLine: oldNo++, newLine: newNo++, text, hunk });
  }
  return out;
}

export function buildDiffIndex(files: PrFile[]): DiffIndex {
  const index: DiffIndex = new Map();
  for (const f of files) {
    const lines = f.patch ? parsePatch(f.patch) : [];
    const bySide: FileIndex["bySide"] = { LEFT: new Map(), RIGHT: new Map() };
    for (const l of lines) {
      if (l.newLine != null) bySide.RIGHT.set(l.newLine, l);
      if (l.oldLine != null && l.kind !== "add") bySide.LEFT.set(l.oldLine, l);
    }
    index.set(f.filename, { path: f.filename, status: f.status, lines, bySide });
  }
  return index;
}

/** The diff the reviewer reads: every line labeled with the side and number an inline comment must use. */
export function annotateFiles(files: PrFile[]): string {
  const parts: string[] = [];
  for (const f of files) {
    const header = `## ${f.filename} (${f.status}${f.previous_filename ? `, from ${f.previous_filename}` : ""})`;
    if (!f.patch) {
      parts.push(`${header}\n(no textual diff: binary or too large; comment on it in the review body)`);
      continue;
    }
    let lastHunk = -1;
    const body: string[] = [];
    for (const l of parsePatch(f.patch)) {
      if (l.hunk !== lastHunk) {
        if (lastHunk >= 0) body.push("...");
        lastHunk = l.hunk;
      }
      const label = l.kind === "add" ? `R${l.newLine}` : l.kind === "del" ? `L${l.oldLine}` : `R${l.newLine}`;
      const sign = l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ";
      body.push(`${label.padStart(6)} ${sign} ${l.text}`);
    }
    parts.push(`${header}\n\`\`\`\n${body.join("\n")}\n\`\`\``);
  }
  return parts.join("\n\n");
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

function firstCodeLine(quoted: string | null | undefined): string | null {
  if (!quoted) return null;
  for (const l of quoted.split("\n")) {
    const n = norm(l.replace(/^[+-]\s?/, ""));
    if (n) return n;
  }
  return null;
}

function quoteLineCount(quoted: string | null | undefined): number {
  if (!quoted) return 1;
  return Math.max(1, quoted.trim().split("\n").length);
}

const matches = (line: DiffLine | undefined, needle: string) =>
  !!line && norm(line.text) !== "" && (norm(line.text) === needle || norm(line.text).includes(needle));

export interface AnchorInput {
  path: string;
  side: Side;
  line: number | null;
  startLine: number | null;
  quotedCode?: string | null;
}

export interface Anchor {
  path: string;
  side: Side;
  line: number | null;
  startLine: number | null;
  status: AnchorStatus;
  note: string | null;
}

function rangeOk(file: FileIndex, side: Side, start: number, end: number): boolean {
  const a = file.bySide[side].get(start);
  const b = file.bySide[side].get(end);
  return !!a && !!b && a.hunk === b.hunk && start < end;
}

/** Validates an inline comment target against GitHub's patch and repairs it from the quoted code when possible. */
export function resolveAnchor(index: DiffIndex, input: AnchorInput): Anchor {
  const file = index.get(input.path);
  const bodyOnly = (note: string): Anchor => ({
    ...input,
    line: input.line,
    startLine: input.startLine,
    status: "body_only",
    note,
  });
  if (!file) return bodyOnly(`${input.path} is not part of this PR's diff`);
  if (!file.lines.length) return bodyOnly(`${input.path} has no textual diff`);

  const needle = firstCodeLine(input.quotedCode);
  const finish = (side: Side, line: number, status: AnchorStatus, note: string | null): Anchor => {
    let startLine = input.startLine;
    let n = note;
    if (status === "reanchored" && input.startLine != null && input.line != null) {
      startLine = line - (input.line - input.startLine);
    }
    if (startLine != null && !rangeOk(file, side, startLine, line)) {
      startLine = null;
      n = n
        ? `${n}; dropped the line range`
        : "Dropped the line range (it spans lines outside one diff hunk)";
    }
    return { path: input.path, side, line, startLine, status, note: n };
  };

  const requested = input.line != null ? file.bySide[input.side].get(input.line) : undefined;
  if (requested && (!needle || matches(requested, needle)))
    return finish(input.side, input.line!, "exact", null);
  // The quote may start a few lines above the target line (multi-line comment on the last line).
  if (requested && needle && input.line != null) {
    const span = quoteLineCount(input.quotedCode);
    for (let k = 1; k < span; k++) {
      if (matches(file.bySide[input.side].get(input.line - k), needle))
        return finish(input.side, input.line, "exact", null);
    }
  }

  if (needle) {
    const candidates: { side: Side; line: number }[] = [];
    for (const side of [input.side, input.side === "RIGHT" ? "LEFT" : "RIGHT"] as Side[]) {
      for (const [n, l] of file.bySide[side]) if (matches(l, needle)) candidates.push({ side, line: n });
      if (candidates.length) break;
    }
    if (candidates.length) {
      const target = input.line ?? 0;
      candidates.sort((a, b) => Math.abs(a.line - target) - Math.abs(b.line - target));
      const best = candidates[0]!;
      const span = quoteLineCount(input.quotedCode);
      const end = best.line + span - 1;
      const line = span > 1 && rangeOk(file, best.side, best.line, end) ? end : best.line;
      const moved = `${input.side === "RIGHT" ? "R" : "L"}${input.line ?? "?"} -> ${best.side === "RIGHT" ? "R" : "L"}${line}`;
      return finish(best.side, line, "reanchored", `Moved to the quoted code (${moved})`);
    }
  }

  if (requested) return finish(input.side, input.line!, "exact", "The quoted code did not match this line");
  return bodyOnly(`Line ${input.line ?? "?"} (${input.side}) is not in the diff of ${input.path}`);
}

export function permalink(prUrl: string, sha: string, path: string, line: number | null, side: Side): string {
  const repoUrl = prUrl.replace(/\/pull\/\d+.*$/, "");
  return side === "RIGHT" && line
    ? `${repoUrl}/blob/${sha}/${path}#L${line}`
    : `${repoUrl}/blob/${sha}/${path}`;
}
