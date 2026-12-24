import type { Finding, ReviewRound } from "@sf/shared";
import { ChevronRight, ListChecks } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { cx, lineRange } from "../lib/format";
import { useReviewDetail } from "../lib/queries";
import { SEVERITY_TONE, VERDICT_LABEL } from "../lib/status";
import { InlineCode, Markdown } from "./markdown";
import { copy, fileEntries } from "./menus";
import { Chip } from "./ui/bits";
import { Button } from "./ui/button";
import { ContextMenu, type MenuEntry } from "./ui/context-menu";
import { Disclosure } from "./ui/disclosure";

/** Puts text in the message box of the review the findings belong to. */
export const DraftContext = createContext<((text: string) => void) | null>(null);

const OPEN: ReviewRound["status"][] = ["findings_ready", "chatting", "awaiting_confirm"];

/** "finding 3", "findings 1, 2 and 4" */
function numbers(ns: number[]): string {
  const last = ns.at(-1);
  return ns.length > 1 ? `${ns.slice(0, -1).join(", ")} and ${last}` : `${last}`;
}

export function draftRequest(picked: number[], left: number[]): string {
  if (left.length === 0) return "Draft the review with all findings.";
  const what = picked.length > 1 ? "findings" : "finding";
  return `Draft the review with ${what} ${numbers(picked)}. Leave out ${numbers(left)}.`;
}

/** A round's findings, shown where the agent reported them. */
export function FindingsAt({ prId, roundId }: { prId: string; roundId: string }) {
  const { data } = useReviewDetail(prId);
  const round = data?.rounds.find((r) => r.id === roundId);
  if (!data || !round) return null;
  return <FindingsCard round={round} findings={data.findings.filter((f) => f.roundId === roundId)} />;
}

export function FindingsCard({ round, findings }: { round: ReviewRound; findings: Finding[] }) {
  const draft = useContext(DraftContext);
  const [dropped, setDropped] = useState<string[]>([]);
  const list = findings.slice().sort((a, b) => a.ordinal - b.ordinal);
  const pickable = draft !== null && OPEN.includes(round.status) && list.length > 0;
  const picked = list.filter((f) => !dropped.includes(f.id));
  const toggle = (id: string) =>
    setDropped((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <Disclosure
      defaultOpen
      icon={<ListChecks size={13} />}
      title={`Round ${round.roundNo} findings`}
      meta={
        <span className="flex items-center gap-3">
          {round.method === "superpowers" && <span>with superpowers</span>}
          {round.suggestedVerdict && (
            <span>
              suggests <span className="text-fg">{VERDICT_LABEL[round.suggestedVerdict]}</span>
            </span>
          )}
          <span>{list.length}</span>
        </span>
      }
    >
      {round.summary && <Markdown text={round.summary} className="mb-3 text-sm" />}
      <ol className="flex flex-col divide-y divide-line">
        {list.map((f) => (
          <FindingRow
            key={f.id}
            prId={round.prId}
            finding={f}
            picked={picked.includes(f)}
            onPick={pickable ? () => toggle(f.id) : undefined}
          />
        ))}
      </ol>
      {pickable && (
        <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
          <Button
            variant="primary"
            disabled={picked.length === 0}
            onClick={() =>
              draft(
                draftRequest(
                  picked.map((f) => f.ordinal),
                  list.filter((f) => !picked.includes(f)).map((f) => f.ordinal),
                ),
              )
            }
          >
            Draft review
          </Button>
          <span className="text-2xs text-muted">
            {picked.length} of {list.length} selected
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto"
            onClick={() => setDropped(picked.length === 0 ? [] : list.map((f) => f.id))}
          >
            {picked.length === 0 ? "Select all" : "Clear selection"}
          </Button>
        </div>
      )}
    </Disclosure>
  );
}

function FindingRow({
  prId,
  finding: f,
  picked,
  onPick,
}: {
  prId: string;
  finding: Finding;
  picked: boolean;
  onPick?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const lines = lineRange(f.startLine, f.line);
  // Line numbers on the old side don't exist in the PR's checkout.
  const line = f.side === "LEFT" ? null : (f.startLine ?? f.line);
  const menu: MenuEntry[] = [
    ...fileEntries({ kind: "review", id: prId }, f.path, line),
    "-",
    copy("Copy finding", `${f.title}\n\n${f.body}`, "finding"),
    copy("Copy suggested change", f.suggestion, "suggested change"),
  ];
  return (
    <ContextMenu items={menu}>
      <li className="flex items-start gap-2 py-2.5 first:pt-0 last:pb-0">
        {onPick && (
          <input
            type="checkbox"
            checked={picked}
            onChange={onPick}
            aria-label={`Include finding ${f.ordinal}`}
            className="mt-[3px] size-3.5 shrink-0 accent-[var(--focus)]"
          />
        )}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="flex w-full items-start gap-2 text-left"
          >
            <span className="min-w-[1.25em] shrink-0 text-sm text-muted tabular-nums">{f.ordinal}</span>
            <span className="min-w-0 flex-1">
              <span className={cx("text-sm font-medium", onPick && !picked && "text-muted")}>
                <InlineCode text={f.title} />
              </span>
              <span className="mt-0.5 flex min-w-0 items-center gap-2 text-2xs">
                <Chip tone={SEVERITY_TONE[f.severity]}>{f.severity}</Chip>
                {f.path && (
                  <span className="min-w-0 truncate font-mono text-muted">
                    {f.path}
                    {lines && `:${lines}`}
                    {f.side === "LEFT" && <span className="text-faint"> (old)</span>}
                  </span>
                )}
              </span>
            </span>
            <ChevronRight
              size={13}
              className={cx("mt-1 shrink-0 text-faint transition-transform", open && "rotate-90")}
            />
          </button>
          {open && (
            <div className="mt-1.5 ml-[calc(1.25em+8px)] flex flex-col gap-2">
              {f.quotedCode && (
                <pre className="overflow-x-auto rounded border border-line bg-sunken px-2.5 py-1.5 font-mono text-2xs text-muted">
                  {f.quotedCode}
                </pre>
              )}
              <Markdown text={f.body} className="text-sm" />
              {f.suggestion && (
                <div>
                  <div className="mb-0.5 text-2xs text-ok">Suggested change</div>
                  <pre className="overflow-x-auto rounded border border-ok/30 bg-sunken px-2.5 py-1.5 font-mono text-2xs">
                    {f.suggestion}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </li>
    </ContextMenu>
  );
}
