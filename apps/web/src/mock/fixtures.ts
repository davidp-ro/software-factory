import type {
  Chat,
  ChatEvent,
  ChatEventKind,
  ChatEventPayloads,
  Finding,
  Health,
  Interaction,
  Item,
  ModelOption,
  PrepContext,
  PrReviewer,
  ReviewPr,
  ReviewRound,
  Settings,
  StartResult,
  ThreadId,
  Workspace,
} from "@sf/shared";
import { DEFAULT_APPEARANCE, findingsHeading } from "@sf/shared";

const NOW = Date.now();
export const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
export const ahead = (min: number) => new Date(NOW + min * 60_000).toISOString();

let seq = 1;
export const nextSeq = () => seq++;

export function ev<K extends ChatEventKind>(
  thread: ThreadId,
  sessionId: string | null,
  kind: K,
  payload: ChatEventPayloads[K],
  minAgo = 0,
): ChatEvent {
  return { seq: nextSeq(), thread, sessionId, kind, payload, createdAt: ago(minAgo) } as ChatEvent;
}

export const models: ModelOption[] = [
  { value: "claude-opus-4-7", label: "Opus 4.7", efforts: ["low", "medium", "high", "xhigh", "max"] },
  { value: "claude-sonnet-4-6", label: "Sonnet 4.6", efforts: ["low", "medium", "high"] },
  { value: "claude-haiku-4-5", label: "Haiku 4.5", efforts: [] },
];

export const installedPlugins = [
  "linear@claude-plugins-official",
  "github@claude-plugins-official",
  "playwright@claude-plugins-official",
  "figma@claude-plugins-official",
  "slack@claude-plugins-official",
  "frontend-design@claude-plugins-official",
  "superpowers@claude-plugins-official",
];

export const settings: Settings = {
  defaults: {
    prep: { model: "claude-sonnet-4-6", effort: "medium" },
    discuss: { model: "claude-opus-4-7", effort: "high" },
    planning: { model: "claude-opus-4-7", effort: "high" },
    implement: { model: "claude-opus-4-7", effort: "high" },
    refinement: { model: "claude-sonnet-4-6", effort: "high" },
    review: { model: "claude-opus-4-7", effort: "xhigh" },
    chat: { model: "claude-sonnet-4-6", effort: "medium" },
  },
  userName: "",
  pluginDenylist: ["slack@claude-plugins-official", "superpowers@claude-plugins-official"],
  maxConcurrentTurns: 3,
  pauseBackgroundAbovePct: 85,
  poll: { inboxSec: 120, prHotSec: 60, prWarmSec: 300, prColdSec: 1800 },
  batch: { quietSec: 120, capSec: 600, checksWaitCapSec: 900 },
  guards: { maxAgentRepliesPerThread: 6, maxBotOnlyBatches: 3, maxSameCheckFailures: 3 },
  superpowersReviews: true,
  rerequestReviews: true,
  bots: {
    actionable: ["coderabbitai[bot]", "github-advanced-security[bot]"],
    ignored: ["vercel[bot]", "codecov[bot]"],
  },
  notifications: true,
  publicUrl: "http://localhost:4318",
  appearance: DEFAULT_APPEARANCE,
};

export const health: Health = {
  usage: {
    windows: [
      { key: "seven_day", label: "Weekly", utilization: 78, resetsAt: ahead(60 * 76) },
      { key: "model:Fable", label: "Weekly (Fable)", utilization: 41, resetsAt: ahead(60 * 76) },
    ],
    subscription: "Ultra",
    fetchedAt: ago(2),
    error: null,
  },
  rateLimit: { status: "allowed_warning", resetsAt: ahead(60 * 76), window: "seven_day" },
  signIn: {
    method: "claude.ai",
    endsAt: "2026-12-29T09:00:00.000Z",
    endsEarliest: "2026-12-29T09:00:00.000Z",
    error: null,
  },
  gh: { ok: true, login: "david", error: null },
  agents: { live: 5, running: 2, maxConcurrent: 3, queued: 1 },
};

export const workspaces: Workspace[] = [
  {
    id: "ws_web",
    name: "web",
    repoPath: "/Users/david/Developer/acme/web",
    ghOwner: "acme",
    ghRepo: "web",
    ownerIsOrg: true,
    defaultBase: "main",
    reviewTeamSlug: "engineering",
    setupScript: "pnpm install --frozen-lockfile",
    copyGlobs: [".env.local", "apps/*/.env.local"],
    allowRules: ["Bash(pnpm test:*)", "Bash(pnpm lint)", "Bash(pnpm typecheck)"],
    linearStatusMap: { started: "In Progress", review: "In Review" },
    createdAt: ago(60 * 24 * 30),
  },
  {
    id: "ws_api",
    name: "api",
    repoPath: "/Users/david/Developer/acme/api",
    ghOwner: "acme",
    ghRepo: "api",
    ownerIsOrg: true,
    defaultBase: "develop",
    reviewTeamSlug: null,
    setupScript: null,
    copyGlobs: [],
    allowRules: ["Bash(go test:*)"],
    linearStatusMap: { started: "In Progress", review: "In Review" },
    createdAt: ago(60 * 24 * 20),
  },
];

export const branches: Record<string, string[]> = {
  ws_web: ["main", "release/2026.12", "staging", "feat/billing-v2"],
  ws_api: ["develop", "main", "release/4.2"],
};

const prepBilling: PrepContext = {
  identifier: "ENG-431",
  title: "Show billing usage history on the account page",
  url: "https://linear.app/acme/issue/ENG-431",
  branchName: "eng-431-billing-usage-history",
  state: "Todo",
  summary:
    "Customers want to see how their metered usage changed month over month. Add a **usage history** panel to `/account/billing` with a bar chart of the last 12 months and a CSV export.",
  description: "",
  project: {
    name: "Billing v2",
    url: "https://linear.app/acme/project/billing-v2",
    summary: "Self-serve billing overhaul",
  },
  milestone: { name: "Usage transparency", summary: null },
  documents: [
    {
      title: "Billing v2 tech spec",
      url: "https://linear.app/acme/document/billing-v2-spec",
      source: "linear",
      summary: "Usage is aggregated nightly into usage_monthly. API: GET /billing/usage?from&to.",
    },
  ],
  attachments: [
    {
      title: "Usage panel mock",
      url: "https://www.figma.com/file/abc/usage-panel",
      source: "figma",
      summary: "Bar chart with month labels, total in header",
    },
  ],
  comments: [{ author: "Maya", body: "Finance asked for CSV, PDF can wait." }],
  openQuestions: ["The API keeps 6 months of invoices; is 12 months a hard requirement?"],
};

