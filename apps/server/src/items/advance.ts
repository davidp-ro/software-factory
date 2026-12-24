import type { ItemRow } from "../store";
import { pushes, writesToGitHub } from "./outward";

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

export const OPEN_PR_TOOL = "mcp__factory__open_pr";

/**
 * Why a tool call waits for the user, or null when it does not. An item that does not advance by itself asks
 * before it opens a PR or changes anything else on GitHub, and before it pushes while in Discuss.
 */
export function heldBack(item: Stage, toolName: string, input: Record<string, unknown>): string | null {
  if (advances(item)) return null;
  const discuss = item.mode === "discuss";
  const command = toolName === "Bash" ? String(input.command ?? "") : "";
  if (toolName !== OPEN_PR_TOOL && !writesToGitHub(command) && !(discuss && pushes(command))) return null;
  return discuss ? "This item is in Discuss." : "Auto-advance is off for this item.";
}
