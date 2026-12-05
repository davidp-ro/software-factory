// Spike: plan mode, AskUserQuestion round trip, ExitPlanMode shape, mode after approval.

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

const dir = `/tmp/sf-spike-${Date.now()}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/math.ts`, "export const add = (a: number, b: number) => a + b;\n");
execFileSync("git", ["init", "-q"], { cwd: dir });

const queue: SDKUserMessage[] = [];
let wake: (() => void) | null = null;
async function* input(): AsyncGenerator<SDKUserMessage> {
  while (true) {
    while (queue.length) yield queue.shift()!;
    await new Promise<void>((r) => (wake = r));
  }
}
const push = (text: string) => {
  queue.push({
    type: "user",
    message: { role: "user", content: text },
    parent_tool_use_id: null,
    session_id: "",
  } as SDKUserMessage);
  wake?.();
};

const sessionId = randomUUID();
push(
  "Plan adding a `subtract` function to math.ts. Before planning, ask me exactly one clarifying question with AskUserQuestion about naming (sub vs subtract). Then present the plan with ExitPlanMode. Keep everything very short.",
);

const q = query({
  prompt: input(),
  options: {
    cwd: dir,
    model: "haiku",
    sessionId,
    permissionMode: "plan",
    settingSources: [],
    canUseTool: async (toolName, toolInput, opts) => {
      console.log(
        "\n[canUseTool]",
        toolName,
        JSON.stringify(toolInput).slice(0, 600),
        "toolUseID=",
        (opts as any).toolUseID,
      );
      if (toolName === "AskUserQuestion") {
        const qs = (toolInput as any).questions;
        return {
          behavior: "allow",
          updatedInput: { questions: qs, answers: { [qs[0].question]: "subtract" } },
        };
      }
      if (toolName === "ExitPlanMode") {
        const r = await q.setPermissionMode("acceptEdits");
        console.log("[setPermissionMode ->]", JSON.stringify(r));
        return { behavior: "allow", updatedInput: toolInput };
      }
      return { behavior: "allow", updatedInput: toolInput };
    },
  },
});

for await (const m of q) {
  const t = m.type + ("subtype" in m && m.subtype ? `/${m.subtype}` : "");
  if (m.type === "assistant") {
    for (const b of m.message.content as any[])
      console.log(
        `[${t}] ${b.type}`,
        b.type === "text"
          ? b.text.slice(0, 200)
          : b.type === "tool_use"
            ? `${b.name} ${JSON.stringify(b.input).slice(0, 300)}`
            : "",
      );
  } else if (m.type === "user") {
    for (const b of (m.message.content as any[]) ?? [])
      if (b.type === "tool_result")
        console.log(`[${t}] tool_result`, JSON.stringify(b.content).slice(0, 400));
  } else if (m.type === "system") {
    console.log(`[${t}]`, JSON.stringify(m).slice(0, 300));
  } else if (m.type === "result") {
    console.log(`[${t}]`, JSON.stringify(m).slice(0, 500));
    break;
  } else console.log(`[${t}]`);
}
console.log("dir:", dir, "session:", sessionId);
console.log(execFileSync("cat", [`${dir}/math.ts`]).toString());
process.exit(0);
