import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ThreadId } from "@sf/shared";
import { bus } from "../bus";
import { appendEvent, notice, setActivity } from "../store";
import { truncate } from "../util";

const MAX_RESULT_CHARS = 32_000;

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b: any) => {
        if (b?.type === "text") return b.text;
        if (b?.type === "image") return "[image]";
        if (b?.type === "tool_reference") return `[tool ${b.tool_name}]`;
        return JSON.stringify(b);
      })
      .join("\n");
  }
  return content == null ? "" : JSON.stringify(content);
}

/** One-line description of a tool call for activity lines and approval cards. */
export function summarizeTool(name: string, input: any): string {
  if (!input || typeof input !== "object") return name;
  if (name === "Bash") return `Bash: ${String(input.command ?? "").split("\n")[0]}`;
  if (["Read", "Write", "Edit", "NotebookEdit"].includes(name))
    return `${name}: ${input.file_path ?? input.notebook_path ?? ""}`;
  if (name === "Grep" || name === "Glob") return `${name}: ${input.pattern ?? ""}`;
  if (name === "Agent" || name === "Task") return `Agent: ${input.description ?? input.subagent_type ?? ""}`;
  if (name === "WebFetch") return `WebFetch: ${input.url ?? ""}`;
  if (name === "WebSearch") return `WebSearch: ${input.query ?? ""}`;
  if (name === "mcp__factory__open_pr") return `Open PR: ${input.title ?? ""}`;
  if (name === "mcp__factory__update_pr_description") return "Update the PR description";
  if (name === "mcp__factory__request_review")
    return `Request a review from ${[input.reviewers ?? []]
      .flat()
      .map((r) => `@${r}`)
      .join(", ")}`;
  if (name === "mcp__factory__start_implementation")
    return `Start work: ${String(input.linear ?? input.description ?? "").split("\n")[0]}`;
  if (name.startsWith("mcp__")) return name.replace(/^mcp__/, "").replace(/__/g, ": ");
  return name;
}

export interface MapperHooks {
  onInit(msg: Extract<SDKMessage, { type: "system"; subtype: "init" }>): void;
  onPermissionMode(mode: string): void;
  onRunState(state: "idle" | "running" | "requires_action"): void;
  onResult(msg: Extract<SDKMessage, { type: "result" }>): void;
  onRateLimit(info: any): void;
  onToolCall(name: string, input: any, toolUseId: string): void;
}

/** Maps SDK messages into the persisted event log plus ephemeral stream deltas. */
export function mapMessage(thread: ThreadId, sessionId: string, m: SDKMessage, hooks: MapperHooks) {
  switch (m.type) {
    case "assistant": {
      const parent = m.parent_tool_use_id ?? null;
      for (const block of m.message.content as any[]) {
        if (block.type === "text" && block.text) {
          appendEvent(thread, sessionId, "assistant_text", { text: block.text, parent });
        } else if (block.type === "thinking" && block.thinking) {
          appendEvent(thread, sessionId, "thinking", { text: block.thinking, parent });
        } else if (block.type === "tool_use") {
          appendEvent(thread, sessionId, "tool_call", {
            toolUseId: block.id,
            name: block.name,
            input: block.input,
            parent,
          });
          if (!parent) setActivity(thread, summarizeTool(block.name, block.input));
          hooks.onToolCall(block.name, block.input, block.id);
        }
      }
      if (m.error) notice(thread, "warn", `Assistant error: ${m.error}`);
      return;
    }
    case "user": {
      const content = (m.message as any).content;
      if (!Array.isArray(content)) return;
      for (const block of content) {
        if (block.type !== "tool_result") continue;
        appendEvent(thread, sessionId, "tool_result", {
          toolUseId: block.tool_use_id,
          content: truncate(resultText(block.content), MAX_RESULT_CHARS),
          isError: !!block.is_error,
          parent: m.parent_tool_use_id ?? null,
        });
      }
      return;
    }
    case "stream_event": {
      const ev = m.event as any;
      if (ev.type !== "content_block_delta") return;
      const parent = m.parent_tool_use_id ?? null;
      if (ev.delta?.type === "text_delta") {
        bus.publish({ type: "delta", thread, sessionId, parent, text: ev.delta.text, kind: "text" });
      } else if (ev.delta?.type === "thinking_delta" && ev.delta.thinking) {
        bus.publish({ type: "delta", thread, sessionId, parent, text: ev.delta.thinking, kind: "thinking" });
      }
      return;
    }
    case "result": {
      const errors = "errors" in m ? m.errors : [];
      appendEvent(thread, sessionId, "result", {
        subtype: m.subtype,
        isError: m.is_error,
        costUsd: m.total_cost_usd,
        durationMs: m.duration_ms,
        numTurns: m.num_turns,
        terminalReason: ((m as any).terminal_reason as string | undefined) ?? null,
        errors,
      });
      setActivity(thread, null);
      hooks.onResult(m);
      return;
    }
    case "rate_limit_event":
      hooks.onRateLimit(m.rate_limit_info);
      return;
    case "tool_progress":
      if (!m.parent_tool_use_id && m.elapsed_time_seconds > 5) {
        setActivity(thread, `${m.tool_name} (${Math.round(m.elapsed_time_seconds)}s)`);
      }
      return;
    case "system": {
      const s = m as any;
      switch (s.subtype) {
        case "init":
          hooks.onInit(s);
          return;
        case "status":
          if (s.permissionMode) hooks.onPermissionMode(s.permissionMode);
          return;
        case "session_state_changed":
          hooks.onRunState(s.state);
          return;
        case "compact_boundary":
          notice(thread, "info", `Context compacted (${s.compact_metadata?.trigger ?? "auto"})`);
          return;
        case "permission_denied":
          notice(thread, "warn", `Denied ${s.tool_name}: ${s.message}`, s.decision_reason ?? undefined);
          return;
        case "api_retry":
          setActivity(thread, `API retry ${s.attempt}/${s.max_retries} (${s.error})`);
          return;
        case "task_started":
          if (s.description) setActivity(thread, `Subagent: ${s.description}`);
          return;
        case "session_writes_lost":
          notice(thread, "error", "Claude Code could not write the session transcript (disk full?)");
          return;
        default:
          return;
      }
    }
    default:
      return;
  }
}
