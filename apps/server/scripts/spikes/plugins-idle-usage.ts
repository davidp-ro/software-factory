// Spike: inline enabledPlugins denylist + usage call on a query that never sends a prompt.
import { query } from "@anthropic-ai/claude-agent-sdk";

async function* never(): AsyncGenerator<never> {
  await new Promise(() => {});
}

for (const disable of [false, true]) {
  const q = query({
    prompt: never(),
    options: {
      cwd: "/tmp",
      settings: disable ? { enabledPlugins: { "superpowers@claude-plugins-official": false } } : undefined,
    },
  });
  const init = await q.initializationResult();
  const cmds = await q.supportedCommands();
  const agents = await q.supportedAgents();
  const mcp = await q.mcpServerStatus();
  const u = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
  console.log(`--- superpowers disabled=${disable}`);
  console.log(
    "superpowers skills:",
    cmds.filter((c: any) => c.name.includes("superpowers")).length,
    "of",
    cmds.length,
  );
  console.log(
    "agents:",
    agents
      .map((a: any) => a.name)
      .join(", ")
      .slice(0, 300),
  );
  console.log("mcp:", mcp.map((s: any) => `${s.name}:${s.status}`).join(", "));
  console.log("usage 5h:", u.rate_limits?.five_hour?.utilization, "session cost:", u.session.total_cost_usd);
  console.log("init keys:", Object.keys(init).join(","));
  q.close();
}
process.exit(0);
