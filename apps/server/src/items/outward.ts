import { basename } from "node:path";

interface Parsed {
  /** The words of each command in the line. */
  commands: string[][];
  /** What command substitutions inside double quotes run. */
  substituted: string[];
}

/** Splits a shell command into its commands and their words, with quoted text kept as one word. */
function parse(command: string): Parsed {
  const commands: string[][] = [[]];
  const substituted: string[] = [];
  let word: string | null = null;
  const flush = () => {
    if (word !== null) commands.at(-1)!.push(word);
    word = null;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    const end = c === "'" ? command.indexOf("'", i + 1) : c === '"' ? closingQuote(command, i + 1) : -1;
    if (end > 0) {
      const text = command.slice(i + 1, end);
      if (c === '"' && /\$\(|`/.test(text)) substituted.push(text.replace(/\\(["\\])/g, "$1"));
      word = (word ?? "") + text;
      i = end;
    } else if (c === "\\") {
      const next = command[++i];
      if (next !== undefined && next !== "\n") word = (word ?? "") + next;
    } else if (c === " " || c === "\t") flush();
    else if ("|;&\n(){}`".includes(c)) {
      flush();
      commands.push([]);
    } else word = (word ?? "") + c;
  }
  flush();
  return { commands: commands.filter((words) => words.length > 0), substituted };
}

function closingQuote(command: string, from: number): number {
  for (let i = from; i < command.length; i++) {
    if (command[i] === "\\") i++;
    else if (command[i] === '"') return i;
  }
  return -1;
}

/** Commands whose arguments are text to them, never something they run. */
const INERT = new Set(["cat", "echo", "git", "gh", "grep", "ls", "man", "printf", "rg", "type", "which"]);

/**
 * The calls to one program in a shell command, as their arguments. It counts the program's name anywhere it
 * could be run from, so an unknown wrapper is seen through. This is a gate for agents that follow
 * instructions, not a sandbox: it does not resolve variables, aliases or scripts.
 */
function callsTo(program: string, command: string): string[][] {
  const { commands, substituted } = parse(command);
  const calls = substituted.flatMap((text) => callsTo(program, text));
  for (const words of commands) {
    const first = basename(words.find((w) => !/^\w+=/.test(w)) ?? "");
    if (INERT.has(first) && first !== program) continue;
    const at = words.findIndex((w) => basename(w) === program);
    if (at >= 0) calls.push(words.slice(at + 1));
    else for (const w of words) if (/\s/.test(w)) calls.push(...callsTo(program, w));
  }
  return calls;
}

/** Drops the options in front of a subcommand, along with the values of the ones that take one. */
function subcommand(args: string[], withValue: string[]): string[] {
  let i = 0;
  while (args[i]?.startsWith("-")) i += withValue.includes(args[i]!) ? 2 : 1;
  return args.slice(i);
}

const GH_OPTIONS = ["-R", "--repo"];
const GH_READS = new Set(["browse", "help", "search", "status", "version"]);
const GH_READ_VERBS = new Set(["checks", "diff", "download", "list", "ls", "status", "view", "watch"]);

function apiWrites(args: string[]): boolean {
  if (args.includes("graphql")) return true;
  const methods = args.flatMap((a, i) => {
    const flag = /^(?:-[a-zA-Z]*X|--method)=?(.*)$/.exec(a);
    return flag ? [(flag[1] || args[i + 1] || "").toUpperCase()] : [];
  });
  if (methods.length > 0) return methods.some((m) => m !== "GET");
  return args.some((a) => /^(-[a-zA-Z]*[fF]|--(raw-)?field|--input)/.test(a));
}

/** Whether a command may change something on GitHub: any `gh` call that is not a known read. */
export function writesToGitHub(command: string): boolean {
  return callsTo("gh", command).some((args) => {
    const [group, ...rest] = subcommand(args, GH_OPTIONS);
    if (!group || GH_READS.has(group)) return false;
    if (group === "api") return apiWrites(rest);
    const [verb] = subcommand(rest, GH_OPTIONS);
    return !verb || !GH_READ_VERBS.has(verb);
  });
}

const GIT_OPTIONS = [
  "-C",
  "-c",
  "--config-env",
  "--exec-path",
  "--git-dir",
  "--namespace",
  "--super-prefix",
  "--work-tree",
];

export function pushes(command: string): boolean {
  return callsTo("git", command).some((args) => {
    const [sub, next] = subcommand(args, GIT_OPTIONS);
    return sub === "push" || (next === "push" && sub !== "stash");
  });
}
