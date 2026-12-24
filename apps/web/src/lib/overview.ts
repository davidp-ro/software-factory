import type { Chat, Item, ReviewPr } from "@sf/shared";

export type Entry =
  | { kind: "item"; item: Item }
  | { kind: "review"; pr: ReviewPr }
  | { kind: "chat"; chat: Chat };

export interface Group {
  key: "waiting" | "running" | "idle" | "watching" | "reviews";
  title: string;
  entries: Entry[];
}

const TITLES: Record<Group["key"], string> = {
  waiting: "Waiting on you",
  running: "Running",
  idle: "Idle",
  watching: "Watching PRs",
  reviews: "Reviews in progress",
};

function itemGroup(i: Item): Group["key"] | null {
  if (i.archivedAt) return null;
  if (i.needsYou > 0) return "waiting";
  switch (i.status) {
    case "done_merged":
    case "closed_unmerged":
      return null;
    case "watching":
    case "collecting":
      return "watching";
    case "idle":
      return "idle";
    default:
      return "running";
  }
}

/** Reviews you started stay until someone approves the PR or it closes. */
function reviewGroup(r: ReviewPr): Group["key"] | null {
  if (r.needsYou > 0) return "waiting";
  if (r.agentRunning) return "running";
  return r.latestRound && r.state === "OPEN" && r.reviewDecision !== "APPROVED" ? "reviews" : null;
}

function chatGroup(c: Chat): Group["key"] | null {
  if (c.archivedAt) return null;
  return c.needsYou > 0 ? "waiting" : c.agentRunning ? "running" : null;
}

export function changedAt(e: Entry): string {
  if (e.kind === "item") return e.item.updatedAt;
  return e.kind === "chat" ? e.chat.updatedAt : (e.pr.updatedAtGh ?? e.pr.createdAt);
}

/** Everything going on, by how much it needs the user. Groups with nothing in them are left out. */
export function overview(items: Item[], reviews: ReviewPr[], chats: Chat[]): Group[] {
  const groups = new Map<Group["key"], Entry[]>();
  const add = (key: Group["key"] | null, entry: Entry) => {
    if (key) groups.set(key, [...(groups.get(key) ?? []), entry]);
  };
  for (const item of items) add(itemGroup(item), { kind: "item", item });
  for (const pr of reviews) add(reviewGroup(pr), { kind: "review", pr });
  for (const chat of chats) add(chatGroup(chat), { kind: "chat", chat });
  return (Object.keys(TITLES) as Group["key"][])
    .filter((key) => groups.has(key))
    .map((key) => ({
      key,
      title: TITLES[key],
      entries: groups.get(key)!.sort((a, b) => changedAt(b).localeCompare(changedAt(a))),
    }));
}
