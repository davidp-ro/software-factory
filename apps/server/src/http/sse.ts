import type { StreamMessage } from "@sf/shared";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { bus } from "../bus";
import { eventsAfter } from "../store";

const HEARTBEAT_MS = 25_000;

/** GET /api/stream. Chat events carry their seq as the SSE id, so a reconnect replays exactly what was missed. */
export function stream(c: Context) {
  const lastId = Number(c.req.header("last-event-id") ?? c.req.query("since") ?? NaN);
  return streamSSE(c, async (sse) => {
    const buffer: StreamMessage[] = [];
    let replaying = Number.isFinite(lastId);
    let lastSent = Number.isFinite(lastId) ? lastId : 0;

    const send = async (m: StreamMessage) => {
      if (m.type === "event") {
        if (m.event.seq <= lastSent) return;
        lastSent = m.event.seq;
        await sse.writeSSE({ id: String(m.event.seq), data: JSON.stringify(m) });
      } else {
        await sse.writeSSE({ data: JSON.stringify(m) });
      }
    };

    let chain = Promise.resolve();
    const unsubscribe = bus.subscribe((m) => {
      if (replaying) buffer.push(m);
      else chain = chain.then(() => send(m)).catch(() => {});
    });
    sse.onAbort(unsubscribe);

    if (replaying) {
      for (;;) {
        const batch = eventsAfter(lastSent, 1000);
        for (const event of batch) await send({ type: "event", event });
        if (batch.length < 1000) break;
      }
      while (buffer.length) for (const m of buffer.splice(0)) await send(m);
      replaying = false;
    }

    while (!sse.aborted) {
      await sse.sleep(HEARTBEAT_MS);
      if (!sse.aborted) await sse.writeSSE({ event: "ping", data: "" }).catch(() => {});
    }
    unsubscribe();
  });
}
