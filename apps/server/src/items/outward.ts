import { basename } from "node:path";
import { simpleCommands, tokenize } from "../reviews/policy";

/**
 * Whether a shell command may reach outside this machine: `gh` for anything but reading, or `git push`. A
 * command that names one of them counts unless it can be read in full and is harmless, so an unusual one asks.
 * This is a gate for agents that follow instructions, not a sandbox: it does not look into variables or scripts.
 */
function reaches(command: string, names: (text: string) => boolean, harmless: (argv: string[]) => boolean) {
  const plain = command.replace(/\\\n/g, "").replace(/["'\\]/g, "");
  if (!names(plain)) return false;
  const tokens = tokenize(command.replace(/[ \t]\d?>[ \t]?(&\d|\/dev\/null)(?=\s|$)/g, " "));
  const commands = tokens && simpleCommands(tokens);
  if (!commands) return true;
  return commands.some(({ argv }, i) => {
    if (!names(argv.join(" ")) || harmless(argv)) return false;
    if (!takesText(argv)) return true;
    for (let j = i + 1; commands[j]?.op === "|"; j++) if (!FILTERS.has(commands[j]!.argv[0]!)) return true;
    return false;
  });
}

const TEXT_COMMANDS = new Set(["cat", "echo", "grep", "ls", "printf", "which"]);
const FILTERS = new Set(["cut", "grep", "head", "jq", "sort", "tail", "uniq", "wc"]);

/** Commands whose arguments are only text to them, such as a commit message. */
function takesText([command, sub]: string[]): boolean {
  if (command === "git") return sub === "commit" || sub === "log" || sub === "tag";
  return TEXT_COMMANDS.has(command!);
}

/** Drops `-R owner/repo` and the like in front of a subcommand. */
function subcommand(args: string[], withValue: string[]): string[] {
  let i = 0;
  while (args[i]?.startsWith("-")) i += withValue.includes(args[i]!) ? 2 : 1;
  return args.slice(i);
}

const REPO = ["-R", "--repo"];
const GH_READS = new Set(["browse", "help", "search", "status", "version"]);
const GH_READ_VERBS = new Set(["checks", "diff", "download", "list", "ls", "status", "view", "watch"]);

function readsGitHub([command, ...args]: string[]): boolean {
  if (basename(command!) !== "gh") return false;
  const [group, ...rest] = subcommand(args, REPO);
  if (!group || GH_READS.has(group)) return true;
  if (group === "api") return readsApi(rest);
  return GH_READ_VERBS.has(subcommand(rest, REPO)[0] ?? "");
}

function readsApi(args: string[]): boolean {
  if (args.includes("graphql")) return false;
  const methods = args.flatMap((a, i) => {
    const flag = /^(?:-[a-zA-Z]*X|--method)=?(.*)$/.exec(a);
    return flag ? [(flag[1] || args[i + 1] || "").toUpperCase()] : [];
  });
  if (methods.length > 0) return methods.every((m) => m === "GET");
  return !args.some((a) => /^(-[a-zA-Z]*[fF]|--(raw-)?field|--input)/.test(a));
}

/** Named as a command could be: not `gh-pages` or `gh.ts`. */
const named = (name: string) => new RegExp(`(^|[^\\w.-])${name}(?![\\w./-])`);
const GH = named("gh");
const GIT = named("git");
const PUSH = named("push");

export const writesToGitHub = (command: string) => reaches(command, (text) => GH.test(text), readsGitHub);

/** Subcommands that never run what they are given. */
const PLAIN_GIT = new Set(["add", "branch", "checkout", "diff", "show", "stash", "status", "switch"]);

export const pushes = (command: string) =>
  reaches(
    command,
    (text) => GIT.test(text) && PUSH.test(text),
    ([program, sub]) => program === "git" && PLAIN_GIT.has(sub!),
  );
