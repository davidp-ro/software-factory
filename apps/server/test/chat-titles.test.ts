import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ titleFor: vi.fn(), send: vi.fn() }));
vi.mock("../src/agents/supervisor", async (original) => ({
  ...(await original<object>()),
  registerRole: vi.fn(),
  supervisor: { send: h.send },
}));
vi.mock("../src/agents/title", async (original) => ({ ...(await original<object>()), titleFor: h.titleFor }));
vi.mock("../src/items/lifecycle", () => ({ createItem: vi.fn() }));
vi.mock("../src/reviews/rounds", () => ({ addReview: vi.fn(), startReview: vi.fn() }));

const { db } = await import("../src/db");
const { getChat } = await import("../src/store");
const { createChat } = await import("../src/chats/chats");

const text = "Can you explain how the job queue retries a failed webhook, and whether it can send one twice?";

beforeEach(() => {
  vi.clearAllMocks();
  db.prepare(
    "INSERT OR IGNORE INTO workspaces (id, name, repo_path, gh_owner, gh_repo, default_base, created_at) VALUES ('ws', 'W', '/repo', 'o', 'r', 'main', '')",
  ).run();
});

it("names a chat after its first words, then gives it a proper title", async () => {
  h.titleFor.mockResolvedValue("Webhook retries in the job queue");
  const chat = createChat({ workspaceId: "ws", text });
  expect(chat.title).toBe("Can you explain how the job queue retries a failed webhook,…");
  await vi.waitFor(() => expect(getChat(chat.id).title).toBe("Webhook retries in the job queue"));
});

it("does not wait for the title before asking the agent", () => {
  h.titleFor.mockReturnValue(new Promise(() => {}));
  createChat({ workspaceId: "ws", text });
  expect(h.send).toHaveBeenCalledWith(expect.any(String), text);
});
