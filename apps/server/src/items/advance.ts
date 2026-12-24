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

/**
 * What an item that already waits does when auto-advance is turned on: move to a stage, get asked for its PR, or
 * nothing.
 */
export function whenTurnedOn(
  item: Stage & Pick<ItemRow, "status" | "pr_id" | "plan_approved_at">,
): "refinement" | "implement" | "nudge" | null {
  if (!advances(item) || item.status !== "idle" || item.mode === "refinement") return null;
  if (item.pr_id) return "refinement";
  if (item.mode === "implement") return "nudge";
  return item.plan_approved_at ? "implement" : null;
}

export const OPEN_PR_TOOL = "mcp__factory__open_pr";
export const PR_DESCRIPTION_TOOL = "mcp__factory__update_pr_description";
export const REQUEST_REVIEW_TOOL = "mcp__factory__request_review";
const FACTORY_WRITES = new Set([OPEN_PR_TOOL, PR_DESCRIPTION_TOOL, REQUEST_REVIEW_TOOL]);

const COMMAND_TOOLS = new Set(["Bash", "Monitor"]);

/** Whether a tool changes something on GitHub: the factory's own, or another MCP server's judged by its name. */
function changesGitHub(toolName: string): boolean {
  if (FACTORY_WRITES.has(toolName)) return true;
  const [prefix, server = "", ...rest] = toolName.split("__");
  if (prefix !== "mcp") return false;
  const name = rest
    .join("_")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase();
  if (!/github/i.test(server) && !name.includes("pull_request")) return false;
  return !/^(get|list|search|read)_|^(?!mark_).*_(get|list|read)$/.test(name);
}

/**
 * Why a tool call waits for the user, or null when it does not. An item that does not advance by itself asks
 * before it opens a PR or changes anything else on GitHub, and before it pushes while in Discuss.
 */
export function heldBack(item: Stage, toolName: string, input: Record<string, unknown>): string | null {
  if (advances(item)) return null;
  const discuss = item.mode === "discuss";
  const command = COMMAND_TOOLS.has(toolName) ? String(input.command ?? "") : "";
  if (!changesGitHub(toolName) && !writesToGitHub(command) && !(discuss && pushes(command))) return null;
  return discuss ? "This item is in Discuss." : "Auto-advance is off for this item.";
}
