import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";

const READ_TOOLS = new Set([
  "Read",
  "Grep",
  "Glob",
  "LS",
  "TodoWrite",
  "Agent",
  "Task",
  "WebFetch",
  "WebSearch",
  "LSP",
  "Skill",
  "ToolSearch",
]);

const SAFE_COMMANDS = [
  /^git (log|show|diff|blame|grep|ls-files|ls-tree|status|rev-parse|merge-base|cat-file|shortlog|describe)\b/,
  /^git branch( (-a|-r|-v|-vv|--all|--remotes|--list|--contains \S+))*$/,
  /^gh (pr (view|diff|checks|list)|run (view|list)|issue view|repo view)\b/,
  /^gh api (?!.*(-X|--method|-f\b|-F\b|--field|--raw-field|--input|graphql))/,
  /^(rg|grep|ls|cat|head|tail|wc|find|file|stat|jq|sort|uniq|cut|diff|echo|pwd|which)\b/,
  /^cd \S+$/,
];

/** Shell features and flags that execute other programs or write files. */
const UNSAFE = [
  /[`<>]/,
  /\$\(/,
  /\bxargs\b/,
  /-exec/,
  /-ok\b/,
  /-delete\b/,
  /-fprint/,
  /-fls\b/,
  /--output\b/,
  /--pre\b/,
  /\bsort\b.*\s-o/,
  /\bgit grep\b.*(-O|--open-files-in-pager)/,
];

export function isReadOnlyCommand(command: string): boolean {
  if (UNSAFE.some((re) => re.test(command))) return false;
  const segments = command
    .split(/\|\||&&|;|\||\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return segments.length > 0 && segments.every((s) => SAFE_COMMANDS.some((re) => re.test(s)));
}

/** Review sessions never change anything: reads and read-only commands are allowed, everything else is denied without asking. */
export function reviewPolicy(toolName: string, input: Record<string, unknown>): PermissionResult | null {
  if (toolName === "AskUserQuestion") return null;
  if (toolName.startsWith("mcp__factory__") || READ_TOOLS.has(toolName))
    return { behavior: "allow", updatedInput: input };
  if (toolName === "Bash" && isReadOnlyCommand(String(input.command ?? "")))
    return { behavior: "allow", updatedInput: input };
  return {
    behavior: "deny",
    message:
      "Review sessions are read-only: use Read, Grep, Glob, read-only git/gh commands, and the factory tools. Do not run the project's code.",
  };
}
