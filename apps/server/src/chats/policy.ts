import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import { LINEAR_BROWSE_TOOLS } from "../agents/linear-tools";
import { linearKeys, parseLinearKey } from "../linear-key";
import { isReadOnlyUse } from "../reviews/policy";

const LINEAR_BROWSE = new Set(LINEAR_BROWSE_TOOLS);

/** Whether the user's own messages name this Linear issue or PR, so text the agent read can't start work. */
export function namedByUser(kind: "issue" | "pr", ref: string, userSaid: string): boolean {
  if (kind === "issue") {
    // Same parser as createItem, so the key checked is the key started.
    const key = parseLinearKey(ref);
    return !!key && linearKeys(userSaid).includes(key);
  }
  const pr = ref.trim().match(/(\d+)\/?$/)?.[1];
  return !!pr && new RegExp(`(^|[^\\d])${pr}([^\\d]|$)`).test(userSaid);
}

/**
 * Chats may read the workspace's repo and Linear, and see the factory's work, without asking. They start
 * work without asking only when the user named it themselves; anything else returns null and becomes an approval card.
 */
export function chatPolicy(
  toolName: string,
  input: Record<string, unknown>,
  repoPath: string,
  userSaid: () => string,
): PermissionResult | null {
  const allow = { behavior: "allow" as const, updatedInput: input };
  if (toolName === "mcp__factory__list_work") return allow;
  if (toolName === "mcp__factory__start_implementation" || toolName === "mcp__factory__start_reviews") {
    const kind = toolName.endsWith("start_reviews") ? "pr" : "issue";
    const refs =
      kind === "pr" ? (Array.isArray(input.prs) ? input.prs.map(String) : []) : [String(input.linear ?? "")];
    // Work in the agent's own words, on another base branch or without a plan first is for the user to confirm.
    const given = (v: unknown) => typeof v === "string" && v.trim() !== "";
    if (refs.length === 0 || given(input.baseBranch) || given(input.description)) return null;
    if (given(input.startIn) && input.startIn !== "planning") return null;
    const said = userSaid();
    return refs.every((r) => namedByUser(kind, r, said)) ? allow : null;
  }
  if (LINEAR_BROWSE.has(toolName)) return allow;
  if (isReadOnlyUse(toolName, input, { cwd: repoPath, extra: [] })) return allow;
  return null;
}
