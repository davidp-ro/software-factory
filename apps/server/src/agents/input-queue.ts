import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

/** Async iterable fed to `query({ prompt })` so one Claude Code process can take many turns. */
export class InputQueue {
  private items: SDKUserMessage[] = [];
  private wake: (() => void) | null = null;
  private closed = false;

  push(text: string, opts: { shouldQuery?: boolean; priority?: "now" | "next" | "later" } = {}) {
    this.items.push({
      type: "user",
      message: { role: "user", content: text },
      parent_tool_use_id: null,
      ...(opts.shouldQuery === false ? { shouldQuery: false } : {}),
      ...(opts.priority ? { priority: opts.priority } : {}),
    } as SDKUserMessage);
    this.wake?.();
  }

  close() {
    this.closed = true;
    this.wake?.();
  }

  async *generator(): AsyncGenerator<SDKUserMessage> {
    while (!this.closed) {
      while (this.items.length) yield this.items.shift()!;
      if (this.closed) return;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
      this.wake = null;
    }
  }
}
