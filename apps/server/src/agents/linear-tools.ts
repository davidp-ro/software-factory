import { config } from "../config";

const linear = (names: string[]) => names.map((t) => `${config.linearToolPrefix}${t}`);

/** Reads entities by key or URL; the one call that proves an issue came back from Linear. */
export const LINEAR_RETRIEVE_TOOL = `${config.linearToolPrefix}RetrieveEntities`;

/** What prep needs to read one issue and its context. */
export const LINEAR_READ_TOOLS = [
  LINEAR_RETRIEVE_TOOL,
  ...linear(["DescribeEntityTypes", "QueryIssueActivity", "ListDocuments", "ReadFile", "ExtractImages"]),
];

/** Read-only browsing across the workspace, for chats. */
export const LINEAR_BROWSE_TOOLS = [
  ...LINEAR_READ_TOOLS,
  ...linear([
    "SearchEntities",
    "ReadSkillGuide",
    "GetCurrentUser",
    "ListIssues",
    "ListProjects",
    "ListCycles",
    "ListTeams",
    "ListUsers",
    "ListIssueLabels",
  ]),
];

/** What the status sync needs to move one issue along its team's workflow. */
export const LINEAR_STATUS_TOOLS = [LINEAR_RETRIEVE_TOOL, ...linear(["DescribeEntityTypes", "UpdateIssue"])];

/** Bare names of the Linear tools a turn was refused. Any at all means the lists above no longer match the server. */
export function deniedLinearTools(denials: { tool_name: string }[]): string[] {
  const names = denials.map((d) => d.tool_name).filter((n) => n.startsWith(config.linearToolPrefix));
  return [...new Set(names)].map((n) => n.slice(config.linearToolPrefix.length));
}

/** Whether a recorded retrieve call brought an issue back. A missing issue is an empty list, not an error. */
export function retrievedIssue(input: unknown, result: { content: string; isError: boolean }): boolean {
  const asked = (input as { entities?: { type?: string }[] } | undefined)?.entities;
  if (result.isError || !Array.isArray(asked) || !asked.some((e) => e?.type === "Issue")) return false;
  try {
    const { entities } = JSON.parse(result.content);
    return !Array.isArray(entities) || entities.length > 0;
  } catch {
    // Stored results are truncated, and only one long enough to hold an entity gets cut.
    return true;
  }
}
