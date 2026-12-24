import type { ChatEvent, ThreadId } from "@sf/shared";
import { type ReactNode, useLayoutEffect, useMemo, useRef } from "react";
import { useThreadLive } from "../../lib/live";
import { useThread } from "../../lib/queries";
import { Lamp, Spinner } from "../ui/bits";
import { Button } from "../ui/button";
import { buildTimeline } from "./timeline";
import { TimelineView } from "./timeline-view";

const STICK_THRESHOLD = 80;
const NO_EVENTS: ChatEvent[] = [];

export function ThreadView({
  thread,
  running,
  activity,
  header,
  emptyText,
  repin,
}: {
  thread: ThreadId;
  running: boolean;
  activity?: string | null;
  header?: ReactNode;
  emptyText?: string;
  /** Changes when something other than messages makes the thread taller. */
  repin?: unknown;
}) {
  const { data, isPending, isError, refetch, loadOlder, loadingOlder } = useThread(thread);
  const liveState = useThreadLive(thread);
  const events = data?.events ?? NO_EVENTS;
  const nodes = useMemo(() => buildTimeline(events), [events]);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const anchor = useRef<number | null>(null);
  const line = liveState.activity ?? activity ?? null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new thread always starts at the bottom
  useLayoutEffect(() => {
    stick.current = true;
  }, [thread]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-pin whenever content grows
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (anchor.current !== null) {
      el.scrollTop += el.scrollHeight - anchor.current;
      anchor.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [nodes, liveState.deltas, line, repin]);

  const onScroll = () => {
    const el = scroller.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;
  };

  const older = () => {
    anchor.current = scroller.current?.scrollHeight ?? null;
    void loadOlder();
  };

  return (
    <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[820px] flex-col gap-3 px-5 py-4">
        {header}
        {data?.hasMore && (
          <div className="flex justify-center">
            <Button size="xs" variant="ghost" onClick={older} disabled={loadingOlder}>
              {loadingOlder ? <Spinner /> : null}
              Load earlier messages
            </Button>
          </div>
        )}
        {isPending && (
          <div className="flex items-center gap-2 py-6 text-xs text-muted">
            <Spinner /> Loading conversation
          </div>
        )}
        {isError && (
          <div className="flex items-center gap-2 py-6 text-xs text-err">
            Couldn't load this conversation.
            <Button size="xs" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        )}
        {data && nodes.length === 0 && liveState.deltas.length === 0 && emptyText && (
          <div className="py-6 text-center text-xs text-faint">{emptyText}</div>
        )}
        <TimelineView
          thread={thread}
          events={events}
          nodes={nodes}
          deltas={liveState.deltas}
          running={running}
        />
        {running && (
          <div className="flex items-center gap-2 pt-1 text-xs text-muted">
            <Lamp tone="run" />
            <span className="truncate font-mono text-2xs">{line ?? "Working"}</span>
          </div>
        )}
      </div>
    </div>
  );
}