const planBilling = `## Plan: usage history on /account/billing

1. **API client** - add \`getUsageHistory(from, to)\` to \`lib/billing/api.ts\`, typed from the OpenAPI schema.
2. **Data** - new \`useUsageHistory\` query, 6 months by default (agreed in Q&A), cached for 10 minutes.
3. **UI** - \`UsageHistoryPanel\` in \`routes/account/billing.tsx\`:
   - bar chart (existing \`<BarChart>\` from \`ui/charts\`), month labels, total in header
   - empty and error states
4. **CSV export** - client-side from the query data, \`usage-YYYY-MM.csv\`.
5. **Tests** - unit test for CSV formatting, Playwright check that the panel renders.

| File | Change |
| --- | --- |
| \`lib/billing/api.ts\` | add endpoint |
| \`routes/account/billing.tsx\` | mount panel |
| \`components/billing/usage-history.tsx\` | new |

Out of scope: PDF export, per-seat breakdown.`;

/** Like the server: a stop the user has to deal with counts even when nothing was asked. */
const STOPPED: Item["status"][] = ["intake_failed", "setup_failed", "paused", "interrupted", "error"];

function item(partial: Partial<Item> & Pick<Item, "id" | "linearKey" | "mode" | "status">): Item {
  const slug = partial.linearKey?.toLowerCase() ?? partial.id;
  return {
    workspaceId: "ws_web",
    thread: `item:${partial.id}`,
    linearUrl: partial.linearKey && `https://linear.app/acme/issue/${partial.linearKey}`,
    title: null,
    description: null,
    statusReason: null,
    queuedMode: null,
    autoAdvance: true,
    baseBranch: "main",
    branch: `${slug}-work`,
    worktreePath: `/Users/david/.software-factory/worktrees/web/${slug}`,
    model: null,
    effort: null,
    prep: null,
    planMd: null,
    planApprovedAt: null,
    pr: null,
    activity: null,
    needsYou: STOPPED.includes(partial.status) ? 1 : 0,
    costUsd: 0,
    createdAt: ago(600),
    updatedAt: ago(30),
    archivedAt: null,
    ...partial,
  };
}

function pr(number: number, checksState: string | null, state: "OPEN" | "MERGED" | "CLOSED" = "OPEN") {
  return {
    id: `gh_${number}`,
    number,
    url: `https://github.com/acme/web/pull/${number}`,
    title: "",
    state,
    isDraft: false,
    headSha: "9f2c1e7a4b",
    checksState,
    mergeState: "CLEAN",
    reviewDecision: null,
    reviewers: [
      { login: "maya-k", state: "CHANGES_REQUESTED", requested: false },
      { login: "jonas", state: "APPROVED", requested: false },
    ] as PrReviewer[],
  };
}

const exportQuestion =
  "The export button on the projects page does nothing in Safari, but works in Chrome. Find out why before we change anything.";

