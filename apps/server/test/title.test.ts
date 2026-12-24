import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({ query: h.query }));

const { titleFor } = await import("../src/agents/title");

const LONG =
  "The export button on the projects page does nothing in Safari.\nIt works in Chrome, so I would like to know why before we change anything.";

const answers = (result: string) =>
  h.query.mockImplementation(async function* () {
    yield { type: "result", subtype: "success", result };
  });

beforeEach(() => h.query.mockReset());

describe("titleFor", () => {
  it("uses a short text as it is, without asking a model", async () => {
    expect(await titleFor("  Why is  CI slow? ")).toBe("Why is CI slow?");
    expect(h.query).not.toHaveBeenCalled();
  });

  it("asks for a title for anything longer", async () => {
    answers("Export button dead in Safari");
    expect(await titleFor(LONG)).toBe("Export button dead in Safari");
  });

  it("tidies what comes back", async () => {
    answers('"Export button dead in Safari."\n\nLet me know if you want another one.');
    expect(await titleFor(LONG)).toBe("Export button dead in Safari");
  });

  it.each(["Title: Export button dead in Safari", '**Title:** "Export button dead in Safari"'])(
    "drops a label in front of the title: %s",
    async (answer) => {
      answers(answer);
      expect(await titleFor(LONG)).toBe("Export button dead in Safari");
    },
  );

  it("falls back to the start of the text when that fails", async () => {
    const start = "The export button on the projects page does nothing in…";
    h.query.mockImplementation(() => {
      throw new Error("offline");
    });
    expect(await titleFor(LONG)).toBe(start);
    answers("   ");
    expect(await titleFor(LONG)).toBe(start);
    answers("x".repeat(300));
    expect(await titleFor(LONG)).toBe(start);
  });
});
