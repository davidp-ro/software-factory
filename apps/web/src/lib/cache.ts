import type { Bootstrap, Chat, ChatEvent, ReviewDetail, ReviewPr, StreamMessage, ThreadId } from "@sf/shared";
import { QueryClient } from "@tanstack/react-query";
import type { ThreadPage } from "./api";
import { live } from "./live";

export const keys = {
  bootstrap: ["bootstrap"] as const,
  thread: (thread: ThreadId) => ["thread", thread] as const,
  threads: ["thread"] as const,
  review: (id: string) => ["review", id] as const,
  reviews: ["review"] as const,
  branches: (workspaceId: string) => ["branches", workspaceId] as const,
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: Number.POSITIVE_INFINITY, refetchOnWindowFocus: false, retry: 1 },
  },
});

function upsert<T extends { id: string }>(list: T[], entity: T): T[] {
  const i = list.findIndex((x) => x.id === entity.id);
  if (i === -1) return [...list, entity];
  const next = list.slice();
  next[i] = entity;
  return next;
}

function remove<T extends { id: string }>(list: T[], id: string): T[] {
  return list.filter((x) => x.id !== id);
}

export function patchBootstrap(fn: (b: Bootstrap) => Bootstrap) {
  queryClient.setQueryData<Bootstrap>(keys.bootstrap, (b) => (b ? fn(b) : b));
}

export function upsertItem(item: Bootstrap["items"][number]) {
  patchBootstrap((b) => ({ ...b, items: upsert(b.items, item) }));
}

export function upsertChat(chat: Chat) {
  patchBootstrap((b) => ({ ...b, chats: upsert(b.chats, chat) }));
}

export function upsertReview(review: ReviewPr) {
  patchBootstrap((b) => ({ ...b, reviews: upsert(b.reviews, review) }));
  const key = keys.review(review.id);
  const detail = queryClient.getQueryData<ReviewDetail>(key);
  if (!detail) return;
  queryClient.setQueryData<ReviewDetail>(key, { ...detail, pr: review });
  const prev = detail.pr.latestRound;
  const next = review.latestRound;
  // Rounds and findings only come from the detail endpoint
  if (prev?.id !== next?.id || prev?.status !== next?.status) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Merges events into an ascending, seq-unique list. */
export function mergeEvents(a: ChatEvent[], b: ChatEvent[]): ChatEvent[] {
  if (b.length === 0) return a;
  const last = a.at(-1);
  const first = b[0];
  if (last && first && first.seq > last.seq) return [...a, ...b];
  const bySeq = new Map<number, ChatEvent>();
  for (const e of a) bySeq.set(e.seq, e);
  for (const e of b) bySeq.set(e.seq, e);
  return [...bySeq.values()].sort((x, y) => x.seq - y.seq);
}

function appendEvent(event: ChatEvent) {
  live.remember(event);
  live.settle(event);
  queryClient.setQueryData<ThreadPage>(keys.thread(event.thread), (page) =>
    page ? { ...page, events: mergeEvents(page.events, [event]) } : page,
  );
}

export function applyStreamMessage(msg: StreamMessage) {
  switch (msg.type) {
    case "event":
      appendEvent(msg.event);
      break;
    case "delta":
      live.appendDelta(msg);
      break;
    case "activity":
      live.setActivity(msg.thread, msg.text);
      break;
    case "item":
      upsertItem(msg.item);
      break;
    case "item_removed":
      patchBootstrap((b) => ({ ...b, items: remove(b.items, msg.id) }));
      break;
    case "review":
      upsertReview(msg.review);
      break;
    case "review_removed":
      patchBootstrap((b) => ({ ...b, reviews: remove(b.reviews, msg.id) }));
      queryClient.removeQueries({ queryKey: keys.review(msg.id) });
      break;
    case "chat":
      upsertChat(msg.chat);
      break;
    case "chat_removed":
      patchBootstrap((b) => ({ ...b, chats: remove(b.chats, msg.id) }));
      break;
    case "interaction":
      patchBootstrap((b) => ({ ...b, interactions: upsert(b.interactions, msg.interaction) }));
      break;
    case "workspace":
      patchBootstrap((b) => ({ ...b, workspaces: upsert(b.workspaces, msg.workspace) }));
      break;
    case "workspace_removed":
      patchBootstrap((b) => ({
        ...b,
        workspaces: remove(b.workspaces, msg.id),
        chats: b.chats.filter((c) => c.workspaceId !== msg.id),
      }));
      break;
    case "health":
      patchBootstrap((b) => ({ ...b, health: msg.health }));
      break;
    case "settings":
      patchBootstrap((b) => ({ ...b, settings: msg.settings }));
      break;
  }
}
