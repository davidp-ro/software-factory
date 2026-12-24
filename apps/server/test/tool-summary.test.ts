import { expect, it } from "vitest";
import { summarizeTool } from "../src/agents/mapper";

it("says what a factory tool is about to do", () => {
  expect(summarizeTool("mcp__factory__open_pr", { title: "Fix the export button", body: "..." })).toBe(
    "Open PR: Fix the export button",
  );
  expect(summarizeTool("mcp__factory__start_implementation", { linear: "ENG-12" })).toBe(
    "Start work: ENG-12",
  );
  expect(summarizeTool("mcp__factory__start_implementation", { description: "Find out why\nit fails" })).toBe(
    "Start work: Find out why",
  );
  expect(summarizeTool("mcp__factory__list_work", {})).toBe("factory: list_work");
});
