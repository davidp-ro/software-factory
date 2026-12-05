// Spike: close the process while AskUserQuestion is pending, then answer by resume. Also probe usage + accountInfo.
import { randomUUID } from "node:crypto";
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

function inputQueue() {
  const queue: SDKUserMessage[] = [];
  let wake: (() => void) | null = null;
  async function* gen(): AsyncGenerator<SDKUserMessage> {
    while (true) {
      while (queue.length) yield queue.shift()!;
      await new Promise<void>((r) => (wake = r));
    }
  }
  return {
    gen,
    push(text: string) {
      queue.push({
        type: "user",
        message: { role: "user", content: text },
        parent_tool_use_id: null,
        session_id: "",
      } as SDKUserMessage);
      wake?.();
    },
  };
}

const sessionId = randomUUID();
const cwd = "/tmp";
const a = inputQueue();
a.push(
  "Ask me one question with AskUserQuestion: favourite colour, options red/blue. After I answer, reply with only the word I chose in uppercase.",
);
let pendingQuestion = "";
const q1 = query({
  prompt: a.gen(),
  options: {
    cwd,
    model: "haiku",
    sessionId,
    settingSources: [],
    canUseTool: async (name, input) => {
      if (name === "AskUserQuestion") {
        pendingQuestion = (input as any).questions[0].question;
        console.log("[q1] question pending:", pendingQuestion, "-> closing process");
        setTimeout(() => q1.close(), 100);
        return new Promise(() => {});
      }
      return { behavior: "allow", updatedInput: input };
    },
  },
});
try {
  for await (const m of q1) if (m.type === "result") console.log("[q1 result]", m.subtype);
} catch (e) {
  console.log("[q1 ended with error]", (e as Error).message.slice(0, 200));
}
console.log("[q1] loop exited");

const b = inputQueue();
b.push(
  `(The factory was restarted while your question was pending.) You asked: "${pendingQuestion}". My answer: blue. Continue.`,
);
const q2 = query({
  prompt: b.gen(),
  options: {
    cwd,
    model: "haiku",
    resume: sessionId,
    settingSources: [],
    canUseTool: async (_n, i) => ({ behavior: "allow", updatedInput: i }),
  },
});
let first = true;
for await (const m of q2) {
  if (first) {
    first = false;
    try {
      const u = await q2.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
      console.log(
        "[usage]",
        JSON.stringify({ sub: u.subscription_type, avail: u.rate_limits_available, rl: u.rate_limits }).slice(
          0,
          900,
        ),
      );
      const acc = await q2.accountInfo();
      console.log("[account]", JSON.stringify(acc).slice(0, 300));
      const models = await q2.supportedModels();
      console.log(
        "[models]",
        JSON.stringify(
          models.map((x: any) => ({
            v: x.value,
            d: x.displayName,
            e: x.supportedEffortLevels ?? x.supportsEffort,
          })),
        ).slice(0, 900),
      );
    } catch (e) {
      console.log("[usage error]", (e as Error).message);
    }
  }
  if (m.type === "assistant")
    for (const bl of m.message.content as any[]) if (bl.type === "text") console.log("[q2 text]", bl.text);
  if (m.type === "result") {
    console.log(
      "[q2 result]",
      m.subtype,
      m.session_id === sessionId ? "same session" : `new session ${m.session_id}`,
    );
    break;
  }
}
process.exit(0);
