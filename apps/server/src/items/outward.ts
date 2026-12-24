import { basename } from "node:path";

/** Words that can come before the command that really runs. */
const WRAPPERS = new Set(
  "bash command do elif else env exec if nohup sh sudo then time until while xargs zsh !".split(" "),
);
const ASSIGNMENT = /^\w+=/;

/**
 * The calls to one program in a shell command, as their arguments. This is a gate for agents that follow
 * instructions, not a sandbox: it sees through quotes, wrappers and subshells, but not through variables.
 */
function callsTo(program: string, command: string): string[][] {
  const plain = command.replace(/\\\n/g, " ").replace(/["'\\]/g, "");
  return plain.split(/[|;&\n(){}`]/).flatMap((segment) => {
    const words = segment.split(/\s+/).filter(Boolean);
    const first = words.findIndex((w) => !ASSIGNMENT.test(w));
    if (first < 0) return [];
    const at = WRAPPERS.has(basename(words[first]!))
      ? words.findIndex((w) => basename(w) === program)
      : first;
    return basename(words[at] ?? "") === program ? [words.slice(at + 1)] : [];
  });
}

/** Drops the options in front of a subcommand, along with the values of the ones that take one. */
function subcommand(args: string[], withValue: string[]): string[] {
  let i = 0;
  while (args[i]?.startsWith("-")) i += withValue.includes(args[i]!) ? 2 : 1;
  return args.slice(i);
}

const GH_READS = new Set(["browse", "help", "search", "status", "version"]);
const GH_READ_VERBS = new Set(["checks", "diff", "download", "list", "ls", "status", "view", "watch"]);

function apiWrites(args: string[]): boolean {
  if (args.includes("graphql")) return true;
  const text = args.join(" ");
  const method = /(?:^|\s)(?:-X|--method)[\s=]*(\w+)/.exec(text)?.[1];
  if (method) return method.toUpperCase() !== "GET";
  return /(?:^|\s)(?:-[fF]|--field|--raw-field|--input)/.test(text);
}

/** Whether a command may change something on GitHub: any `gh` call that is not a known read. */
export function writesToGitHub(command: string): boolean {
  return callsTo("gh", command).some((args) => {
    const [group, ...rest] = subcommand(args, ["-R", "--repo"]);
    if (!group || GH_READS.has(group)) return false;
    if (group === "api") return apiWrites(rest);
    const [verb] = subcommand(rest, ["-R", "--repo"]);
    return !verb || !GH_READ_VERBS.has(verb);
  });
}

export function pushes(command: string): boolean {
  return callsTo("git", command).some((args) => subcommand(args, ["-C", "-c"])[0] === "push");
}
