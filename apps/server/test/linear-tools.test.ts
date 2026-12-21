import { describe, expect, it } from "vitest";
import {
  deniedLinearTools,
  LINEAR_BROWSE_TOOLS,
  LINEAR_READ_TOOLS,
  LINEAR_STATUS_TOOLS,
  retrievedIssue,
} from "../src/agents/linear-tools";

const P = "mcp__plugin_linear_linear__";

describe("Linear tool lists", () => {
  it("let intake read an issue the way the Linear server exposes it", () => {
    expect(LINEAR_READ_TOOLS).toContain(`${P}RetrieveEntities`);
    expect(LINEAR_READ_TOOLS).toContain(`${P}DescribeEntityTypes`);
  });

  it("keep writes out of the read-only lists", () => {
    const readOnly = /^(Retrieve|Search|Describe|List|Query|Read|Extract|Get)[A-Z]/;
    for (const tool of LINEAR_BROWSE_TOOLS) expect(tool.slice(P.length)).toMatch(readOnly);
  });

  it("give the status sync exactly one write", () => {
    expect(LINEAR_STATUS_TOOLS.filter((t) => !LINEAR_BROWSE_TOOLS.includes(t))).toEqual([`${P}UpdateIssue`]);
  });
});

describe("deniedLinearTools", () => {
  it("names each refused Linear tool once and ignores other tools", () => {
    expect(
      deniedLinearTools([
        { tool_name: `${P}RetrieveEntities` },
        { tool_name: "Bash" },
        { tool_name: `${P}RetrieveEntities` },
        { tool_name: `${P}DescribeEntityTypes` },
      ]),
    ).toEqual(["RetrieveEntities", "DescribeEntityTypes"]);
    expect(deniedLinearTools([{ tool_name: "Bash" }])).toEqual([]);
  });
});

describe("retrievedIssue", () => {
  const issue = { entities: [{ type: "Issue", id: "SK-1" }] };
  const found = { content: '{"entities":[{"id":"abc","identifier":"SK-1"}]}', isError: false };

  it("accepts an issue that came back", () => {
    expect(retrievedIssue(issue, found)).toBe(true);
  });

  it("accepts a long result that was truncated when stored", () => {
    expect(
      retrievedIssue(issue, { content: '{"entities":[{"id":"abc","description":"Lorem ips', isError: false }),
    ).toBe(true);
  });

  it("rejects a missing issue, which Linear returns as an empty list rather than an error", () => {
    expect(retrievedIssue(issue, { content: '{"entities":[]}', isError: false })).toBe(false);
  });

  it("rejects a refused or failed call", () => {
    expect(
      retrievedIssue(issue, { content: "Permission to use the tool has been denied", isError: true }),
    ).toBe(false);
  });

  it("rejects a retrieval of something other than an issue", () => {
    expect(retrievedIssue({ entities: [{ type: "Project", id: "p" }] }, found)).toBe(false);
    expect(retrievedIssue(undefined, found)).toBe(false);
  });
});