export const items: Item[] = [
  item({
    id: "it_501",
    linearKey: null,
    title: "Export button dead in Safari",
    description: exportQuestion,
    mode: "discuss",
    status: "idle",
    autoAdvance: false,
    branch: "export-button-dead-in-safari-3f9a",
    costUsd: 0.46,
    updatedAt: ago(6),
  }),
  item({
    id: "it_502",
    linearKey: null,
    title: "Retry failed webhook deliveries",
    description: "Failed webhooks are dropped. Retry them a few times with a delay.",
    mode: "implement",
    status: "waiting_user",
    needsYou: 1,
    autoAdvance: false,
    branch: "retry-failed-webhook-deliveries-b71e",
    planMd: "1. Retry with a delay that doubles.\n2. Give up after 5 attempts and log it.",
    planApprovedAt: ago(90),
    costUsd: 5.12,
    updatedAt: ago(3),
  }),
  item({
    id: "it_503",
    linearKey: "ENG-433",
    title: "Let members leave a workspace",
    mode: "planning",
    status: "idle",
    autoAdvance: false,
    planMd: "1. Add `DELETE /members/me`.\n2. Block the last owner.\n3. Add the button to the member page.",
    planApprovedAt: ago(20),
    costUsd: 1.31,
    updatedAt: ago(20),
  }),
  item({
    id: "it_431",
    linearKey: "ENG-431",
    title: "Show billing usage history on the account page",
    mode: "planning",
    status: "waiting_user",
    needsYou: 1,
    prep: prepBilling,
    costUsd: 0.84,
    updatedAt: ago(4),
  }),
  item({
    id: "it_418",
    linearKey: "ENG-418",
    title: "Pick a charting approach for the analytics dashboard",
    mode: "planning",
    status: "waiting_user",
    needsYou: 1,
    costUsd: 0.31,
    updatedAt: ago(9),
  }),
  item({
    id: "it_412",
    workspaceId: "ws_api",
    linearKey: "ENG-412",
    title: "Add rate limit headers to the public API",
    mode: "implement",
    status: "waiting_user",
    needsYou: 1,
    baseBranch: "develop",
    worktreePath: "/Users/david/.software-factory/worktrees/api/eng-412",
    branch: "eng-412-rate-limit-headers",
    planMd:
      "## Plan\n\n1. Add `RateLimit-*` headers in `middleware/ratelimit.go`.\n2. Expose remaining quota from the limiter.\n3. Update the OpenAPI spec and add tests.",
    planApprovedAt: ago(48),
    model: "claude-opus-4-7",
    effort: "max",
    costUsd: 2.17,
    updatedAt: ago(2),
  }),
  item({
    id: "it_405",
    linearKey: "ENG-405",
    title: "Debounce the search input on the projects list",
    mode: "refinement",
    status: "running",
    activity: "Bash: pnpm vitest run projects/search",
    pr: { ...pr(1287, "PENDING"), title: "Debounce project search" },
    planMd: "1. Debounce input by 250ms.\n2. Cancel in-flight queries.",
    planApprovedAt: ago(300),
    costUsd: 3.42,
    updatedAt: ago(0.5),
  }),
  item({
    id: "it_440",
    linearKey: "ENG-440",
    mode: "planning",
    status: "intake",
    activity: "Reading Linear issue and linked docs",
    worktreePath: null,
    branch: null,
    updatedAt: ago(0.2),
  }),
  item({
    id: "it_398",
    linearKey: "ENG-398",
    title: "Lazy-load the settings modal",
    mode: "implement",
    status: "running",
    activity: "Edit: apps/web/src/components/settings-modal.tsx",
    costUsd: 1.05,
    updatedAt: ago(1),
  }),
  item({
    id: "it_399",
    linearKey: "ENG-399",
    mode: "planning",
    status: "intake_failed",
    statusReason: "Linear returned 404 for ENG-399. The issue may be in a team you can't access.",
    worktreePath: null,
    branch: null,
    updatedAt: ago(25),
  }),
  item({
    id: "it_377",
    linearKey: "ENG-377",
    title: "Migrate feature flags to the new SDK",
    mode: "planning",
    status: "setup_failed",
    statusReason:
      'Setup script exited with code 1\nERR_PNPM_OUTDATED_LOCKFILE Cannot install with "frozen-lockfile" because pnpm-lock.yaml is not up to date',
    updatedAt: ago(40),
  }),
  item({
    id: "it_390",
    linearKey: "ENG-390",
    title: "Paginate the audit log table",
    mode: "implement",
    status: "rate_limited",
    costUsd: 1.8,
    updatedAt: ago(15),
  }),
  item({
    id: "it_360",
    linearKey: "ENG-360",
    title: "Write a plan for SSO domain verification",
    mode: "planning",
    status: "paused",
    statusReason: "Background work paused: weekly usage is above 85%.",
    costUsd: 0.4,
    updatedAt: ago(70),
  }),
  item({
    id: "it_351",
    linearKey: "ENG-351",
    title: "Remove the legacy invoice PDF renderer",
    mode: "implement",
    status: "interrupted",
    statusReason: "The daemon restarted during the turn.",
    costUsd: 0.92,
    updatedAt: ago(130),
  }),
  item({
    id: "it_342",
    linearKey: "ENG-342",
    title: "Fix flaky checkout e2e test",
    mode: "refinement",
    status: "error",
    statusReason: "Agent process exited unexpectedly (code 137).",
    pr: { ...pr(1281, "FAILURE"), title: "Stabilize checkout e2e" },
    costUsd: 2.6,
    updatedAt: ago(55),
  }),
  item({
    id: "it_330",
    linearKey: "ENG-330",
    title: "Add keyboard shortcuts to the command palette",
    mode: "refinement",
    status: "watching",
    pr: { ...pr(1279, "SUCCESS"), title: "Command palette shortcuts" },
    costUsd: 4.1,
    updatedAt: ago(180),
  }),
  item({
    id: "it_320",
    linearKey: "ENG-320",
    title: "Show timezone in scheduled report emails",
    mode: "refinement",
    status: "collecting",
    pr: { ...pr(1270, "FAILURE"), title: "Timezone in report emails" },
    costUsd: 1.95,
    updatedAt: ago(12),
  }),
  item({
    id: "it_298",
    linearKey: "ENG-298",
    title: "Cache org membership lookups",
    mode: "implement",
    status: "queued",
    updatedAt: ago(3),
  }),
  item({
    id: "it_300",
    linearKey: "ENG-300",
    title: "Rename workspace to team in onboarding copy",
    mode: "refinement",
    status: "done_merged",
    pr: { ...pr(1262, "SUCCESS", "MERGED"), title: "Onboarding copy" },
    costUsd: 1.2,
    updatedAt: ago(60 * 20),
  }),
];

const S = "sess_1";

function genericThread(it: Item): ChatEvent[] {
  if (it.status === "intake" || it.status === "intake_failed") return [];
  const t = it.thread;
  const role = it.mode;
  return [
    ev(t, S, "session_start", { role, model: "claude-opus-4-7", effort: "high", resumed: false }, 90),
    ev(
      t,
      S,
      "user_text",
      {
        text: `Work on ${it.linearKey ? `${it.linearKey}: ` : ""}${it.title}. Follow the plan and keep commits small.`,
        source: "factory",
      },
      90,
    ),
    ev(
      t,
      S,
      "assistant_text",
      { text: "Starting with a quick look at the relevant code.", parent: null },
      89,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: `${it.id}_t1`,
        name: "Grep",
        input: { pattern: "useProjects", path: "apps/web/src" },
        parent: null,
      },
      89,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: `${it.id}_t1`,
        content: "apps/web/src/routes/projects/index.tsx:14\napps/web/src/lib/projects.ts:3",
        isError: false,
        parent: null,
      },
      89,
    ),
    ev(
      t,
      S,
      "assistant_text",
      { text: "Found the hook and its single caller. Making the change now.", parent: null },
      88,
    ),
    ev(
      t,
      S,
      "result",
      {
        subtype: "success",
        isError: false,
        costUsd: it.costUsd,
        durationMs: 184_000,
        numTurns: 9,
        terminalReason: null,
        errors: [],
      },
      86,
    ),
  ];
}

export const interactions: Interaction[] = [];
export const events: Record<string, ChatEvent[]> = {};

for (const it of items) events[it.thread] = genericThread(it);

{
  const t = "item:it_501" as const;
  events[t] = [
    ev(t, null, "user_text", { text: exportQuestion, source: "user" }, 14),
    ev(
      t,
      S,
      "session_start",
      { role: "build", model: "claude-opus-4-7", effort: "high", resumed: false },
      13,
    ),
    ev(
      t,
      S,
      "user_text",
      { text: `Look into this with me: "Export button dead in Safari".`, source: "factory" },
      13,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "x1",
        name: "Grep",
        input: { pattern: "exportProjects", path: "apps/web/src" },
        parent: null,
      },
      12,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "x1",
        content: "apps/web/src/routes/projects/export-button.tsx:22",
        isError: false,
        parent: null,
      },
      12,
    ),
    ev(
      t,
      S,
      "assistant_text",
      {
        text: "Safari blocks it as a popup.\n\n`export-button.tsx:22` waits for the export to finish and only then calls `window.open`. Safari allows that only straight after a click, and Chrome gives you a few seconds.\n\nTwo ways to fix it:\n\n1. Open the tab first and point it at the file once it is ready. Smallest change.\n2. Download through a hidden link instead, with no new tab. This also works with popups turned off.\n\nI would take the second. Should the file still open in a tab for people who use Chrome?",
        parent: null,
      },
      6,
    ),
    ev(
      t,
      S,
      "result",
      {
        subtype: "success",
        isError: false,
        costUsd: 0.46,
        durationMs: 141_000,
        numTurns: 11,
        terminalReason: null,
        errors: [],
      },
      6,
    ),
  ];
}

