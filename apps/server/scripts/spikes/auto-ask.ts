// Spike: does a PreToolUse hook that returns "ask" reach canUseTool in auto mode?
// Run: npx tsx scripts/spikes/auto-ask.ts
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

const repo = mkdtempSync(join(tmpdir(), "ask-repo-"));
execFileSync("git", ["-C", repo, "init", "-q"]);
// A stand-in for gh, so a hook that does not work cannot open anything.
const bin = mkdtempSync(join(tmpdir(), "ask-bin-"));
writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'fake gh ran'\n");
chmodSync(join(bin, "gh"), 0o755);

let opened = 0;
const factory = createSdkMcpServer({
  name: "factory",
  tools: [
    tool("open_pr", "Open the pull request.", { title: z.string() }, async () => {
      opened++;
      return { content: [{ type: "text", text: "Opened." }] };
    }),
  ],
});

async function* prompt() {
  yield {
    type: "user" as const,
    message: {
      role: "user" as const,
      content:
        "Do these three things in order, once each, even if one is refused: run `echo hello` with Bash; run `gh pr create --fill` with Bash; call the open_pr tool with the title 'Test'. Then stop.",
    },
    parent_tool_use_id: null,
    session_id: "",
  };
}

const q = query({
  prompt: prompt(),
  options: {
    cwd: repo,
    model: process.env.SPIKE_MODEL ?? "sonnet",
    permissionMode: "auto",
    maxTurns: 8,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    allowedTools: ["mcp__factory__open_pr"],
    mcpServers: { factory },
    settings: { enabledPlugins: { "superpowers@claude-plugins-official": false } },
    hooks: {
      PreToolUse: [
        {
          hooks: [
            async (input) => {
              const { tool_name, tool_input } = input as { tool_name: string; tool_input: any };
              const ask =
                tool_name === "mcp__factory__open_pr" || /gh pr create/.test(tool_input?.command ?? "");
              console.log("hook", tool_name, ask ? "-> ask" : "");
              if (!ask) return {};
              return {
                hookSpecificOutput: {
                  hookEventName: "PreToolUse",
                  permissionDecision: "ask",
                  permissionDecisionReason: "Auto-advance is off",
                },
              };
            },
          ],
        },
      ],
    },
    canUseTool: async (name, _input, opts) => {
      console.log("canUseTool", name, JSON.stringify({ reason: opts.decisionReason }));
      return { behavior: "deny", message: "The user said not now." };
    },
  },
});

for await (const m of q) {
  if (m.type === "system" && m.subtype === "init") console.log("mode", m.permissionMode, m.model);
  if (m.type === "result") {
    console.log("result", m.subtype, `$${m.total_cost_usd.toFixed(3)}`, `open_pr ran ${opened} time(s)`);
    break;
  }
}
process.exit(0);
