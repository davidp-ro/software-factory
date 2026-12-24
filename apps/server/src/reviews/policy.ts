import { existsSync, lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";

const READ_TOOLS = new Set([
  "Read",
  "Grep",
  "Glob",
  "LS",
  "TodoWrite",
  "Agent",
  "Task",
  "LSP",
  "Skill",
  "ToolSearch",
]);
const PATH_KEYS = ["file_path", "path", "notebook_path"];

/** Roots a review session may read: its PR checkout and the factory's review context for that PR. */
export interface ReviewRoots {
  cwd: string;
  extra: string[];
}

// ---------- path confinement ----------

/** Resolves symlinks in the longest existing prefix, so a link committed in the PR cannot point outside. */
function realish(p: string): string {
  let head = p;
  const tail: string[] = [];
  while (!existsSync(head)) {
    const parent = dirname(head);
    if (parent === head) return p;
    tail.unshift(basename(head));
    head = parent;
  }
  try {
    return join(realpathSync(head), ...tail);
  } catch {
    return p;
  }
}

function inside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Whether `..` follows a named folder. If that folder is a link, `..` leads next to its target instead. */
function backtracks(p: string): boolean {
  const parts = p.split("/").filter((part) => part !== "" && part !== ".");
  return parts.some((part, i) => part === ".." && i > 0 && parts[i - 1] !== "..");
}

export function allowedPath(p: string, roots: ReviewRoots, cwd = roots.cwd): boolean {
  if (p.startsWith("~") || backtracks(p)) return false;
  const target = realish(resolve(cwd, p));
  return [roots.cwd, ...roots.extra].some((r) => inside(realish(r), target));
}

/** The folder `cd` leads to, or null when it is off limits or behind a link, which `cd ..` leaves by name. */
function enterDir(dir: string, roots: ReviewRoots, cwd: string): string | null {
  if (/^[-+]/.test(dir) || !allowedPath(dir, roots, cwd)) return null;
  const named = resolve(cwd, dir);
  const target = inside(roots.cwd, named) ? join(realish(roots.cwd), relative(roots.cwd, named)) : named;
  return realish(target) === target ? target : null;
}

/** Whether there is an entry at this path, including a link that leads nowhere. */
const hasEntry = (p: string) => lstatSync(p, { throwIfNoEntry: false }) !== undefined;

/** Whether git run in this folder uses the checkout's repository, not one nested in it or around another root. */
function usesCheckoutRepo(cwd: string, roots: ReviewRoots): boolean {
  const root = realish(roots.cwd);
  if (!inside(root, cwd)) return false;
  // Git also accepts a plain folder holding a repository's files, whose config can run programs.
  for (let dir = cwd; dir !== root; dir = dirname(dir))
    if (hasEntry(join(dir, "HEAD")) || hasEntry(join(dir, ".git"))) return false;
  return true;
}

// ---------- shell parsing ----------

type Token = { op: string } | { word: string };

/** The text of a double-quoted string starting after its quote, or null when it is open or gets expanded. */
function doubleQuoted(command: string, start: number): { text: string; end: number } | null {
  let text = "";
  for (let i = start; i < command.length; i++) {
    const c = command[i]!;
    if (c === '"') return { text, end: i };
    if (c === "$" || c === "`" || c === "!") return null;
    const next = command[i + 1];
    // A backslash only escapes these here; before anything else it is an ordinary character.
    if (c === "\\" && next !== undefined && '$`"\\'.includes(next)) {
      text += next;
      i++;
    } else if (c === "\\" && (next === "\n" || next === "!")) return null;
    else text += c;
  }
  return null;
}

/**
 * Splits a command into words and the operators `|`, `||`, `&&`, `;`. Returns null for anything else the
 * shell would interpret: expansions, redirects, subshells, background jobs, globs, escapes, comments.
 */
export function tokenize(command: string): Token[] | null {
  const out: Token[] = [];
  let word = "";
  let inWord = false;
  const flush = () => {
    if (inWord) out.push({ word });
    word = "";
    inWord = false;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (c === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) return null;
      word += command.slice(i + 1, end);
      inWord = true;
      i = end;
    } else if (c === '"') {
      const quoted = doubleQuoted(command, i + 1);
      if (!quoted) return null;
      word += quoted.text;
      inWord = true;
      i = quoted.end;
    } else if (c === " " || c === "\t") {
      flush();
    } else if (c === "\n" || c === ";") {
      flush();
      out.push({ op: ";" });
    } else if (c === "|" || c === "&") {
      flush();
      const next = command[i + 1];
      if (c === "&" && next !== "&") return null;
      if (next === c) {
        out.push({ op: c + c });
        i++;
      } else out.push({ op: "|" });
    } else if (/[$`\\<>(){}*?[\]#!~]/.test(c) && !(c === "~" && inWord)) {
      return null;
    } else {
      word += c;
      inWord = true;
    }
  }
  flush();
  return out;
}

export interface Command {
  argv: string[];
  /** The operator before it, or null for the first one. */
  op: string | null;
}

export function simpleCommands(tokens: Token[]): Command[] | null {
  const cmds: Command[] = [{ argv: [], op: null }];
  for (const t of tokens) {
    const last = cmds[cmds.length - 1]!;
    if ("word" in t) last.argv.push(t.word);
    else if (last.argv.length === 0) return null;
    else cmds.push({ argv: [], op: t.op });
  }
  if (cmds[cmds.length - 1]!.argv.length === 0) cmds.pop();
  return cmds.length ? cmds : null;
}

// ---------- per-command flag allowlists ----------

interface Spec {
  /** Short flags without a value; may be clustered. */
  short?: string;
  /** Short flags taking a value (attached or as the next word). */
  shortArg?: string;
  long?: string[];
  longArg?: string[];
  /** Allows `-20` style counts. */
  numeric?: boolean;
  /** Whether positional words are allowed (always confined when they resolve to a path). */
  positional?: boolean;
}

const GIT_SPEC: Spec = {
  // Deliberately no -O (git grep opens files in a pager program).
  short: "abceghilnpqrstuvwxzACEFGHILMNPSUWX",
  numeric: true,
  positional: true,
  long: [
    "--oneline",
    "--stat",
    "--shortstat",
    "--numstat",
    "--name-only",
    "--name-status",
    "--graph",
    "--decorate",
    "--follow",
    "--no-merges",
    "--merges",
    "--first-parent",
    "--reverse",
    "--patch",
    "--all",
    "--abbrev-commit",
    "--no-color",
    "--word-diff",
    "--ignore-all-space",
    "--ignore-space-change",
    "--function-context",
    "--cached",
    "--staged",
    "--merge-base",
    "--find-renames",
    "--summary",
    "--porcelain",
    "--short",
    "--branch",
    "--show-toplevel",
    "--abbrev-ref",
    "--verify",
    "--is-ancestor",
    "--line-number",
    "--ignore-case",
    "--count",
    "--files-with-matches",
    "--heading",
    "--break",
    "--show-function",
    "--tags",
    "--long",
    "--exact-match",
    "--root",
    "--show-email",
  ],
  longArg: [
    "--format",
    "--pretty",
    "--author",
    "--since",
    "--until",
    "--after",
    "--before",
    "--grep",
    "--max-count",
    "--date",
    "--color",
    "--unified",
    "--diff-filter",
  ],
};

const SPECS: Record<string, Spec> = {
  rg: {
    short: "inSswvlcFxoUuHN",
    shortArg: "egtTABCmM",
    positional: true,
    long: [
      "--line-number",
      "--ignore-case",
      "--smart-case",
      "--case-sensitive",
      "--word-regexp",
      "--invert-match",
      "--files-with-matches",
      "--count",
      "--fixed-strings",
      "--line-regexp",
      "--only-matching",
      "--multiline",
      "--hidden",
      "--no-ignore",
      "--files",
      "--json",
      "--heading",
      "--no-heading",
      "--with-filename",
      "--no-filename",
    ],
    longArg: [
      "--glob",
      "--iglob",
      "--type",
      "--type-not",
      "--context",
      "--before-context",
      "--after-context",
      "--max-count",
      "--max-depth",
      "--max-columns",
      "--color",
      "--sort",
      "--regexp",
    ],
  },
  grep: {
    short: "nirlcvwEFxosHhIL",
    shortArg: "eABCm",
    positional: true,
    long: [
      "--line-number",
      "--ignore-case",
      "--recursive",
      "--files-with-matches",
      "--count",
      "--invert-match",
    ],
    longArg: ["--include", "--exclude", "--exclude-dir", "--color", "--regexp", "--max-count", "--context"],
  },
  sort: {
    short: "nrufhVbd",
    shortArg: "kt",
    positional: true,
    long: ["--numeric-sort", "--reverse", "--unique"],
    longArg: ["--key", "--field-separator"],
  },
  uniq: { short: "cdui" },
  head: { shortArg: "nc", numeric: true, positional: true },
  tail: { shortArg: "nc", numeric: true, positional: true },
  cat: { short: "nbs", positional: true },
  wc: { short: "lwcm", positional: true },
  cut: { shortArg: "dfc", positional: true },
  ls: { short: "alhRtr1dFSA", positional: true },
  file: { short: "bi", positional: true },
  stat: { shortArg: "f", positional: true },
  jq: { short: "rcSen", positional: true },
  echo: { short: "n", positional: true },
  pwd: {},
  which: { positional: true },
};

const FIND_PREDICATES = new Set([
  "-name",
  "-iname",
  "-type",
  "-path",
  "-ipath",
  "-maxdepth",
  "-mindepth",
  "-size",
  "-regex",
  "-newer",
]);
const FIND_FLAGS = new Set(["-print", "-empty", "-not", "-o", "-a", "-or", "-and", "-prune"]);

function checkArgs(args: string[], spec: Spec, roots: ReviewRoots, cwd: string): boolean {
  let positionalOnly = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (positionalOnly || a === "-" || !a.startsWith("-")) {
      if (!spec.positional) return false;
      if (!allowedPositional(a, roots, cwd)) return false;
      continue;
    }
    if (a === "--") {
      positionalOnly = true;
      continue;
    }
    if (spec.numeric && /^-\d+$/.test(a)) continue;
    if (a.startsWith("--")) {
      const [name, value] = a.split("=", 2) as [string, string | undefined];
      if (spec.long?.includes(name) && value === undefined) continue;
      // Values only in --flag=value form: some of these take optional values, and skipping a separate
      // word would let the tool see it as an operand we never checked.
      if (spec.longArg?.includes(name) && value !== undefined) continue;
      return false;
    }
    const cluster = a.slice(1);
    for (let k = 0; k < cluster.length; k++) {
      const ch = cluster[k]!;
      if (spec.short?.includes(ch)) {
        // A number attached to a flag, like -A8 or -U10
        if (spec.numeric) while (/\d/.test(cluster[k + 1] ?? "")) k++;
        continue;
      }
      if (spec.shortArg?.includes(ch)) {
        if (k === cluster.length - 1) {
          const value = args[++i];
          if (value === undefined || !allowedPositional(value, roots, cwd)) return false;
        }
        break;
      }
      return false;
    }
  }
  return true;
}

/** Words that name an existing file, or look like paths, must stay inside the roots. */
function allowedPositional(word: string, roots: ReviewRoots, cwd: string): boolean {
  const looksLikePath =
    word.startsWith("/") || word.startsWith("..") || word.includes("/..") || word.startsWith("~");
  if (!looksLikePath && !existsSync(resolve(cwd, word))) return true;
  return allowedPath(word, roots, cwd);
}

function commandOk(argv: string[], roots: ReviewRoots, cwd: string): boolean {
  const [cmd, ...args] = argv as [string, ...string[]];
  if (cmd === "git") {
    if (args[0] === "-C") {
      const dir = args[1];
      if (!dir || !allowedPath(dir, roots, cwd)) return false;
      return commandOk(["git", ...args.slice(2)], roots, realish(resolve(cwd, dir)));
    }
    if (!usesCheckoutRepo(cwd, roots)) return false;
    const [sub, ...rest] = args;
    if (sub === "branch") {
      // Listing only: a positional name would create a branch unless it is a --list pattern or --contains commit.
      const listing = rest.includes("--list");
      return rest.every((a, i) =>
        ["-a", "-r", "-v", "-vv", "--all", "--remotes", "--list", "--contains"].includes(a)
          ? true
          : !a.startsWith("-") && (listing || rest[i - 1] === "--contains"),
      );
    }
    const subs = [
      "log",
      "show",
      "diff",
      "blame",
      "grep",
      "ls-files",
      "ls-tree",
      "status",
      "rev-parse",
      "merge-base",
      "cat-file",
      "shortlog",
      "describe",
    ];
    return !!sub && subs.includes(sub) && checkArgs(rest, GIT_SPEC, roots, cwd);
  }
  if (cmd === "find") return findOk(args, roots, cwd);
  const spec = SPECS[cmd];
  return !!spec && checkArgs(args, spec, roots, cwd);
}

function findOk(args: string[], roots: ReviewRoots, cwd: string): boolean {
  let i = 0;
  for (; i < args.length && !args[i]!.startsWith("-"); i++) {
    if (!allowedPath(args[i]!, roots, cwd)) return false;
  }
  for (; i < args.length; i++) {
    const a = args[i]!;
    if (FIND_FLAGS.has(a)) continue;
    if (FIND_PREDICATES.has(a) && i + 1 < args.length) {
      if (a === "-newer" && !allowedPath(args[i + 1]!, roots, cwd)) return false;
      i++;
      continue;
    }
    return false;
  }
  return true;
}

/** For sessions using this policy: each command starts in the session's folder, not where the last one ended. */
export const READ_ONLY_SHELL_ENV = { CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: "1" };

export function isReadOnlyCommand(command: string, roots: ReviewRoots): boolean {
  const tokens = tokenize(command);
  const cmds = tokens && simpleCommands(tokens);
  if (!cmds) return false;
  // A cd can fail or be skipped, so a command has to be fine in every folder the shell may be in.
  let possible = [realish(roots.cwd)];
  let current = possible;
  for (const [i, { argv, op }] of cmds.entries()) {
    if (op === ";" || op === "||") current = possible;
    if (argv[0] !== "cd") {
      if (!current.every((dir) => commandOk(argv, roots, dir))) return false;
      continue;
    }
    if (argv.length !== 2 || op === "|" || cmds[i + 1]?.op === "|") return false;
    const entered = current.map((dir) => enterDir(argv[1]!, roots, dir)).filter((dir) => dir !== null);
    if (entered.length < current.length) return false;
    possible = [...new Set([...possible, ...entered])];
    // What follows with && only runs once the cd worked, unless the cd itself may have been skipped.
    current = op === "||" ? possible : entered;
  }
  return true;
}

/** Whether a tool call only reads inside the roots: a read tool on allowed paths, or a read-only command. */
export function isReadOnlyUse(toolName: string, input: Record<string, unknown>, roots: ReviewRoots): boolean {
  if (READ_TOOLS.has(toolName)) {
    const paths = PATH_KEYS.map((k) => input[k]).filter(
      (v): v is string => typeof v === "string" && v !== "",
    );
    return paths.every((p) => allowedPath(p, roots));
  }
  return toolName === "Bash" && isReadOnlyCommand(String(input.command ?? ""), roots);
}

/**
 * Review sessions never change anything and only read the PR checkout: reads there and read-only commands are
 * allowed, web access asks the user, everything else is denied.
 */
export function reviewPolicy(
  toolName: string,
  input: Record<string, unknown>,
  roots: ReviewRoots,
): PermissionResult | null {
  if (toolName === "AskUserQuestion" || toolName === "WebFetch" || toolName === "WebSearch") return null;
  if (toolName.startsWith("mcp__factory__")) return { behavior: "allow", updatedInput: input };
  if (isReadOnlyUse(toolName, input, roots)) return { behavior: "allow", updatedInput: input };
  if (READ_TOOLS.has(toolName)) {
    return {
      behavior: "deny",
      message: "Review sessions may only read the PR checkout and the review context directory.",
    };
  }
  return {
    behavior: "deny",
    message:
      "Review sessions are read-only: use Read, Grep, Glob, simple read-only git commands with common flags inside the checkout, and the factory tools. No shell expansions, redirects or background jobs, and do not run the project's code.",
  };
}