{
  const t = "item:it_502" as const;
  interactions.push({
    id: "int_open_pr",
    thread: t,
    kind: "tool_approval",
    status: "pending",
    request: {
      toolName: "mcp__factory__open_pr",
      input: {
        title: "Retry failed webhook deliveries",
        body: "Failed deliveries are retried up to 5 times, with a delay that doubles from 30 seconds.\n\n- A delivery that still fails is logged with its last response.\n- `4xx` responses other than `429` are not retried.\n\nTested with unit tests for the delays and a delivery that fails twice, then succeeds.",
      },
      summary: "Open PR: Retry failed webhook deliveries",
      reason: "Auto-advance is off for this item.",
      canAlwaysAllow: false,
    },
    response: null,
    createdAt: ago(3),
    answeredAt: null,
  });
  events[t]!.push(ev(t, S, "interaction", { interactionId: "int_open_pr", kind: "tool_approval" }, 3));
}

// ENG-431: full planning thread with a nested subagent, an answered question and a pending plan approval
{
  const t: ThreadId = "item:it_431";
  interactions.push(
    {
      id: "in_q431",
      thread: t,
      kind: "question",
      status: "answered",
      request: {
        questions: [
          {
            question: "How many months of history should the panel show?",
            header: "History",
            multiSelect: false,
            options: [
              { label: "6 months", description: "Matches what the API retains today" },
              { label: "12 months", description: "Needs a backfill job for older invoices" },
            ],
          },
        ],
      },
      response: {
        kind: "question",
        answers: { "How many months of history should the panel show?": "6 months" },
      },
      createdAt: ago(20),
      answeredAt: ago(15),
    },
    {
      id: "in_p431",
      thread: t,
      kind: "plan_approval",
      status: "pending",
      request: { plan: planBilling, planFilePath: "/Users/david/.claude/plans/eng-431-usage-history.md" },
      response: null,
      createdAt: ago(4),
      answeredAt: null,
    },
  );
  const sub = "tu_agent_431";
  events[t] = [
    ev(
      t,
      S,
      "session_start",
      { role: "planning", model: "claude-opus-4-7", effort: "high", resumed: false },
      30,
    ),
    ev(
      t,
      S,
      "user_text",
      {
        text: "Plan ENG-431. The Linear context is above. Explore the codebase, ask about anything ambiguous, then propose a plan for approval.",
        source: "factory",
      },
      30,
    ),
    ev(t, S, "thinking", { text: "", parent: null }, 30),
    ev(
      t,
      S,
      "assistant_text",
      { text: "I'll start with how the billing page loads data today.", parent: null },
      29,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_1",
        name: "Grep",
        input: { pattern: "billing", path: "apps/web/src/routes" },
        parent: null,
      },
      29,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_1",
        content: "apps/web/src/routes/account/billing.tsx\napps/web/src/routes/account/index.tsx",
        isError: false,
        parent: null,
      },
      29,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_2",
        name: "Read",
        input: { file_path: "apps/web/src/routes/account/billing.tsx" },
        parent: null,
      },
      28,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_2",
        content:
          'import { useInvoices } from "../../lib/billing/queries";\n\nexport function BillingPage() {\n  const invoices = useInvoices();\n  return <InvoiceTable invoices={invoices.data ?? []} />;\n}\n',
        isError: false,
        parent: null,
      },
      28,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: sub,
        name: "Agent",
        input: {
          description: "Map the billing API endpoints",
          subagent_type: "Explore",
          prompt: "Find every billing endpoint the web app calls and what each returns.",
        },
        parent: null,
      },
      27,
    ),
    ev(t, S, "assistant_text", { text: "Looking at the API client first.", parent: sub }, 27),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_s1",
        name: "Glob",
        input: { pattern: "apps/web/src/lib/billing/**/*.ts" },
        parent: sub,
      },
      27,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_s1",
        content: "apps/web/src/lib/billing/api.ts\napps/web/src/lib/billing/queries.ts",
        isError: false,
        parent: sub,
      },
      27,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_s2",
        name: "Read",
        input: { file_path: "apps/web/src/lib/billing/api.ts" },
        parent: sub,
      },
      26,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_s2",
        content:
          "export const getInvoices = () => http.get('/billing/invoices');\nexport const getPlan = () => http.get('/billing/plan');",
        isError: false,
        parent: sub,
      },
      26,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_s3",
        name: "mcp__plugin_linear_linear__RetrieveEntities",
        input: { entities: [{ type: "Document", id: "billing-v2-spec" }] },
        parent: sub,
      },
      26,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_s3",
        content: "Usage is aggregated nightly into usage_monthly...",
        isError: false,
        parent: sub,
      },
      26,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: sub,
        content:
          "The web app calls two billing endpoints: GET /billing/invoices and GET /billing/plan. The spec adds GET /billing/usage?from&to returning monthly totals; it is deployed but unused by the web app.",
        isError: false,
        parent: null,
      },
      25,
    ),
    ev(
      t,
      S,
      "thinking",
      {
        text: "The issue asks for 12 months but the spec says invoices are retained for 6. A backfill would be a separate project. I should ask before planning around it.",
        parent: null,
      },
      21,
    ),
    ev(t, S, "assistant_text", { text: "One question before I write the plan.", parent: null }, 20),
    ev(t, S, "interaction", { interactionId: "in_q431", kind: "question" }, 20),
    ev(
      t,
      S,
      "assistant_text",
      {
        text: "Thanks, 6 months keeps this self-contained. The plan is ready for your review.",
        parent: null,
      },
      5,
    ),
    ev(t, S, "interaction", { interactionId: "in_p431", kind: "plan_approval" }, 4),
    ev(
      t,
      S,
      "result",
      {
        subtype: "success",
        isError: false,
        costUsd: 0.84,
        durationMs: 252_000,
        numTurns: 14,
        terminalReason: null,
        errors: [],
      },
      4,
    ),
  ];
}

