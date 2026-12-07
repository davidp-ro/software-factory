import { config } from "../config";

const linear = (names: string[]) => names.map((t) => `${config.linearToolPrefix}${t}`);

/** What prep needs to read one issue and its context. */
export const LINEAR_READ_TOOLS = linear([
  "get_issue",
  "list_comments",
  "get_project",
  "get_milestone",
  "list_milestones",
  "list_documents",
  "get_document",
  "get_attachment",
  "extract_images",
  "get_issue_status",
]);

/** Read-only browsing across the workspace, for chats. */
export const LINEAR_BROWSE_TOOLS = [
  ...LINEAR_READ_TOOLS,
  ...linear([
    "list_issues",
    "list_projects",
    "list_cycles",
    "list_teams",
    "get_team",
    "list_users",
    "get_user",
    "list_issue_statuses",
    "list_issue_labels",
  ]),
];
