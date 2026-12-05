import { existsSync, realpathSync } from "node:fs";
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

export function allowedPath(p: string, roots: ReviewRoots, cwd = roots.cwd): boolean {
  if (p.startsWith("~")) return false;
  const target = realish(resolve(cwd, p));
  return [roots.cwd, ...roots.extra].some((r) => inside(realish(r), target));
}

// ---------- shell parsing ----------

type Token = { op: string } | { word: string };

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
      const end = command.indexOf('"', i + 1);
      if (end < 0) return null;
      const body = command.slice(i + 1, end);
      if (/[$`\\!]/.test(body)) return null;
      word += body;
      inWord = true;
      i = end;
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

function simpleCommands(tokens: Token[]): string[][] | null {
  const cmds: string[][] = [[]];
  for (const t of tokens) {
    if ("op" in t) {
      if (cmds[cmds.length - 1]!.length === 0) return null;
      cmds.push([]);
    } else cmds[cmds.length - 1]!.push(t.word);
  }
  if (cmds[cmds.length - 1]!.length === 0) cmds.pop();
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
  diff: {
    // No -r: recursive diff follows symlinks out of the checkout.
    short: "uqNbwBi",
    shortArg: "U",
    positional: true,
    long: ["--brief"],
    longArg: ["--unified"],
  },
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

const GH_FLAGS = new Set([
  "--comments",
  "--paginate",
  "--slurp",
  "--name-only",
  "--patch",
  "--log",
  "--log-failed",
  "--include",
  "-i",
  "--silent",
]);
const GH_ARG_FLAGS = new Set([
  "--json",
  "--jq",
  "-q",
  "--template",
  "-t",
  "--job",
  "--limit",
  "-L",
  "--state",
  "-s",
  "--author",
  "--search",
  "--base",
  "--head",
  "--header",
  "-H",
  "--color",
  "--cache",
]);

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
      if (spec.short?.includes(ch)) continue;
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
  if (cmd === "gh") return ghOk(args);
  if (cmd === "find") return findOk(args, roots, cwd);
  const spec = SPECS[cmd];
  return !!spec && checkArgs(args, spec, roots, cwd);
}

function ghOk(args: string[]): boolean {
  const [a, b] = args;
  let rest: string[];
  if (a === "api") rest = args.slice(1);
  else if (
    (a === "pr" && ["view", "diff", "checks", "list"].includes(b ?? "")) ||
    (a === "run" && ["view", "list"].includes(b ?? "")) ||
    ((a === "issue" || a === "repo") && b === "view")
  ) {
    rest = args.slice(2);
  } else return false;
  const positional: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const x = rest[i]!;
    if (!x.startsWith("-")) {
      positional.push(x);
      continue;
    }
    const [name, value] = x.split("=", 2) as [string, string | undefined];
    if (GH_FLAGS.has(name) && value === undefined) continue;
    if (GH_ARG_FLAGS.has(name)) {
      if (value === undefined) i++;
      continue;
    }
    return false;
  }
  if (a === "api")
    return positional.length === 1 && positional[0] !== "graphql" && !positional[0]!.includes("://");
  return positional.length <= 1;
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

export function isReadOnlyCommand(command: string, roots: ReviewRoots): boolean {
  const tokens = tokenize(command);
  const cmds = tokens && simpleCommands(tokens);
  if (!cmds) return false;
  let cwd = roots.cwd;
  for (const argv of cmds) {
    if (argv[0] === "cd") {
      if (argv.length !== 2 || !allowedPath(argv[1]!, roots, cwd)) return false;
      cwd = resolve(cwd, argv[1]!);
      continue;
    }
    if (!commandOk(argv, roots, cwd)) return false;
  }
  return true;
}

/**
 * Review sessions never change anything and only read the PR checkout: reads there and read-only commands are
 * allowed, web access asks David, everything else is denied.
 */
export function reviewPolicy(
  toolName: string,
  input: Record<string, unknown>,
  roots: ReviewRoots,
): PermissionResult | null {
  if (toolName === "AskUserQuestion" || toolName === "WebFetch" || toolName === "WebSearch") return null;
  if (toolName.startsWith("mcp__factory__")) return { behavior: "allow", updatedInput: input };
  if (READ_TOOLS.has(toolName)) {
    const paths = PATH_KEYS.map((k) => input[k]).filter(
      (v): v is string => typeof v === "string" && v !== "",
    );
    if (paths.every((p) => allowedPath(p, roots))) return { behavior: "allow", updatedInput: input };
    return {
      behavior: "deny",
      message: "Review sessions may only read the PR checkout and the review context directory.",
    };
  }
  if (toolName === "Bash" && isReadOnlyCommand(String(input.command ?? ""), roots)) {
    return { behavior: "allow", updatedInput: input };
  }
  return {
    behavior: "deny",
    message:
      "Review sessions are read-only: use Read, Grep, Glob, simple read-only git/gh commands with common flags inside the checkout, and the factory tools. No shell expansions, redirects or background jobs, and do not run the project's code.",
  };
}