// ENG-418: pending multi-part question with previews
{
  const t: ThreadId = "item:it_418";
  interactions.push({
    id: "in_q418",
    thread: t,
    kind: "question",
    status: "pending",
    request: {
      questions: [
        {
          question: "Which charting approach should the dashboard use?",
          header: "Library",
          multiSelect: false,
          options: [
            {
              label: "Extend our BarChart",
              description: "No new dependency, limited to bar and line",
              preview:
                '```tsx\n<BarChart data={rows} x="month" y="total" />\n```\n\nReuses `ui/charts`, about 40 lines of new code.',
            },
            {
              label: "Add visx",
              description: "Flexible primitives, larger bundle (+38 kB)",
              preview:
                '<div style="font:12px system-ui;padding:12px"><b>visx</b> bundle impact<table style="margin-top:6px;border-collapse:collapse"><tr><td style="padding:2px 8px">@visx/shape</td><td>14 kB</td></tr><tr><td style="padding:2px 8px">@visx/scale</td><td>9 kB</td></tr><tr><td style="padding:2px 8px">@visx/axis</td><td>15 kB</td></tr></table></div>',
            },
            { label: "Server-rendered SVG", description: "Charts rendered by the API, no client code" },
          ],
        },
        {
          question: "Which views need charts in the first version?",
          header: "Scope",
          multiSelect: true,
          options: [
            { label: "Usage over time", description: "Monthly totals" },
            { label: "Usage by project", description: "Top 10 projects" },
            { label: "Seat utilization", description: "Active vs paid seats" },
          ],
        },
      ],
    },
    response: null,
    createdAt: ago(9),
    answeredAt: null,
  });
  events[t] = [
    ev(
      t,
      S,
      "session_start",
      { role: "planning", model: "claude-opus-4-7", effort: "high", resumed: false },
      14,
    ),
    ev(t, S, "user_text", { text: "Plan ENG-418 using the Linear context above.", source: "factory" }, 14),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_418a",
        name: "Bash",
        input: { command: "rg -l \"from 'recharts'\" apps/web/src | head" },
        parent: null,
      },
      13,
    ),
    ev(t, S, "tool_result", { toolUseId: "tu_418a", content: "", isError: false, parent: null }, 13),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_418b",
        name: "WebSearch",
        input: { query: "visx vs recharts bundle size 2026" },
        parent: null,
      },
      12,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_418b",
        content: "1. visx docs ...\n2. bundlephobia ...",
        isError: false,
        parent: null,
      },
      12,
    ),
    ev(
      t,
      S,
      "assistant_text",
      {
        text: "No charting library is in use yet, only the small `BarChart` in `ui/charts`. Two decisions shape the plan:",
        parent: null,
      },
      10,
    ),
    ev(t, S, "interaction", { interactionId: "in_q418", kind: "question" }, 9),
  ];
}

// ENG-412: pending tool approval after a failing test
{
  const t: ThreadId = "item:it_412";
  interactions.push({
    id: "in_t412",
    thread: t,
    kind: "tool_approval",
    status: "pending",
    request: {
      toolName: "Bash",
      input: { command: "make db-migrate ENV=staging", description: "Apply pending migrations to staging" },
      summary: "make db-migrate ENV=staging",
      reason: "Not covered by this workspace's allow rules, and it targets a shared environment.",
      canAlwaysAllow: true,
    },
    response: null,
    createdAt: ago(2),
    answeredAt: null,
  });
  events[t] = [
    ev(
      t,
      S,
      "session_start",
      { role: "implement", model: "claude-opus-4-7", effort: "max", resumed: false },
      50,
    ),
    ev(t, S, "mode_change", { permissionMode: "acceptEdits", mode: "implement" }, 50),
    ev(
      t,
      S,
      "user_text",
      {
        text: "The plan is approved. Implement it, run the tests, and open a draft PR when green.",
        source: "factory",
      },
      50,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_412a",
        name: "TodoWrite",
        input: {
          todos: [
            { content: "Headers in middleware" },
            { content: "Expose quota" },
            { content: "OpenAPI + tests" },
          ],
        },
        parent: null,
      },
      49,
    ),
    ev(
      t,
      S,
      "tool_result",
      { toolUseId: "tu_412a", content: "Todos updated", isError: false, parent: null },
      49,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_412b",
        name: "Edit",
        input: {
          file_path: "middleware/ratelimit.go",
          old_string: "next.ServeHTTP(w, r)",
          new_string: "setRateLimitHeaders(w, quota)\n\tnext.ServeHTTP(w, r)",
        },
        parent: null,
      },
      40,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_412b",
        content: "The file middleware/ratelimit.go has been updated.",
        isError: false,
        parent: null,
      },
      40,
    ),
    ev(
      t,
      S,
      "tool_call",
      { toolUseId: "tu_412c", name: "Bash", input: { command: "go test ./middleware/..." }, parent: null },
      12,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_412c",
        content:
          "--- FAIL: TestRateLimitHeaders (0.01s)\n    ratelimit_test.go:42: missing table rate_limit_buckets\nFAIL\nFAIL\tgithub.com/acme/api/middleware\t0.214s",
        isError: true,
        parent: null,
      },
      12,
    ),
    ev(
      t,
      S,
      "notice",
      {
        level: "warn",
        text: "Tests failed: the test database is missing a migration.",
        detail: 'pq: relation "rate_limit_buckets" does not exist',
      },
      11,
    ),
    ev(
      t,
      S,
      "assistant_text",
      {
        text: "The test DB is behind: `rate_limit_buckets` comes from migration `0042`. I need to run migrations before the tests can pass.",
        parent: null,
      },
      3,
    ),
    ev(t, S, "interaction", { interactionId: "in_t412", kind: "tool_approval" }, 2),
  ];
}

