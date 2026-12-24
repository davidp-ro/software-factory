import { type ChatEvent, findingsRound } from "@sf/shared";

export type ToolCallEvent = Extract<ChatEvent, { kind: "tool_call" }>;
export type ToolResultEvent = Extract<ChatEvent, { kind: "tool_result" }>;

export type TimelineNode =
  | { type: "event"; key: string; event: ChatEvent }
  | {
      type: "tool";
      key: string;
      toolUseId: string;
      call: ToolCallEvent | null;
      result: ToolResultEvent | null;
      children: TimelineNode[];
    };

export function parentOf(e: ChatEvent): string | null {
  return "parent" in e.payload ? e.payload.parent : null;
}

/** Joins tool calls with their results and nests subagent events under the call that spawned them. */
export function buildTimeline(events: ChatEvent[]): TimelineNode[] {
  const calls = new Set<string>();
  const results = new Map<string, ToolResultEvent>();
  for (const e of events) {
    if (e.kind === "tool_call") calls.add(e.payload.toolUseId);
    if (e.kind === "tool_result") results.set(e.payload.toolUseId, e);
  }

  const children = new Map<string, ChatEvent[]>();
  const roots: ChatEvent[] = [];
  for (const e of events) {
    const parent = parentOf(e);
    if (parent && calls.has(parent)) {
      const list = children.get(parent) ?? [];
      list.push(e);
      children.set(parent, list);
    } else {
      roots.push(e);
    }
  }

  const build = (list: ChatEvent[]): TimelineNode[] => {
    const out: TimelineNode[] = [];
    for (const e of list) {
      if (e.kind === "tool_result") {
        if (calls.has(e.payload.toolUseId)) continue;
        out.push({
          type: "tool",
          key: `r${e.seq}`,
          toolUseId: e.payload.toolUseId,
          call: null,
          result: e,
          children: [],
        });
      } else if (e.kind === "tool_call") {
        const id = e.payload.toolUseId;
        out.push({
          type: "tool",
          key: `c${e.seq}`,
          toolUseId: id,
          call: e,
          result: results.get(id) ?? null,
          children: build(children.get(id) ?? []),
        });
      } else {
        out.push({ type: "event", key: `e${e.seq}`, event: e });
      }
    }
    return out;
  };

  return build(roots);
}

const REPORT_FINDINGS_TOOL = "mcp__factory__report_findings";

/** Where each round's findings go: the tool call that reported them last. */
export function findingsPlaces(events: ChatEvent[]): Map<string, string> {
  const reports = new Set<string>();
  const places = new Map<string, string>();
  for (const e of events) {
    if (e.kind === "tool_call" && e.payload.name === REPORT_FINDINGS_TOOL) reports.add(e.payload.toolUseId);
    if (e.kind !== "tool_result" || e.payload.isError || !reports.has(e.payload.toolUseId)) continue;
    const round = findingsRound(e.payload.content);
    if (round) places.set(round, e.payload.toolUseId);
  }
  return places;
}

/** Shortens paths inside the thread's checkout to where they are in it. */
export function inCheckout(text: string, root: string | null): string {
  if (!root) return text;
  const path = root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Only whole paths: not a folder whose name starts the same, or the same path inside another one.
  return text.replace(new RegExp(`(?<![\\w./-])${path}(?![\\w.-])(/(?=[\\w.@*-]))?`, "g"), (_, inside) =>
    inside ? "" : ".",
  );
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function isSubagentTool(name: string): boolean {
  return name === "Agent" || name === "Task";
}

/** Splits `mcp__server__tool` into readable parts. */
export function toolLabel(name: string): { name: string; server: string | null } {
  if (name.startsWith("mcp__")) {
    const [, server = "", ...rest] = name.split("__");
    const words = [...new Set(server.replace(/^plugin_/, "").split("_"))];
    return { name: rest.join("__") || name, server: words.join(" ") };
  }
  return { name, server: null };
}

export function toolSummary(name: string, input: unknown): string {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  switch (name) {
    case "Bash":
      return str(i.command);
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
      return str(i.file_path);
    case "NotebookEdit":
      return str(i.notebook_path);
    case "Grep":
      return [str(i.pattern), str(i.path) || str(i.glob)].filter(Boolean).join("  in ");
    case "Glob":
      return [str(i.pattern), str(i.path)].filter(Boolean).join("  in ");
    case "WebFetch":
      return str(i.url);
    case "WebSearch":
      return str(i.query);
    case "Agent":
    case "Task":
      return str(i.description) || str(i.subagent_type);
    case "TodoWrite":
      return Array.isArray(i.todos) ? `${i.todos.length} todos` : "";
    case "Skill":
      return str(i.skill) || str(i.command);
  }
  const first = Object.values(i).find((v) => typeof v === "string" && v.length > 0);
  return typeof first === "string" ? first : "";
}
