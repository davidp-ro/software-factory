import type { StartResult } from "@sf/shared";
import { Link } from "@tanstack/react-router";
import { GitPullRequest, Hammer } from "lucide-react";
import { cx } from "../../lib/format";
import { Lamp, Spinner } from "../ui/bits";

export const START_TOOLS = new Set(["mcp__factory__start_implementation", "mcp__factory__start_reviews"]);

/** The tool result as a list of outcomes, or null when it isn't the expected shape. */
export function parseStartResults(content: string): StartResult[] | null {
  try {
    const v = JSON.parse(content) as { results?: StartResult[] };
    return Array.isArray(v.results) ? v.results : null;
  } catch {
    return null;
  }
}

const STATUS = {
  started: { tone: "run", text: "Started" },
  exists: { tone: "idle", text: "Already there" },
  failed: { tone: "err", text: "Couldn't start" },
} as const;

/** What the chat started, as links to each item or review. */
export function StartCard({
  name,
  results,
  pending,
}: {
  name: string;
  results: StartResult[];
  pending: boolean;
}) {
  const reviews = name.endsWith("start_reviews");
  const Icon = reviews ? GitPullRequest : Hammer;

  return (
    <div className="rounded-md border border-line bg-panel text-xs">
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-muted">
        <Icon size={13} />
        <span className="font-medium text-fg">{reviews ? "Reviews" : "Work"}</span>
        {pending && <Spinner className="ml-auto text-run" />}
      </div>
      {results.map((r) => {
        const s = STATUS[r.status];
        const isRef = !/\s/.test(r.label);
        const label = <span className={cx("truncate text-fg", isRef && "font-mono")}>{r.label}</span>;
        return (
          <div key={`${r.kind}:${r.ref}`} className="flex items-center gap-2 px-3 py-1.5">
            <Lamp tone={s.tone} />
            {r.id ? (
              r.kind === "item" ? (
                <Link
                  to="/implement/$itemId"
                  params={{ itemId: r.id }}
                  className="min-w-0 truncate hover:underline"
                >
                  {label}
                </Link>
              ) : (
                <Link to="/review/$prId" params={{ prId: r.id }} className="hover:underline">
                  {label}
                </Link>
              )
            ) : (
              label
            )}
            <span className={cx("shrink-0", r.status === "failed" ? "text-err" : "text-muted")}>
              {s.text}
            </span>
            {r.message && <span className="min-w-0 truncate text-faint">{r.message}</span>}
          </div>
        );
      })}
    </div>
  );
}
