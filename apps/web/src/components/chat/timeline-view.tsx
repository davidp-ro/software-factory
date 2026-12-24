import type { ChatEvent, ThreadId } from "@sf/shared";
import {
  Bot,
  ChevronRight,
  CircleAlert,
  FilePen,
  FileText,
  Globe,
  Info,
  ListChecks,
  Plug,
  Search,
  Terminal,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { cx, formatCost, formatDuration } from "../../lib/format";
import type { Delta } from "../../lib/live";
import { LOOK } from "../../lib/look";
import { MODE_LABEL } from "../../lib/status";
import { InteractionCard } from "../interactions/interaction-card";
import { Markdown } from "../markdown";
import { copy, fileEntries, type OpenTarget, threadTarget } from "../menus";
import { Spinner } from "../ui/bits";
import { ContextMenu, type MenuEntry } from "../ui/context-menu";
import { parseStartResults, START_TOOLS, StartCard } from "./start-card";
import { isSubagentTool, type TimelineNode, toolLabel, toolSummary } from "./timeline";

interface Ctx {
  deltas: Delta[];
  running: boolean;
  target: OpenTarget;
}

export function TimelineView({
  thread,
  nodes,
  deltas,
  running,
}: {
  thread: ThreadId;
  nodes: TimelineNode[];
  deltas: Delta[];
  running: boolean;
}) {
  const ctx = { deltas, running, target: threadTarget(thread) };
  return (
    <div className="flex flex-col gap-3">
      <NodeList nodes={nodes} ctx={ctx} />
      <DeltaList deltas={deltas.filter((d) => d.parent === null)} />
    </div>
  );
}

/** Subagents and started work get their own block; other tool calls group together. */
function isPlainTool(n: TimelineNode | undefined): boolean {
  if (n?.type !== "tool") return false;
  const name = n.call?.payload.name ?? "";
  return !isSubagentTool(name) && !START_TOOLS.has(name);
}

/** Runs of plain tool calls render as one tight block so they read as a single step. */
function NodeList({ nodes, ctx }: { nodes: TimelineNode[]; ctx: Ctx }) {
  const groups: TimelineNode[][] = [];
  for (const n of nodes) {
    const plainTool = isPlainTool(n);
    const last = groups.at(-1);
    const lastIsTools = isPlainTool(last?.[0]);
    if (plainTool && last && lastIsTools) last.push(n);
    else groups.push([n]);
  }
  return groups.map((g) =>
    g.length === 1 ? (
      <NodeView key={g[0]!.key} node={g[0]!} ctx={ctx} />
    ) : LOOK === "quiet" ? (
      <ToolGroup key={g[0]!.key} nodes={g} ctx={ctx} />
    ) : (
      <div key={g[0]!.key} className="flex flex-col">
        {g.map((n) => (
          <NodeView key={n.key} node={n} ctx={ctx} />
        ))}
      </div>
    ),
  );
}

const STEP_KIND: Record<string, string> = {
  Bash: "ran",
  Read: "read",
  Write: "edited",
  Edit: "edited",
  MultiEdit: "edited",
  NotebookEdit: "edited",
  Grep: "searched",
  Glob: "searched",
};
const STEP_TEXT: Record<string, (n: number) => string> = {
  read: (n) => `read ${n === 1 ? "a file" : `${n} files`}`,
  searched: (n) => (n === 1 ? "searched once" : `searched ${n} times`),
  edited: (n) => `made ${n === 1 ? "an edit" : `${n} edits`}`,
  ran: (n) => `ran ${n === 1 ? "a command" : `${n} commands`}`,
  other: (n) => `used ${n === 1 ? "a tool" : `${n} tools`}`,
};

/** A run of tool calls as one sentence, with the calls behind it. */
function ToolGroup({ nodes, ctx }: { nodes: TimelineNode[]; ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  const tools = nodes.filter((n) => n.type === "tool");
  const counts = new Map<string, number>();
  for (const n of tools) {
    const kind = STEP_KIND[n.call?.payload.name ?? ""] ?? "other";
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const text = [...counts].map(([kind, n]) => STEP_TEXT[kind]!(n)).join(", ");
  const failed = tools.filter((n) => n.result?.payload.isError).length;
  const pending = ctx.running && tools.some((n) => !n.result);
  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-muted hover:text-fg"
      >
        <span>{text.charAt(0).toUpperCase() + text.slice(1)}</span>
        {failed > 0 && <span className="text-err">{failed} failed</span>}
        {pending && <Spinner className="text-run" />}
        <ChevronRight size={12} className={cx("text-faint transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="mt-1 flex flex-col">
          {nodes.map((n) => (
            <NodeView key={n.key} node={n} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  );
}

function NodeView({ node, ctx }: { node: TimelineNode; ctx: Ctx }) {
  if (node.type === "tool") {
    const name = node.call?.payload.name ?? "";
    if (START_TOOLS.has(name) && !node.result?.payload.isError) {
      const content = node.result?.payload.content;
      const results = content === undefined ? [] : parseStartResults(content);
      if (results) return <StartCard name={name} results={results} pending={!node.result && ctx.running} />;
    }
    return <ToolRow node={node} ctx={ctx} />;
  }
  return <EventRow event={node.event} />;
}

export function DeltaList({ deltas }: { deltas: Delta[] }) {
  return deltas.map((d) =>
    d.kind === "thinking" ? (
      <div key={d.key} className="line-clamp-4 border-l-2 border-line pl-3 text-xs text-faint italic">
        {d.text}
      </div>
    ) : (
      <div key={d.key} className="streaming-caret">
        <Markdown text={d.text} className="inline-block w-full text-sm" />
      </div>
    ),
  );
}

function EventRow({ event }: { event: ChatEvent }) {
  switch (event.kind) {
    case "user_text":
      return event.payload.source === "user" ? (
        <div className="flex justify-end">
          <ContextMenu items={[copy("Copy message", event.payload.text, "message")]}>
            <div className="max-w-[82%] rounded-lg rounded-br-sm border border-line bg-raised px-3 py-2 text-sm la:rounded-[3px] la:border-transparent lb:border-transparent">
              <Markdown text={event.payload.text} />
            </div>
          </ContextMenu>
        </div>
      ) : (
        <FactoryMessage text={event.payload.text} />
      );
    case "assistant_text":
      return (
        <ContextMenu items={[copy("Copy message", event.payload.text, "message")]}>
          <div>
            <Markdown text={event.payload.text} className="text-sm" />
          </div>
        </ContextMenu>
      );
    case "thinking":
      return event.payload.text.trim() ? <Thinking text={event.payload.text} /> : null;
    case "result":
      return <ResultRow payload={event.payload} />;
    case "mode_change":
      return (
        <SystemRow>
          {event.payload.mode ? `Switched to ${MODE_LABEL[event.payload.mode]}` : "Permission mode changed"}
          <span className="font-mono text-faint">{event.payload.permissionMode}</span>
        </SystemRow>
      );
    case "session_start": {
      const p = event.payload;
      return (
        <SystemRow>
          {p.resumed ? "Resumed" : "Started"} {p.role} session
          {p.model && <span className="font-mono text-faint">{p.model}</span>}
          {p.effort && <span className="font-mono text-faint">{p.effort}</span>}
        </SystemRow>
      );
    }
    case "notice":
      return <NoticeRow payload={event.payload} />;
    case "interaction":
      return <InteractionCard id={event.payload.interactionId} kind={event.payload.kind} />;
    case "tool_call":
    case "tool_result":
      return null;
  }
}

function SystemRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-center gap-2 text-2xs text-muted", className)}>
      <span className="h-px w-3 bg-line-strong la:hidden lb:hidden" />
      <span className="flex flex-wrap items-center gap-x-2">{children}</span>
    </div>
  );
}

function FactoryMessage({ text }: { text: string }) {
  const long = text.length > (LOOK === "now" ? 480 : 120);
  const [open, setOpen] = useState(!long);
  return (
    <div className="rounded-md border border-dashed border-line-strong px-3 py-2 text-xs text-muted la:rounded-[3px] la:border-0 la:bg-sunken lb:border-0 lb:p-0">
      <div className="mb-1 flex items-center gap-2 text-2xs text-faint">
        <span>Sent by the factory</span>
        {long && (
          <button type="button" className="ml-auto hover:text-fg" onClick={() => setOpen(!open)}>
            {open ? "Show less" : "Show all"}
          </button>
        )}
      </div>
      <div className={cx(!open && "line-clamp-4 la:line-clamp-2 lb:line-clamp-2")}>
        <Markdown text={text} />
      </div>
    </div>
  );
}

function Thinking({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 text-faint hover:text-muted"
      >
        <ChevronRight size={12} className={cx("transition-transform", open && "rotate-90")} />
        Thinking
      </button>
      {open && (
        <div className="mt-1 border-l-2 border-line pl-3 whitespace-pre-wrap text-muted italic">{text}</div>
      )}
    </div>
  );
}

function ResultRow({ payload: p }: { payload: Extract<ChatEvent, { kind: "result" }>["payload"] }) {
  const stats = [formatCost(p.costUsd), formatDuration(p.durationMs), `${p.numTurns} turns`];
  return (
    <div className="flex flex-col gap-1 py-1">
      <div className={cx("flex items-center gap-3 text-2xs", p.isError ? "text-err" : "text-faint")}>
        <span className={cx("h-px flex-1 la:hidden lb:hidden", p.isError ? "bg-err/40" : "bg-line")} />
        <span>{p.isError ? `Turn failed: ${p.terminalReason ?? p.subtype}` : "Turn finished"}</span>
        {stats.map((s) => (
          <span key={s} className="font-mono">
            {s}
          </span>
        ))}
        <span className={cx("h-px flex-1 la:hidden lb:hidden", p.isError ? "bg-err/40" : "bg-line")} />
      </div>
      {p.errors.length > 0 && (
        <ul className="mx-auto max-w-[90%] rounded border border-err/30 bg-err-tint px-3 py-1.5 font-mono text-2xs text-err">
          {p.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NoticeRow({ payload: p }: { payload: Extract<ChatEvent, { kind: "notice" }>["payload"] }) {
  const [open, setOpen] = useState(false);
  const Icon = p.level === "error" ? CircleAlert : p.level === "warn" ? TriangleAlert : Info;
  return (
    <div
      className={cx(
        "rounded border px-2.5 py-1.5 text-xs",
        p.level === "error" && "border-err/30 bg-err-tint text-err",
        p.level === "warn" && "border-warn/30 bg-warn-tint text-warn",
        p.level === "info" && "border-transparent text-muted",
      )}
    >
      <div className="flex items-start gap-2">
        <Icon size={13} className="mt-0.5 shrink-0" />
        <span className="min-w-0 flex-1">{p.text}</span>
        {p.detail && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="shrink-0 text-2xs opacity-70 hover:opacity-100"
          >
            {open ? "Hide details" : "Details"}
          </button>
        )}
      </div>
      {open && p.detail && (
        <pre className="mt-1.5 overflow-x-auto font-mono text-2xs whitespace-pre-wrap">{p.detail}</pre>
      )}
    </div>
  );
}

function toolIcon(name: string) {
  if (name.startsWith("mcp__")) return Plug;
  switch (name) {
    case "Bash":
      return Terminal;
    case "Read":
      return FileText;
    case "Write":
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return FilePen;
    case "Grep":
    case "Glob":
      return Search;
    case "WebFetch":
    case "WebSearch":
      return Globe;
    case "Agent":
    case "Task":
      return Bot;
    case "TodoWrite":
      return ListChecks;
    default:
      return Wrench;
  }
}

function json(v: unknown): string {
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

const RESULT_PREVIEW = 4000;

const FILE_TOOLS = new Set(["Read", "Write", "Edit", "MultiEdit", "NotebookEdit"]);

const lineOf = (v: unknown) => (typeof v === "number" && v > 0 ? Math.floor(v) : null);

function ToolRow({ node, ctx }: { node: Extract<TimelineNode, { type: "tool" }>; ctx: Ctx }) {
  const name = node.call?.payload.name ?? "Tool result";
  const subagent = isSubagentTool(name);
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const label = toolLabel(name);
  const summary = node.call ? toolSummary(name, node.call.payload.input) : "";
  const Icon = toolIcon(name);
  const result = node.result?.payload;
  const pending = !result && ctx.running;
  const childDeltas = ctx.deltas.filter((d) => d.parent === node.toolUseId);
  const content = result?.content ?? "";
  const input = (node.call?.payload.input ?? {}) as Record<string, unknown>;
  const menu: MenuEntry[] = [
    ...fileEntries(ctx.target, FILE_TOOLS.has(name) ? summary : null, lineOf(input.offset)),
    "-",
    name === "Bash" && copy("Copy command", summary, "command"),
    node.call && copy("Copy input", json(node.call.payload.input), "input"),
    copy(subagent ? "Copy what it returned" : "Copy result", content, "result"),
  ];

  return (
    <div className={cx("text-xs", subagent && "rounded-md border border-line bg-panel")}>
      <ContextMenu items={menu}>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className={cx(
            "group flex w-full min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-raised la:-ml-[22px] la:w-[calc(100%+22px)] la:py-0.5",
            subagent && "px-2.5 py-1.5",
          )}
        >
          <ChevronRight
            size={12}
            className={cx(
              "shrink-0 text-faint transition-transform la:opacity-0 la:group-hover:opacity-100 la:group-focus-visible:opacity-100",
              open && "rotate-90 la:opacity-100",
            )}
          />
          <Icon size={13} className={cx("shrink-0", result?.isError ? "text-err" : "text-muted")} />
          <span className="shrink-0 font-medium text-fg">{label.name}</span>
          {label.server && <span className="shrink-0 text-faint">{label.server}</span>}
          <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted">{summary}</span>
          {subagent && node.children.length > 0 && (
            <span className="shrink-0 text-2xs text-faint">{node.children.length} steps</span>
          )}
          {pending && <Spinner className="text-run" />}
          {result?.isError && <span className="shrink-0 text-2xs text-err">failed</span>}
        </button>
      </ContextMenu>
      {open && (
        <div className={cx("mt-1 mb-1 flex flex-col gap-2", subagent ? "px-3 pb-2" : "ml-[30px]")}>
          {!subagent && node.call && <CodeBlock label="Input">{json(node.call.payload.input)}</CodeBlock>}
          {subagent && (
            <div className="flex flex-col gap-3 border-l-2 border-line pl-3">
              <NodeList nodes={node.children} ctx={ctx} />
              <DeltaList deltas={childDeltas} />
            </div>
          )}
          {result && (
            <CodeBlock label={subagent ? "Returned" : "Result"} error={result.isError}>
              {full ? content : content.slice(0, RESULT_PREVIEW)}
              {!full && content.length > RESULT_PREVIEW && (
                <button
                  type="button"
                  className="mt-1 block text-impl hover:underline"
                  onClick={() => setFull(true)}
                >
                  Show {content.length - RESULT_PREVIEW} more characters
                </button>
              )}
            </CodeBlock>
          )}
        </div>
      )}
    </div>
  );
}

function CodeBlock({ label, error, children }: { label: string; error?: boolean; children: ReactNode }) {
  return (
    <div>
      <div className={cx("mb-0.5 text-2xs", error ? "text-err" : "text-faint")}>{label}</div>
      <pre
        className={cx(
          "max-h-80 overflow-auto rounded border bg-sunken px-2.5 py-1.5 font-mono text-2xs leading-4 whitespace-pre-wrap",
          error ? "border-err/30 text-err" : "border-line text-muted",
        )}
      >
        {children}
      </pre>
    </div>
  );
}
