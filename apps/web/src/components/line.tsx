import type { Item, Mode, ReviewPr } from "@sf/shared";
import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { ITEM_STATUS, MODE_LABEL, REVIEW_STATUS, TONE_BG, type Tone } from "../lib/status";

export interface Line {
  stations: string[];
  /** The station the work is at. */
  at: number;
  tone: Tone;
  /** A gate after the current station: it goes no further until the user lets it. */
  held: boolean;
  /** Stations before the current one that the work did not have to pass. */
  optional?: number;
}

const ITEM_STATIONS: Mode[] = ["discuss", "planning", "implement", "refinement"];

export function itemLine(item: Item): Line {
  const at = item.status === "done_merged" ? ITEM_STATIONS.length : ITEM_STATIONS.indexOf(item.mode);
  const over = item.status === "done_merged" || item.status === "closed_unmerged";
  return {
    stations: [...ITEM_STATIONS.map((m) => MODE_LABEL[m]), "Merged"],
    at,
    tone: item.status === "done_merged" ? "ok" : ITEM_STATUS[item.status].tone,
    held: !over && item.mode !== "refinement" && (!item.autoAdvance || item.mode === "discuss"),
    optional: 1,
  };
}

const REVIEW_STATIONS = ["Requested", "Reviewing", "Findings", "Posted"];

export function reviewLine(pr: ReviewPr): Line {
  const status = pr.latestRound?.status;
  const at = !status
    ? 0
    : status === "posting" || status === "posted"
      ? 3
      : status === "findings_ready" || status === "chatting" || status === "awaiting_confirm"
        ? 2
        : 1;
  const tone = pr.agentRunning
    ? "run"
    : status === "posted"
      ? "ok"
      : status
        ? REVIEW_STATUS[status].tone
        : "idle";
  return { stations: REVIEW_STATIONS, at, tone, held: at === 2 };
}

/** `full` adds the patterns that need room: stripes while it waits for the user, a belt while it runs. */
function fill(line: Line, i: number, full: boolean): string {
  if (i === line.at) {
    if (line.tone === "idle") return "bg-fg/80";
    if (line.tone === "andon") return full ? "bg-andon-tint hazard" : "bg-andon";
    if (line.tone === "run") return full ? "bg-run belt" : "bg-run lamp-pulse";
    return TONE_BG[line.tone];
  }
  return i < line.at && i >= (line.optional ?? 0) ? "bg-muted/55" : "bg-line";
}

/** The line in a list row: where the work is, without words. */
export function LineMark({ line }: { line: Line }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center gap-0.5">
      {line.stations.map((name, i) => (
        <span key={name} className="flex items-center gap-0.5">
          <span
            className={cx("h-[5px] rounded-[1px]", i === line.at ? "w-4" : "w-2.5", fill(line, i, false))}
          />
          {line.held && i === line.at && <span className="h-[11px] w-0.5 rounded-[1px] bg-fg" />}
        </span>
      ))}
    </span>
  );
}

/** The line along the bottom edge of a header. */
export function LineTrack({
  line,
  label,
  onPick,
  disabled,
  queued,
}: {
  line: Line;
  label: string;
  /** Makes the stations buttons; the ones it returns nothing for stay text. */
  onPick?: (index: number) => (() => void) | undefined;
  disabled?: boolean;
  queued?: number;
}) {
  return (
    <ol aria-label={label} className="flex gap-[3px]">
      {line.stations.map((name, i) => {
        const current = i === line.at;
        const pick = onPick?.(i);
        const text: ReactNode = (
          <span
            className={cx(
              "block truncate pt-1 pb-2 text-left text-xs",
              i === 0 ? "pl-5" : "pl-2",
              current ? "font-semibold text-fg" : "text-muted",
              pick && !current && "group-hover:text-fg",
            )}
          >
            {name}
            {queued === i && <span className="ml-1.5 text-2xs font-normal text-fg">next</span>}
          </span>
        );
        return (
          <li
            key={name}
            aria-current={current ? "step" : undefined}
            className={cx("group relative min-w-0", current ? "flex-[1.5]" : "flex-1")}
          >
            {pick ? (
              <button type="button" onClick={pick} disabled={disabled} className="block w-full">
                {text}
              </button>
            ) : (
              text
            )}
            <span aria-hidden className={cx("block h-1.5 rounded-t-[1px]", fill(line, i, true))} />
            {line.held && current && (
              <span
                title="Stops here until you move it on"
                className="absolute -right-[3px] bottom-0 h-[18px] w-[3px] rounded-t-[1px] bg-fg"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