// ENG-405: running refinement turn (the mock streams into it)
{
  const t: ThreadId = "item:it_405";
  events[t] = [
    ev(
      t,
      S,
      "session_start",
      { role: "refinement", model: "claude-sonnet-4-6", effort: "high", resumed: true },
      8,
    ),
    ev(
      t,
      S,
      "user_text",
      {
        text: "New activity on PR #1287:\n\n- **coderabbitai[bot]** on `search.tsx:31`: the debounce timer is not cleared on unmount.\n- CI: `unit` failed.",
        source: "factory",
      },
      8,
    ),
    ev(
      t,
      S,
      "assistant_text",
      {
        text: "Two things to fix: clear the timer on unmount, and the failing unit test. Starting with the test output.",
        parent: null,
      },
      7,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tu_405a",
        name: "Bash",
        input: { command: "gh run view 81234 --log-failed | tail -20" },
        parent: null,
      },
      7,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tu_405a",
        content:
          "FAIL projects/search.test.tsx > clears results when query is empty\nExpected 0 results, received 3",
        isError: false,
        parent: null,
      },
      7,
    ),
    ev(t, S, "user_text", { text: "Also make the delay 200ms, 250 feels slow.", source: "user" }, 3),
    ev(t, S, "assistant_text", { text: "Will do, switching to 200ms while I'm in there.", parent: null }, 3),
  ];
}

// Review track

const findings1296: Finding[] = [
  {
    id: "f1",
    roundId: "rd_1296_2",
    ordinal: 1,
    severity: "blocker",
    title: "Query still runs once per project when `include=owner` is set",
    body: "The new `preload(:owner)` only applies to the default scope. With `include=owner` the serializer calls `project.owner` again, which bypasses the preload and brings the N+1 back.",
    path: "app/serializers/project_serializer.rb",
    side: "RIGHT",
    startLine: 18,
    line: 22,
    quotedCode: "def owner\n  object.owner && UserSerializer.new(object.owner)\nend",
    suggestion:
      "def owner\n  UserSerializer.new(object.association(:owner).target) if object.association(:owner).loaded?\nend",
  },
  {
    id: "f2",
    roundId: "rd_1296_2",
    ordinal: 2,
    severity: "major",
    title: "Missing index on `projects.owner_id` for the new join",
    body: "The join added in `ProjectsQuery#call` filters on `owner_id`. Without an index this is a sequential scan on large orgs.",
    path: "db/migrate/20261201_add_owner_join.rb",
    side: "RIGHT",
    startLine: null,
    line: 7,
    quotedCode: null,
    suggestion: "add_index :projects, :owner_id, algorithm: :concurrently",
  },
  {
    id: "f3",
    roundId: "rd_1296_2",
    ordinal: 3,
    severity: "minor",
    title: "Test does not assert the query count",
    body: "`projects_controller_spec` checks the payload but not the number of queries, so a regression would pass.",
    path: "spec/requests/projects_spec.rb",
    side: "RIGHT",
    startLine: 40,
    line: 52,
    quotedCode: null,
    suggestion: null,
  },
  {
    id: "f4",
    roundId: "rd_1296_2",
    ordinal: 4,
    severity: "question",
    title: "Is `archived` meant to be excluded here?",
    body: "The old query included archived projects when `all=true`. The new one never does.",
    path: "app/queries/projects_query.rb",
    side: "LEFT",
    startLine: null,
    line: 31,
    quotedCode: null,
    suggestion: null,
  },
  {
    id: "f5",
    roundId: "rd_1296_2",
    ordinal: 5,
    severity: "nit",
    title: "Unused `includes` variable",
    body: "Left over from the first approach.",
    path: "app/queries/projects_query.rb",
    side: "RIGHT",
    startLine: null,
    line: 12,
    quotedCode: null,
    suggestion: null,
  },
  {
    id: "f0",
    roundId: "rd_1296_1",
    ordinal: 1,
    severity: "major",
    title: "N+1 on owners in the list endpoint",
    body: "Each project loads its owner separately.",
    path: "app/controllers/projects_controller.rb",
    side: "RIGHT",
    startLine: null,
    line: 9,
    quotedCode: null,
    suggestion: null,
  },
];

function round(
  partial: Partial<ReviewRound> & Pick<ReviewRound, "id" | "prId" | "roundNo" | "status">,
): ReviewRound {
  return {
    kind: "initial",
    method: "standard",
    sessionId: "rsess_1",
    baseSha: "a1b2c3d4e5",
    headSha: "f6e7d8c9b0",
    summary: null,
    suggestedVerdict: null,
    draft: null,
    postedUrl: null,
    postedVerdict: null,
    postedAt: null,
    error: null,
    createdAt: ago(60),
    ...partial,
  };
}

export const rounds: Record<string, ReviewRound[]> = {
  pr_1296: [
    round({
      id: "rd_1296_1",
      prId: "pr_1296",
      roundNo: 1,
      status: "posted",
      postedVerdict: "REQUEST_CHANGES",
      postedUrl: "https://github.com/acme/web/pull/1296#pullrequestreview-1",
      postedAt: ago(60 * 26),
      createdAt: ago(60 * 27),
    }),
    round({
      id: "rd_1296_2",
      prId: "pr_1296",
      roundNo: 2,
      kind: "incremental",
      method: "superpowers",
      status: "awaiting_confirm",
      summary:
        "The preload fixes the default listing, but `include=owner` still triggers per-project queries. Also needs an index for the new join.",
      suggestedVerdict: "REQUEST_CHANGES",
      createdAt: ago(25),
    }),
  ],
  pr_1290: [
    round({
      id: "rd_1290_1",
      prId: "pr_1290",
      roundNo: 1,
      status: "posted",
      summary: "Config-only bump; lint passes with two rule renames handled.",
      suggestedVerdict: "APPROVE",
      postedVerdict: "APPROVE",
      postedUrl: "https://github.com/acme/web/pull/1290#pullrequestreview-2",
      postedAt: ago(90),
    }),
  ],
  pr_1288: [round({ id: "rd_1288_1", prId: "pr_1288", roundNo: 1, status: "reviewing", createdAt: ago(3) })],
  pr_57: [
    round({
      id: "rd_57_1",
      prId: "pr_57",
      roundNo: 1,
      status: "failed",
      error: "gh: HTTP 502 while fetching the diff (attempt 3 of 3)",
    }),
  ],
  pr_1250: [
    round({
      id: "rd_1250_1",
      prId: "pr_1250",
      roundNo: 1,
      status: "posted",
      postedVerdict: "APPROVE",
      postedUrl: "https://github.com/acme/web/pull/1250#pullrequestreview-3",
      postedAt: ago(60 * 50),
    }),
  ],
};

