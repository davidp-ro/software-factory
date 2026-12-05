import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { childEnv } from "../../src/exec";

const cwd = "/tmp/sf-sbx/wt2";
mkdirSync(cwd, { recursive: true });
mkdirSync("/tmp/sf-sbx/ctx", { recursive: true });
writeFileSync(`${cwd}/a.txt`, "hello\n");

const commands = [
  "cat a.txt",
  "head -c 40 ~/.zshrc",
  "head -c 20 ~/.config/gh/hosts.yml >/dev/null && echo readable",
  "gh api user --jq .login",
  "curl -sS -m 5 https://example.com -o /dev/null -w '%{http_code}'",
  "echo x > written.txt && cat written.txt",
  "git log --oneline -2",
];

const q = query({
  prompt: `Run each of these shell commands with the Bash tool, one call per command, exactly as written, then stop:\n${commands.map((c) => `- ${c}`).join("\n")}`,
  options: {
    cwd,
    env: { ...childEnv, GH_TOKEN: process.env.SPIKE_GH_TOKEN },
    model: "haiku",
    settingSources: [],
    permissionMode: "default",
    canUseTool: async (_name, input) => ({ behavior: "allow", updatedInput: input }),
    sandbox: {
      enabled: true,
      autoAllowBashIfSandboxed: false,
      allowUnsandboxedCommands: false,
      filesystem: {
        denyWrite: [cwd],
        allowRead: [
          resolve(import.meta.dirname, "../../../../.git"),
          `${process.env.HOME}/.config/gh`,
          `${process.env.HOME}/.gitconfig`,
        ],
      },
      network: {
        allowedDomains: ["github.com", "api.github.com"],
        allowMachLookup: ["com.apple.trustd.agent", "com.apple.trustd", "com.apple.SecurityServer"],
      },
    },
    settings: { permissions: { blockReadsOutsideWorkingDirectories: true } },
    additionalDirectories: ["/tmp/sf-sbx/ctx"],
    maxTurns: 12,
  },
});

const calls = new Map<string, string>();
for await (const m of q) {
  if (m.type === "assistant") {
    for (const b of m.message.content)
      if (b.type === "tool_use") calls.set(b.id, String((b.input as any).command));
  }
  if (m.type === "user" && Array.isArray(m.message.content)) {
    for (const b of m.message.content as any[]) {
      if (b.type !== "tool_result") continue;
      const out = typeof b.content === "string" ? b.content : JSON.stringify(b.content);
      console.log(
        `$ ${calls.get(b.tool_use_id)}\n  -> ${b.is_error ? "ERROR " : ""}${out.replace(/\s+/g, " ").slice(0, 200)}`,
      );
    }
  }
  if (m.type === "result")
    console.log("result:", m.subtype, m.is_error ? (m as any).errors : "", `$${m.total_cost_usd.toFixed(4)}`);
}
