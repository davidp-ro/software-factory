import type { ChatEvent, StreamMessage, ThreadId } from "@sf/shared";
import { useSyncExternalStore } from "react";

type DeltaMessage = Extract<StreamMessage, { type: "delta" }>;

export interface Delta {
  key: string;
  sessionId: string;
  parent: string | null;
  kind: "text" | "thinking";
  text: string;
}

export interface ThreadLive {
  activity: string | null;
  deltas: Delta[];
}

const EMPTY: ThreadLive = { activity: null, deltas: [] };
const RECENT_LIMIT = 500;

/** Ephemeral per-thread state that never lives in the query cache: streaming text and activity lines. */
class LiveStore {
  private threads = new Map<ThreadId, ThreadLive>();
  private recent = new Map<ThreadId, ChatEvent[]>();
  private listeners = new Set<() => void>();
  connected = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get(thread: ThreadId): ThreadLive {
    return this.threads.get(thread) ?? EMPTY;
  }

  private set(thread: ThreadId, next: ThreadLive) {
    this.threads.set(thread, next);
    this.emit();
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  setConnected(connected: boolean) {
    if (this.connected === connected) return;
    this.connected = connected;
    this.emit();
  }

  appendDelta(msg: DeltaMessage) {
    const cur = this.get(msg.thread);
    const key = `${msg.sessionId}|${msg.parent ?? ""}|${msg.kind}`;
    const existing = cur.deltas.find((d) => d.key === key);
    const deltas = existing
      ? cur.deltas.map((d) => (d.key === key ? { ...d, text: d.text + msg.text } : d))
      : [
          ...cur.deltas,
          { key, sessionId: msg.sessionId, parent: msg.parent, kind: msg.kind, text: msg.text },
        ];
    this.set(msg.thread, { ...cur, deltas });
  }

  setActivity(thread: ThreadId, activity: string | null) {
    const cur = this.get(thread);
    if (cur.activity !== activity) this.set(thread, { ...cur, activity });
  }

  /** Drops streaming buffers that a persisted event has superseded. */
  settle(event: ChatEvent) {
    const cur = this.threads.get(event.thread);
    if (!cur || cur.deltas.length === 0) return;
    let keep: (d: Delta) => boolean;
    if (event.kind === "result") {
      keep = (d) => event.sessionId !== null && d.sessionId !== event.sessionId;
    } else if (event.kind === "assistant_text" || event.kind === "thinking") {
      const kind = event.kind === "assistant_text" ? "text" : "thinking";
      keep = (d) =>
        !(d.sessionId === event.sessionId && d.parent === event.payload.parent && d.kind === kind);
    } else {
      return;
    }
    const deltas = cur.deltas.filter(keep);
    if (deltas.length !== cur.deltas.length) this.set(event.thread, { ...cur, deltas });
  }

  /** Remembers stream events so a history fetch racing with the stream does not lose them. */
  remember(event: ChatEvent) {
    const list = this.recent.get(event.thread) ?? [];
    list.push(event);
    if (list.length > RECENT_LIMIT) list.splice(0, list.length - RECENT_LIMIT);
    this.recent.set(event.thread, list);
  }

  recentEvents(thread: ThreadId): ChatEvent[] {
    return this.recent.get(thread) ?? [];
  }

  reset() {
    this.threads.clear();
    this.emit();
  }
}

export const live = new LiveStore();

export function useThreadLive(thread: ThreadId): ThreadLive {
  return useSyncExternalStore(live.subscribe, () => live.get(thread));
}

export function useConnected(): boolean {
  return useSyncExternalStore(live.subscribe, () => live.connected);
}
