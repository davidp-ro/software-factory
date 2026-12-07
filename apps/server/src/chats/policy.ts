import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import { LINEAR_BROWSE_TOOLS } from "../agents/linear-tools";
import { isReadOnlyUse } from "../reviews/policy";

const LINEAR_BROWSE = new Set(LINEAR_BROWSE_TOOLS);

const LINEAR_KEYS = /\b([A-Za-z][A-Za-z0-9]{0,9}-\d+)\b/g;

const linearKeys = (text: string) => [...text.matchAll(LINEAR_KEYS)].map((m) => m[1]!.toUpperCase());

/** Whether David's own messages name this Linear issue or PR, so text the agent read can't start work. */
export function namedByDavid(kind: "issue" | "pr", ref: string, davidSaid: string): boolean {
  if (kind === "issue") {
    // The first key is the one createItem uses; compare whole keys so SK-12 doesn't match SK-123.
    const key = linearKeys(ref)[0];
    return !!key && linearKeys(davidSaid).includes(key);
  }
  const pr = ref.trim().match(/(\d+)\/?$/)?.[1];
  return !!pr && new RegExp(`(^|[^\\d])${pr}([^\\d]|$)`).test(davidSaid);
}

/**
 * Chats may read the workspace's repo and Linear, and see the factory's work, without asking. They start
 * work without asking only when David named it himself; anything else returns null and becomes an approval card.
 */
export function chatPolicy(
  toolName: string,
  input: Record<string, unknown>,
  repoPath: string,
  davidSaid: () => string,
): PermissionResult | null {
  const allow = { behavior: "allow" as const, updatedInput: input };
  if (toolName === "mcp__factory__list_work") return allow;
  if (toolName === "mcp__factory__start_implementation" || toolName === "mcp__factory__start_reviews") {
    const kind = toolName.endsWith("start_reviews") ? "pr" : "issue";
    const refs =
      kind === "pr" ? (Array.isArray(input.prs) ? input.prs.map(String) : []) : [String(input.linear ?? "")];
    // A custom base branch is David's call too
    const base = typeof input.baseBranch === "string" && input.baseBranch.trim() !== "";
    if (refs.length === 0 || base) return null;
    const said = davidSaid();
    return refs.every((r) => namedByDavid(kind, r, said)) ? allow : null;
  }
  if (LINEAR_BROWSE.has(toolName)) return allow;
  if (isReadOnlyUse(toolName, input, { cwd: repoPath, extra: [] })) return allow;
  return null;
}