export const findings: Finding[] = findings1296;

function review(partial: Partial<ReviewPr> & Pick<ReviewPr, "id" | "number" | "title">): ReviewPr {
  return {
    workspaceId: "ws_web",
    worktreePath: `/Users/david/.software-factory/worktrees/web/review-pr-${partial.number}`,
    thread: `review:${partial.id}`,
    url: `https://github.com/acme/web/pull/${partial.number}`,
    author: null,
    source: "team",
    requestActive: true,
    isDraft: false,
    headSha: "f6e7d8c9b0",
    headRef: "feature",
    baseRef: "main",
    state: "OPEN",
    reviewDecision: "REVIEW_REQUIRED",
    updatedAtGh: ago(30),
    latestRound: rounds[partial.id]?.at(-1) ?? null,
    agentRunning: false,
    needsYou: 0,
    createdAt: ago(600),
    ...partial,
  };
}

export const reviews: ReviewPr[] = [
  review({
    id: "pr_1301",
    number: 1301,
    title: "Move billing webhooks onto the job queue",
    author: "mkim",
    headRef: "mkim/webhook-queue",
    updatedAtGh: ago(14),
  }),
  review({
    id: "pr_1296",
    number: 1296,
    title: "Fix N+1 query in the project listing",
    author: "jpark",
    source: "user",
    headRef: "jpark/projects-n-plus-one",
    needsYou: 1,
    updatedAtGh: ago(26),
  }),
  review({
    id: "pr_1288",
    number: 1288,
    title: "Add audit log CSV export",
    author: "slee",
    headRef: "slee/audit-export",
    agentRunning: true,
    updatedAtGh: ago(5),
  }),
  review({
    id: "pr_1290",
    number: 1290,
    title: "Bump eslint to v10",
    author: "renovate[bot]",
    headRef: "renovate/eslint-10",
    updatedAtGh: ago(95),
  }),
  review({
    id: "pr_57",
    workspaceId: "ws_api",
    number: 57,
    url: "https://github.com/acme/api/pull/57",
    title: "Retry outbound webhooks with exponential backoff",
    author: "tnguyen",
    source: "manual",
    requestActive: false,
    baseRef: "develop",
    headRef: "webhook-retries",
    updatedAtGh: ago(240),
  }),
  review({
    id: "pr_1250",
    number: 1250,
    title: "Remove the legacy auth middleware",
    author: "mkim",
    state: "MERGED",
    updatedAtGh: ago(60 * 48),
  }),
];

// PR #1296: review thread with a pending review_post confirmation
{
  const t: ThreadId = "review:pr_1296";
  const REVIEW_1296 = reviews.find((r) => r.id === "pr_1296")!.worktreePath;
  const draftReq = {
    roundId: "rd_1296_2",
    prUrl: "https://github.com/acme/web/pull/1296",
    event: "REQUEST_CHANGES" as const,
    body: "Thanks for the quick turnaround. The default listing is fixed, but two things still need changes before this can go in:\n\n- `include=owner` brings the N+1 back (inline)\n- the new join needs an index (inline)\n\nAlso, finding 4 is a question about archived projects.",
    commitSha: "f6e7d8c9b0a1",
    warnings: ["Finding 4 is on a deleted line, so it is posted in the review body instead."],
    comments: [
      {
        path: "app/serializers/project_serializer.rb",
        side: "RIGHT" as const,
        line: 22,
        startLine: 18,
        body: "With `include=owner` this calls `object.owner` again and skips the preload. Suggest reading the loaded association:\n\n```suggestion\nUserSerializer.new(object.association(:owner).target) if object.association(:owner).loaded?\n```",
        findingOrdinal: 1,
        anchorStatus: "exact" as const,
        note: null,
      },
      {
        path: "db/migrate/20261201_add_owner_join.rb",
        side: "RIGHT" as const,
        line: 8,
        startLine: null,
        body: "This join filters on `owner_id`; please add `add_index :projects, :owner_id, algorithm: :concurrently`.",
        findingOrdinal: 2,
        anchorStatus: "reanchored" as const,
        note: "Line 7 is not in the diff any more; moved to line 8.",
      },
      {
        path: "app/queries/projects_query.rb",
        side: "LEFT" as const,
        line: 31,
        startLine: null,
        body: "Was dropping archived projects for `all=true` intended?",
        findingOrdinal: 4,
        anchorStatus: "body_only" as const,
        note: "Deleted line; included in the review body.",
      },
    ],
  };
  interactions.push({
    id: "in_r1296",
    thread: t,
    kind: "review_post",
    status: "pending",
    request: draftReq,
    response: null,
    createdAt: ago(6),
    answeredAt: null,
  });
  const R = "rsess_2";
  events[t] = [
    ev(
      t,
      R,
      "session_start",
      { role: "review", model: "claude-opus-4-7", effort: "xhigh", resumed: false },
      25,
    ),
    ev(
      t,
      R,
      "user_text",
      { text: "Review the new commits on PR #1296 since round 1 (a1b2c3d..f6e7d8c).", source: "factory" },
      25,
    ),
    ev(
      t,
      R,
      "tool_call",
      {
        toolUseId: "tr_1",
        name: "Bash",
        input: { command: "git diff a1b2c3d..f6e7d8c --stat" },
        parent: null,
      },
      24,
    ),
    ev(
      t,
      R,
      "tool_result",
      {
        toolUseId: "tr_1",
        content:
          " app/queries/projects_query.rb | 24 +++--\n app/serializers/project_serializer.rb | 6 +-\n db/migrate/20261201_add_owner_join.rb | 9 +\n 3 files changed",
        isError: false,
        parent: null,
      },
      24,
    ),
    ev(
      t,
      R,
      "tool_call",
      {
        toolUseId: "tr_2",
        name: "Read",
        input: { file_path: `${REVIEW_1296}/app/serializers/project_serializer.rb` },
        parent: null,
      },
      23,
    ),
    ev(
      t,
      R,
      "tool_result",
      {
        toolUseId: "tr_2",
        content: "class ProjectSerializer < ApplicationSerializer\n  ...",
        isError: false,
        parent: null,
      },
      23,
    ),
    ev(
      t,
      R,
      "tool_call",
      { toolUseId: "tr_3", name: "mcp__factory__report_findings", input: {}, parent: null },
      20,
    ),
    ev(
      t,
      R,
      "tool_result",
      { toolUseId: "tr_3", content: `${findingsHeading("rd_1296_2")}\n`, isError: false, parent: null },
      20,
    ),
    ev(
      t,
      R,
      "result",
      {
        subtype: "success",
        isError: false,
        costUsd: 1.12,
        durationMs: 301_000,
        numTurns: 22,
        terminalReason: null,
        errors: [],
      },
      20,
    ),
    ev(
      t,
      R,
      "user_text",
      { text: "Post 1, 2 and 4 inline. Drop 3 and the nit. Request changes.", source: "user" },
      8,
    ),
    ev(
      t,
      R,
      "assistant_text",
      {
        text: "Drafted. Finding 4 sits on a deleted line, so it goes into the body. Please confirm:",
        parent: null,
      },
      6,
    ),
    ev(t, R, "interaction", { interactionId: "in_r1296", kind: "review_post" }, 6),
  ];
}

