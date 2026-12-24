import { query } from "@anthropic-ai/claude-agent-sdk";
import { LINEAR_STATUS_TOOLS } from "../agents/linear-tools";
import { pluginSettings } from "../agents/plugins";
import { childEnv } from "../exec";
import { registerJob } from "../jobs";
import { getItemRow, getSettings, getWorkspace, itemThread, notice } from "../store";

/** Moves the Linear issue to the workspace's "started" or "review" status, only forward and only if different. */
registerJob("linear_status", async ({ itemId, target }: { itemId: string; target: "started" | "review" }) => {
  const item = getItemRow(itemId);
  const ws = getWorkspace(item.workspace_id);
  const statusName = ws.linearStatusMap[target];
  const prompt = `Linear issue ${item.linear_key}: make sure its status is "${statusName}".
1. RetrieveEntities (type Issue) to read its id, current status and team.
2. If the status is already "${statusName}", or it is further along the workflow (for example a review, done, completed or canceled type state${target === "started" ? ", or any in-review state" : ""}), change nothing.
3. Otherwise read the team's issueStates (RetrieveEntities, type Team) and set the one named "${statusName}" with UpdateIssue (state by id). If the team has no status with exactly that name, pick the closest one of type ${target === "started" ? "started" : "started (a review-like state)"}.
Reply with one line: the final status and whether you changed it.`;
  const settings = getSettings();
  const q = query({
    prompt,
    options: {
      cwd: ws.repoPath,
      env: childEnv,
      model: settings.defaults.prep.model,
      effort: "low",
      permissionMode: "dontAsk",
      allowedTools: LINEAR_STATUS_TOOLS,
      disallowedTools: [
        "Bash",
        "Edit",
        "Write",
        "NotebookEdit",
        "Agent",
        "Task",
        "WebFetch",
        "WebSearch",
        "AskUserQuestion",
      ],
      settings: pluginSettings(settings.pluginDenylist, undefined),
      maxTurns: 10,
    },
  });
  let summary = "";
  for await (const m of q) {
    if (m.type === "result") {
      if (m.subtype !== "success") throw new Error(`Linear sync failed: ${m.subtype}`);
      summary = m.result;
    }
  }
  notice(itemThread(itemId), "info", `Linear: ${summary.trim().split("\n")[0]}`);
});
