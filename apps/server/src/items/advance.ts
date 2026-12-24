import type { ItemRow } from "../store";

type Stage = Pick<ItemRow, "mode" | "auto_advance">;

/** Whether the item moves to its next stage by itself. Discuss never does. */
const advances = (item: Stage) => !!item.auto_advance && item.mode !== "discuss";

/** What happens when an Implement turn ends and there is no PR. */
export function afterImplementTurn(item: Stage & Pick<ItemRow, "nudged">): "nudge" | "ask_user" | "stop" {
  if (!advances(item)) return "stop";
  return item.nudged ? "ask_user" : "nudge";
}

export function modeAfterPrOpened(item: Stage): ItemRow["mode"] {
  return advances(item) ? "refinement" : item.mode;
}

export const prNeedsApproval = (item: Stage) => !advances(item);

export const OPEN_PR_TOOL = "mcp__factory__open_pr";

/** Whether a tool call opens a PR: the factory's own tool, or the GitHub CLI. */
export function opensPr(toolName: string, input: Record<string, unknown>): boolean {
  if (toolName === OPEN_PR_TOOL) return true;
  return toolName === "Bash" && /\bgh\b[^|;&\n]*\bpr\s+(create|new)\b/.test(String(input.command ?? ""));
}
