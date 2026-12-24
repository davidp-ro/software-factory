import type { Chat, Item, ReviewPr } from "@sf/shared";
import { describe, expect, it } from "vitest";
import { itemLine } from "../src/components/line";
import { overview } from "../src/lib/overview";

const item = (over: Partial<Item>) =>
  ({
    id: "i",
    mode: "implement",
    status: "running",
    needsYou: 0,
    archivedAt: null,
    autoAdvance: true,
    updatedAt: "2026-01-01",
    ...over,
  }) as Item;
const review = (over: Partial<ReviewPr>) =>
  ({
    id: "r",
    state: "OPEN",
    needsYou: 0,
    agentRunning: false,
    latestRound: null,
    reviewDecision: null,
    createdAt: "2026-01-01",
    updatedAtGh: null,
    ...over,
  }) as ReviewPr;
const chat = (over: Partial<Chat>) =>
  ({ id: "c", needsYou: 0, agentRunning: false, archivedAt: null, updatedAt: "2026-01-01", ...over }) as Chat;

const keys = (items: Item[], reviews: ReviewPr[] = [], chats: Chat[] = []) =>
  overview(items, reviews, chats).map((g) => g.key);

describe("the overview", () => {
  it("puts what waits on the user first, whatever it is", () => {
    const groups = overview(
      [item({}), item({ id: "w", status: "waiting_user", needsYou: 1 })],
      [review({ needsYou: 1 })],
      [chat({ needsYou: 1 })],
    );
    expect(groups.map((g) => [g.key, g.entries.length])).toEqual([
      ["waiting", 3],
      ["running", 1],
    ]);
  });

  it("separates idle items from running ones and watched PRs", () => {
    expect(keys([item({}), item({ status: "idle" }), item({ status: "watching" })])).toEqual([
      "running",
      "idle",
      "watching",
    ]);
  });

  it("leaves out what is over, archived or not started", () => {
    expect(
      keys(
        [item({ status: "done_merged" }), item({ archivedAt: "2026-01-01" })],
        [review({}), review({ latestRound: { status: "posted" } as never, reviewDecision: "APPROVED" })],
        [chat({})],
      ),
    ).toEqual([]);
  });

  it("keeps the newest on top", () => {
    const [group] = overview([item({ id: "old" }), item({ id: "new", updatedAt: "2026-02-01" })], [], []);
    expect(group!.entries.map((e) => e.kind === "item" && e.item.id)).toEqual(["new", "old"]);
  });
});

describe("an item's line", () => {
  it("is held where the item waits for the user to move it on", () => {
    expect(itemLine(item({})).held).toBe(false);
    expect(itemLine(item({ autoAdvance: false })).held).toBe(true);
    expect(itemLine(item({ mode: "discuss" })).held).toBe(true);
    expect(itemLine(item({ mode: "refinement", autoAdvance: false })).held).toBe(false);
  });

  it("ends at Merged once the PR is", () => {
    const line = itemLine(item({ mode: "refinement", status: "done_merged", autoAdvance: false }));
    expect(line.stations[line.at]).toBe("Merged");
    expect(line).toMatchObject({ tone: "ok", held: false });
  });
});