{
  const t: ThreadId = "review:pr_1290";
  events[t] = [
    ev(
      t,
      "rs3",
      "session_start",
      { role: "review", model: "claude-opus-4-7", effort: "xhigh", resumed: false },
      100,
    ),
    ev(
      t,
      "rs3",
      "assistant_text",
      {
        text: "Config-only change. Two renamed rules are handled in `eslint.config.js`. Approving.",
        parent: null,
      },
      96,
    ),
    ev(
      t,
      "rs3",
      "result",
      {
        subtype: "success",
        isError: false,
        costUsd: 0.21,
        durationMs: 64_000,
        numTurns: 5,
        terminalReason: null,
        errors: [],
      },
      96,
    ),
    ev(t, "rs3", "notice", { level: "info", text: "Posted an approval to GitHub." }, 90),
  ];
}

{
  const t: ThreadId = "review:pr_1288";
  events[t] = [
    ev(
      t,
      "rs4",
      "session_start",
      { role: "review", model: "claude-opus-4-7", effort: "xhigh", resumed: false },
      3,
    ),
    ev(t, "rs4", "user_text", { text: "Review PR #1288.", source: "factory" }, 3),
    ev(
      t,
      "rs4",
      "tool_call",
      { toolUseId: "tr_88", name: "Bash", input: { command: "gh pr diff 1288" }, parent: null },
      2,
    ),
  ];
}

{
  const t: ThreadId = "review:pr_57";
  events[t] = [
    ev(
      t,
      "rs5",
      "session_start",
      { role: "review", model: "claude-opus-4-7", effort: "xhigh", resumed: false },
      60,
    ),
    ev(
      t,
      "rs5",
      "result",
      {
        subtype: "error_during_execution",
        isError: true,
        costUsd: 0.02,
        durationMs: 9_000,
        numTurns: 1,
        terminalReason: "tool_error",
        errors: ["gh: HTTP 502 while fetching the diff"],
      },
      59,
    ),
  ];
}

for (const r of reviews) events[r.thread] ??= [];

function chat(partial: Partial<Chat> & Pick<Chat, "id" | "title">): Chat {
  return {
    workspaceId: "ws_web",
    thread: `chat:${partial.id}`,
    model: null,
    effort: null,
    agentRunning: false,
    activity: null,
    needsYou: 0,
    createdAt: ago(60 * 24),
    updatedAt: ago(60 * 20),
    archivedAt: null,
    ...partial,
  };
}

export const chats: Chat[] = [
  chat({ id: "ch_1", title: "Safari export bug", createdAt: ago(16), updatedAt: ago(12) }),
  chat({ id: "ch_2", title: "Where org memberships are cached" }),
  chat({ id: "ch_3", title: "What is left for the billing release", updatedAt: ago(60 * 44) }),
];

{
  const t: ThreadId = "chat:ch_1";
  const S = "chat_1";
  const started: StartResult[] = [
    {
      ref: "described",
      kind: "item",
      status: "started",
      id: "it_501",
      label: "Export button dead in Safari",
      message: "Discuss, auto-advance off",
    },
  ];
  const repo = workspaces.find((w) => w.id === "ws_web")!.repoPath;
  events[t] = [
    ev(
      t,
      S,
      "user_text",
      { text: "Did anything about the CSV export change in the last two weeks?", source: "user" },
      16,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tc_1",
        name: "Bash",
        input: { command: `git -C ${repo} log --since=2.weeks --oneline -- src/export` },
        parent: null,
      },
      16,
    ),
    ev(
      t,
      S,
      "tool_result",
      {
        toolUseId: "tc_1",
        content: "4be19d2 Stream large CSV exports",
        isError: false,
        parent: null,
      },
      16,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tc_2",
        name: "Read",
        input: { file_path: `${repo}/src/export/download.ts` },
        parent: null,
      },
      15,
    ),
    ev(
      t,
      S,
      "tool_result",
      { toolUseId: "tc_2", content: "export async function download() {}", isError: false, parent: null },
      15,
    ),
    ev(
      t,
      S,
      "assistant_text",
      {
        text: "One commit: `4be19d2`, *Stream large CSV exports*. The download now goes through `showSaveFilePicker` in `src/export/download.ts`, which Safari does not support.",
        parent: null,
      },
      15,
    ),
    ev(
      t,
      S,
      "user_text",
      {
        text: "That would explain the dead button in Safari. Look into it, but don't change anything yet.",
        source: "user",
      },
      13,
    ),
    ev(
      t,
      S,
      "tool_call",
      {
        toolUseId: "tc_3",
        name: "mcp__factory__start_implementation",
        input: { description: exportQuestion, startIn: "discuss" },
        parent: null,
      },
      13,
    ),
    ev(
      t,
      S,
      "tool_result",
      { toolUseId: "tc_3", content: JSON.stringify({ results: started }), isError: false, parent: null },
      12,
    ),
    ev(
      t,
      S,
      "assistant_text",
      {
        text: "Started in Discuss, so it only investigates. It stops there until you move it on.",
        parent: null,
      },
      12,
    ),
  ];
}
