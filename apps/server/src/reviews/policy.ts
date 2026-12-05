import { isAbsolute, relative, resolve } from "node:path";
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

function inside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function allowedPath(p: string, roots: ReviewRoots, cwd = roots.cwd): boolean {
  if (p.startsWith("~")) return false;
  const target = resolve(cwd, p);
  return [roots.cwd, ...roots.extra].some((r) => inside(r, target));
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

// ---------- per-command rules ----------

const GIT_SUBCOMMANDS = new Set([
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
  "branch",
]);
const GIT_BAD_FLAGS = /^(--output|-O|--open-files-in-pager|--ext-diff|--textconv|--no-index|--exec)/;
const GIT_BRANCH_FLAGS = new Set(["-a", "-r", "-v", "-vv", "--all", "--remotes", "--list", "--contains"]);
const GH_API_BAD = /^(-X|--method|-f|-F|--field|--raw-field|--input|--hostname)/;
const FIND_BAD = new Set([
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-delete",
  "-fprint",
  "-fprint0",
  "-fprintf",
  "-fls",
]);
const PLAIN = new Set([
  "cat",
  "head",
  "tail",
  "wc",
  "file",
  "stat",
  "jq",
  "grep",
  "ls",
  "cut",
  "diff",
  "echo",
  "pwd",
  "which",
]);

function argsOk(argv: string[], roots: ReviewRoots, cwd: string): boolean {
  const [cmd, ...args] = argv as [string, ...string[]];
  const values = args.map((a) => (a.startsWith("-") && a.includes("=") ? a.slice(a.indexOf("=") + 1) : a));
  const pathsOk = values.every(
    (v) =>
      !(v.startsWith("/") || v.startsWith("../") || v.includes("/../") || v === "..") ||
      allowedPath(v, roots, cwd),
  );

  switch (cmd) {
    case "git": {
      const sub = args[0];
      if (!sub || !GIT_SUBCOMMANDS.has(sub)) return false;
      if (sub === "branch") return args.slice(1).every((a) => GIT_BRANCH_FLAGS.has(a) || !a.startsWith("-"));
      return pathsOk && !args.some((a) => GIT_BAD_FLAGS.test(a));
    }
    case "gh": {
      const [a, b] = args;
      if (a === "api") {
        const endpoint = args.slice(1).find((x) => !x.startsWith("-"));
        return (
          !!endpoint &&
          endpoint !== "graphql" &&
          !endpoint.includes("://") &&
          !args.some((x) => GH_API_BAD.test(x))
        );
      }
      const ok =
        (a === "pr" && ["view", "diff", "checks", "list"].includes(b ?? "")) ||
        (a === "run" && ["view", "list"].includes(b ?? "")) ||
        (a === "issue" && b === "view") ||
        (a === "repo" && b === "view");
      return (
        ok && !args.some((x) => x.startsWith("-R") || x.startsWith("--repo") || x === "--web" || x === "-w")
      );
    }
    case "rg":
      return pathsOk && !args.some((a) => a.startsWith("--pre"));
    case "find":
      return pathsOk && !args.some((a) => FIND_BAD.has(a));
    case "sort":
      return pathsOk && !args.some((a) => a.startsWith("--output") || /^-[^-]*o/.test(a));
    case "uniq":
      return args.every((a) => a.startsWith("-"));
    default:
      return PLAIN.has(cmd) && pathsOk;
  }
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
    if (!argsOk(argv, roots, cwd)) return false;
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
      "Review sessions are read-only: use Read, Grep, Glob, simple read-only git/gh commands inside the checkout, and the factory tools. No shell expansions, redirects or background jobs, and do not run the project's code.",
  };
}
