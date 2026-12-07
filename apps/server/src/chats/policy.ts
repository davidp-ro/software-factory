import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import { LINEAR_BROWSE_TOOLS } from "../agents/linear-tools";
import { isReadOnlyUse } from "../reviews/policy";

const LINEAR_BROWSE = new Set(LINEAR_BROWSE_TOOLS);

/**
 * Chats may read the workspace's repo and Linear, and use the factory tools, without asking.
 * Anything else returns null and becomes an approval card.
 */
export function chatPolicy(
  toolName: string,
  input: Record<string, unknown>,
  repoPath: string,
): PermissionResult | null {
  const allow = { behavior: "allow" as const, updatedInput: input };
  if (toolName.startsWith("mcp__factory__")) return allow;
  if (LINEAR_BROWSE.has(toolName)) return allow;
  if (isReadOnlyUse(toolName, input, { cwd: repoPath, extra: [] })) return allow;
  return null;
}
