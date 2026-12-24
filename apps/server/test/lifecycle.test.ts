import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  roles: new Map<string, any>(),
  send: vi.fn(),
  setPermissionMode: vi.fn(),
  setModel: vi.fn(),
  setEffort: vi.fn(),
  /** What the live agent process was told about its pending plan; null when the process is gone. */
  planAnswer: null as any,
  live: true,
  running: false,
  enqueueJob: vi.fn(),
  notify: vi.fn(),
  createWorktree: vi.fn(),
  titleFor: vi.fn(),
  prForBranch: vi.fn(),
  markReady: vi.fn(),
  draft: false,
}));

vi.mock("../src/agents/supervisor", async (original) => {
  const real = await original<typeof import("../src/agents/supervisor")>();
  return {
    ...real,
    registerRole: (role: string, def: unknown) => h.roles.set(role, def),
    supervisor: {
      send: h.send,
      setPermissionMode: h.setPermissionMode,
      setModel: h.setModel,
      setEffort: h.setEffort,
      isRunning: () => h.running,
      stop: vi.fn(),
      close: vi.fn(),
      resolvePending: (_s: string, _i: string, build: (p: { input: object }) => unknown) => {
        if (!h.live) return false;
        h.planAnswer = build({ input: {} });
        return true;
      },
    },
  };
});
vi.mock("../src/agents/limits", () => ({
  isRateLimited: () => false,
  onLimitCleared: vi.fn(),
  getHealth: () => ({ gh: { login: "me" } }),
}));
vi.mock("../src/agents/title", async (original) => ({ ...(await original<object>()), titleFor: h.titleFor }));
vi.mock("../src/items/worktrees", async (original) => ({
  ...(await original<object>()),
  createWorktree: h.createWorktree,
  copyGlobs: async () => [],
}));
vi.mock("../src/github/api", () => ({
  findPrForBranch: h.prForBranch,
  markReady: h.markReady,
  getPr: async (_repo: unknown, number: number) => ({
    id: "node",
    number,
    url: `https://github.com/o/r/pull/${number}`,
    title: "The PR",
    author: { login: "me" },
    headRefName: "b",
    headRefOid: "sha",
    baseRefName: "main",
    state: "OPEN",
    isDraft: h.draft,
  }),
}));
vi.mock("../src/github/poller", () => ({ pollItemPrSoon: vi.fn() }));
vi.mock("../src/jobs", () => ({ enqueueJob: h.enqueueJob, registerJob: vi.fn() }));
vi.mock("../src/notify", () => ({ notify: h.notify, threadPath: (t: string) => t }));

const { db } = await import("../src/db");
const { agentEvents, getSessionRow } = await import("../src/agents/supervisor");
const { respond } = await import("../src/agents/interactions");
const { createInteraction, getItem, getItemRow, itemThread, threadEvents, updateItem, updateSettings } =
  await import("../src/store");
const { createItem, onPrOpened, switchMode, updateItemSettings } = await import("../src/items/lifecycle");
const { requestReviewPolicy } = await import("../src/items/reviewers");
const { withLinearFooter } = await import("../src/items/pr-description");

const PLANNING = { model: "opus", effort: "xhigh" } as const;
const IMPLEMENT = { model: "sonnet", effort: "high" } as const;
const REFINEMENT = { model: "sonnet", effort: "medium" } as const;
const DISCUSS = { model: "opus", effort: "medium" } as const;

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { live: true, running: false, planAnswer: null, draft: false });
  h.createWorktree.mockImplementation(async (_ws: unknown, branch: string) => ({
    path: `/wt/${branch}`,
    adopted: false,
  }));
  h.titleFor.mockResolvedValue("Export button dead in Safari");
  h.prForBranch.mockResolvedValue(null);
  updateSettings({
    defaults: { discuss: DISCUSS, planning: PLANNING, implement: IMPLEMENT, refinement: REFINEMENT },
  });
  for (const t of ["events", "interactions", "sessions", "prs", "items", "workspaces"])
    db.prepare(`DELETE FROM ${t}`).run();
  db.prepare(
    "INSERT INTO workspaces (id, name, repo_path, gh_owner, gh_repo, default_base, created_at) VALUES ('ws', 'W', '/repo', 'o', 'r', 'main', '')",
  ).run();
});

const described = (over: object = {}) =>
  createItem({ workspaceId: "ws", description: "The export button does nothing in Safari.", ...over });

/** Creates described work and waits until its agent got the first message. */
async function started(over: object = {}) {
  const id = described(over);
  await vi.waitFor(() => expect(h.send).toHaveBeenCalled());
  const kickoff = h.send.mock.calls[0]![1] as string;
  h.send.mockClear();
  return { id, kickoff };
}

const lastMessage = () => h.send.mock.calls.at(-1)?.[1] as string;
const notices = (id: string) =>
  threadEvents(itemThread(id), null, 100)
    .events.filter((e) => e.kind === "notice")
    .map((e) => (e.payload as { text: string }).text)
    .join("\n");
const linearJobs = () =>
  h.enqueueJob.mock.calls.filter((c) => c[0] === "linear_status").map((c) => c[1].target);

async function endTurn(id: string) {
  const item = getItemRow(id);
  agentEvents.emit("turn_end", getSessionRow(item.session_id!), {
    type: "result",
    subtype: "success",
    is_error: false,
  } as never);
  // The handler is fired without being awaited.
  await new Promise((r) => setTimeout(r, 5));
}

describe("starting work without a ticket", () => {
  it("starts in Discuss, with auto-advance off", async () => {
    const { id, kickoff } = await started();
    const item = getItem(id);
    expect(item).toMatchObject({ mode: "discuss", autoAdvance: false, linearKey: null, status: "running" });
    expect(kickoff).toContain("The export button does nothing in Safari.");
    expect(kickoff).toContain("Discuss mode");
    expect(kickoff).not.toContain("Linear");
  });

  it("runs in auto mode in its own worktree, on a branch named after the title and the item", async () => {
    const { id } = await started();
    const branch = `export-button-dead-in-safari-${id.slice(0, 4)}`;
    expect(getItem(id)).toMatchObject({ branch, title: "Export button dead in Safari" });
    expect(getSessionRow(getItemRow(id).session_id!)).toMatchObject({
      cwd: `/wt/${branch}`,
      permission_mode: "auto",
      ...DISCUSS,
    });
  });

  it("shows what the user wrote as their message right away", () => {
    const id = described();
    expect(threadEvents(itemThread(id), null, 10).events[0]).toMatchObject({
      kind: "user_text",
      payload: { text: "The export button does nothing in Safari.", source: "user" },
    });
  });

  it("can start in Planning with auto-advance on instead", async () => {
    const { id, kickoff } = await started({ startIn: "planning", autoAdvance: true });
    expect(getItem(id)).toMatchObject({ mode: "planning", autoAdvance: true });
    expect(getSessionRow(getItemRow(id).session_id!)).toMatchObject({ permission_mode: "plan", ...PLANNING });
    expect(kickoff).toContain("ExitPlanMode");
  });

  it("never touches Linear", async () => {
    const { id } = await started({ startIn: "planning" });
    await switchMode(id, "implement", "now");
    await onPrOpened(id, 5);
    expect(linearJobs()).toEqual([]);
    expect(withLinearFooter(getItemRow(id), "The body")).toBe("The body");
  });

  it("allows several at once", async () => {
    described();
    expect(() => described()).not.toThrow();
  });

  it("needs either a ticket or a description", () => {
    expect(() => createItem({ workspaceId: "ws" })).toThrow(/describe/i);
    expect(() => createItem({ workspaceId: "ws", linear: "the login bug" })).toThrow(/Linear issue/);
  });
});

describe("starting from a ticket", () => {
  it("still plans and advances by itself", () => {
    const id = createItem({ workspaceId: "ws", linear: "ENG-12" });
    expect(getItem(id)).toMatchObject({ mode: "planning", autoAdvance: true, status: "intake", ...PLANNING });
  });

  it("can be discussed first, with a note", () => {
    const id = createItem({
      workspaceId: "ws",
      linear: "ENG-12",
      description: "Just tell me what this would touch",
      startIn: "discuss",
      autoAdvance: false,
    });
    expect(getItem(id)).toMatchObject({
      mode: "discuss",
      autoAdvance: false,
      description: "Just tell me what this would touch",
    });
  });
});

describe("the ticket's status in Linear", () => {
  async function provisioned(startIn: "discuss" | "planning") {
    const id = createItem({ workspaceId: "ws", linear: "ENG-12", startIn });
    const prep = db.prepare("SELECT * FROM sessions WHERE role = 'prep'").get() as { id: string };
    db.prepare(
      "INSERT INTO events (thread, session_id, kind, payload, created_at) VALUES ('t', ?, 'tool_call', ?, ''), ('t', ?, 'tool_result', ?, '')",
    ).run(
      prep.id,
      JSON.stringify({
        toolUseId: "u",
        name: "mcp__plugin_linear_linear__RetrieveEntities",
        input: { entities: [{ type: "Issue", id: "ENG-12" }] },
      }),
      prep.id,
      JSON.stringify({ toolUseId: "u", content: '{"entities":[{"identifier":"ENG-12"}]}', isError: false }),
    );
    h.send.mockClear();
    agentEvents.emit("turn_end", getSessionRow(prep.id), {
      type: "result",
      subtype: "success",
      is_error: false,
      permission_denials: [],
      structured_output: {
        title: "Fix export",
        url: "https://linear.app/x/issue/ENG-12",
        branchName: "eng-12-fix-export",
        documents: [],
        attachments: [],
        comments: [],
        openQuestions: [],
      },
    } as never);
    await vi.waitFor(() => expect(h.send).toHaveBeenCalled());
    return id;
  }

  it("moves to started when planning begins", async () => {
    await provisioned("planning");
    expect(linearJobs()).toEqual(["started"]);
  });

  it("is left alone while the ticket is only discussed", async () => {
    const id = await provisioned("discuss");
    expect(linearJobs()).toEqual([]);
    await switchMode(id, "planning", "now");
    expect(linearJobs()).toEqual(["started"]);
  });
});

describe("approving a plan", () => {
  async function planReady(over: object = {}) {
    const { id } = await started({ startIn: "planning", ...over });
    const rec = createInteraction({
      thread: itemThread(id),
      sessionId: getItemRow(id).session_id,
      kind: "plan_approval",
      toolUseId: "t",
      request: { plan: "# The plan", planFilePath: null },
    });
    return { id, rec };
  }

  it("implements it right away", async () => {
    const { id, rec } = await planReady();
    await respond(rec.id, { kind: "plan_approval", decision: "approve" });
    expect(getItem(id)).toMatchObject({ mode: "implement", planMd: "# The plan" });
    expect(h.setPermissionMode).toHaveBeenCalledWith(getItemRow(id).session_id, "auto");
    expect(h.planAnswer.behavior).toBe("allow");
  });

  it("only saves it, and waits in Planning", async () => {
    const { id, rec } = await planReady();
    await respond(rec.id, { kind: "plan_approval", decision: "approve_only" });
    const item = getItem(id);
    expect(item).toMatchObject({ mode: "planning", planMd: "# The plan" });
    expect(item.planApprovedAt).not.toBeNull();
    expect(h.setPermissionMode).not.toHaveBeenCalled();
    expect(h.planAnswer.behavior).toBe("deny");
    expect(h.planAnswer.message).toMatch(/approved/);
    expect(h.planAnswer.message).not.toMatch(/wants changes/);
    await endTurn(id);
    expect(getItem(id)).toMatchObject({ mode: "planning", status: "idle" });
  });

  it("only saves it when the agent process is gone too, without waking the agent", async () => {
    const { id, rec } = await planReady();
    h.live = false;
    await respond(rec.id, { kind: "plan_approval", decision: "approve_only" });
    expect(getItem(id)).toMatchObject({ mode: "planning", status: "idle", planMd: "# The plan" });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("still sends feedback back to the agent", async () => {
    const { id, rec } = await planReady();
    await respond(rec.id, { kind: "plan_approval", decision: "feedback", feedback: "Smaller steps" });
    expect(h.planAnswer.message).toContain("Smaller steps");
    expect(getItem(id).planMd).toBeNull();
  });

  it("no longer counts once the user wants another plan", async () => {
    const { id, rec } = await planReady();
    updateItem(id, { plan_md: "# Old", plan_approved_at: "now" });
    await respond(rec.id, { kind: "plan_approval", decision: "feedback", feedback: "Smaller steps" });
    expect(getItem(id).planApprovedAt).toBeNull();
    updateItem(id, { mode: "implement", plan_approved_at: "now" });
    await switchMode(id, "planning", "now");
    expect(getItem(id).planApprovedAt).toBeNull();
  });
});

describe("the end of a turn", () => {
  it("in Implement: nudges once, then needs the user, with auto-advance on", async () => {
    const { id } = await started({ autoAdvance: true });
    updateItem(id, { mode: "implement" });
    await endTurn(id);
    expect(lastMessage()).toContain("without an open pull request");
    h.send.mockClear();
    await endTurn(id);
    expect(h.send).not.toHaveBeenCalled();
    expect(getItem(id).status).toBe("waiting_user");
  });

  it("in Implement: just stops with auto-advance off", async () => {
    const { id } = await started();
    updateItem(id, { mode: "implement" });
    await endTurn(id);
    expect(h.send).not.toHaveBeenCalled();
    expect(getItem(id)).toMatchObject({ status: "idle", mode: "implement" });
    expect(h.notify).toHaveBeenCalled();
  });

  it("in Discuss: picks up a PR the agent opened from the command line", async () => {
    const { id } = await started();
    h.prForBranch.mockResolvedValue({ number: 5, state: "OPEN" });
    await endTurn(id);
    expect(getItem(id)).toMatchObject({ mode: "discuss", status: "idle" });
    expect(getItem(id).pr?.number).toBe(5);
  });

  it("in Discuss: never moves on, even with auto-advance on", async () => {
    const { id } = await started({ autoAdvance: true });
    await endTurn(id);
    expect(h.send).not.toHaveBeenCalled();
    expect(getItem(id)).toMatchObject({ status: "idle", mode: "discuss" });
  });
});

describe("when the PR opens", () => {
  it("moves to Refinement with auto-advance on", async () => {
    const { id } = await started({ autoAdvance: true });
    updateItem(id, { mode: "implement" });
    await onPrOpened(id, 5);
    expect(getItem(id)).toMatchObject({ mode: "refinement", status: "watching", ...REFINEMENT });
    expect(getItem(id).pr?.number).toBe(5);
  });

  it("stays put with auto-advance off, and says so once", async () => {
    const { id } = await started();
    updateItem(id, { mode: "implement" });
    h.prForBranch.mockResolvedValue({ number: 5, state: "OPEN" });
    await endTurn(id);
    expect(getItem(id)).toMatchObject({ mode: "implement", status: "idle" });
    expect(getItem(id).pr?.number).toBe(5);
    await endTurn(id);
    expect(notices(id).match(/PR opened/g)).toHaveLength(1);
    expect(notices(id)).toContain("switch to Refinement");
  });

  it("leaves a draft the user opened as a draft with auto-advance off", async () => {
    h.draft = true;
    const { id } = await started();
    updateItem(id, { mode: "implement" });
    await onPrOpened(id, 5);
    expect(h.markReady).not.toHaveBeenCalled();
    expect(getItem(id).pr?.isDraft).toBe(true);
    updateItem(id, { auto_advance: 1 });
    await onPrOpened(id, 5);
    expect(h.markReady).toHaveBeenCalled();
    expect(getItem(id).pr?.isDraft).toBe(false);
  });

  it("asks before opening one while auto-advance is off, following the switch as it changes", async () => {
    const { id } = await started();
    updateItem(id, { mode: "implement" });
    const session = getSessionRow(getItemRow(id).session_id!);
    const [{ matcher, hooks }] = h.roles.get("build").options(session).hooks.PreToolUse;
    expect(matcher).toBeUndefined();
    const decide = async (tool_name: string, tool_input: object) =>
      (await hooks[0]({ hook_event_name: "PreToolUse", tool_name, tool_input })).hookSpecificOutput
        ?.permissionDecision;
    expect(await decide("mcp__factory__open_pr", { title: "x" })).toBe("ask");
    expect(await decide("Bash", { command: "gh pr create --fill" })).toBe("ask");
    expect(await decide("Bash", { command: "git push" })).toBeUndefined();
    await updateItemSettings(id, { autoAdvance: true });
    expect(await decide("mcp__factory__open_pr", { title: "x" })).toBeUndefined();
  });

  it("asks before requesting a review from someone already on the PR while auto-advance is off", async () => {
    const { id } = await started();
    updateItem(id, { mode: "implement" });
    await onPrOpened(id, 5);
    db.prepare("UPDATE prs SET reviewers_json = ?").run(
      JSON.stringify([{ login: "ana", state: null, requested: false }]),
    );
    const session = getSessionRow(getItemRow(id).session_id!);
    const input = { reviewers: ["ana"] };
    expect(requestReviewPolicy(getItemRow(id), input)?.behavior).toBe("allow");
    const decide = () => h.roles.get("build").policy(session, "mcp__factory__request_review", input);
    expect(decide()).toBeNull();
    updateItem(id, { auto_advance: 1 });
    expect(decide()?.behavior).toBe("allow");
  });
});

describe("turning auto-advance on", () => {
  /** An item that waits between two stages. */
  async function waiting(patch: Parameters<typeof updateItem>[1]) {
    const { id } = await started();
    updateItem(id, { status: "idle", ...patch });
    return id;
  }

  it("implements a plan that was only approved", async () => {
    const id = await waiting({ mode: "planning", plan_md: "# Plan", plan_approved_at: "now" });
    await updateItemSettings(id, { autoAdvance: true });
    expect(getItem(id)).toMatchObject({ mode: "implement", status: "running", ...IMPLEMENT });
    expect(lastMessage()).toContain("Implement the current plan");
  });

  it("starts refinement on a PR that is already open", async () => {
    const id = await waiting({ mode: "implement" });
    await onPrOpened(id, 5);
    await updateItemSettings(id, { autoAdvance: true });
    expect(getItem(id)).toMatchObject({ mode: "refinement", status: "watching" });
  });

  it("asks for the PR an implementation stopped without", async () => {
    const id = await waiting({ mode: "implement" });
    await updateItemSettings(id, { autoAdvance: true });
    expect(lastMessage()).toContain("without an open pull request");
    expect(getItem(id).status).toBe("running");
    await endTurn(id);
    expect(getItem(id).status).toBe("waiting_user");
  });

  it("does nothing when it was on already, or for another setting", async () => {
    const id = await waiting({ mode: "implement", auto_advance: 1 });
    await updateItemSettings(id, { autoAdvance: true });
    await updateItemSettings(id, { effort: "low" });
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe("switching stage by hand", () => {
  it("into Discuss stops the work and asks where things stand", async () => {
    const { id } = await started({ startIn: "planning" });
    await switchMode(id, "discuss", "now");
    expect(getItem(id).mode).toBe("discuss");
    expect(h.setPermissionMode).toHaveBeenCalledWith(getItemRow(id).session_id, "auto");
    expect(lastMessage()).toContain("where things stand");
  });

  it("from Discuss to Planning asks for a plan from what was found", async () => {
    const { id } = await started();
    await switchMode(id, "planning", "now");
    expect(h.setPermissionMode).toHaveBeenCalledWith(getItemRow(id).session_id, "plan");
    expect(lastMessage()).toContain("from Discuss to Planning");
  });

  it("from Discuss to Implement does not pretend there is a plan", async () => {
    const { id } = await started();
    await switchMode(id, "implement", "now");
    expect(lastMessage()).toContain("without a written plan");
    updateItem(id, { mode: "discuss", plan_md: "# Plan", plan_approved_at: "now" });
    await switchMode(id, "implement", "now");
    expect(lastMessage()).not.toContain("without a written plan");
  });
});

describe("starting refinement by hand", () => {
  async function withDraft() {
    h.draft = true;
    const { id } = await started();
    updateItem(id, { mode: "implement" });
    await onPrOpened(id, 5);
    return id;
  }

  it("marks a draft PR ready for review", async () => {
    const id = await withDraft();
    await switchMode(id, "refinement", "now");
    expect(h.markReady).toHaveBeenCalledWith({ owner: "o", name: "r" }, 5);
    expect(getItem(id)).toMatchObject({ mode: "refinement", status: "watching" });
    expect(getItem(id).pr?.isDraft).toBe(false);
  });

  it("goes ahead and says so when GitHub refuses", async () => {
    const id = await withDraft();
    h.markReady.mockRejectedValueOnce(new Error("no permission"));
    await switchMode(id, "refinement", "now");
    expect(getItem(id)).toMatchObject({ mode: "refinement", status: "watching" });
    expect(getItem(id).pr?.isDraft).toBe(true);
    expect(notices(id)).toContain("still a draft");
  });
});

describe("the model and effort of each stage", () => {
  it("follow the stage's default", async () => {
    const { id } = await started();
    const sid = getItemRow(id).session_id;
    await switchMode(id, "planning", "now");
    expect(getItem(id)).toMatchObject(PLANNING);
    await switchMode(id, "implement", "now");
    expect(getItem(id)).toMatchObject(IMPLEMENT);
    expect(h.setModel).toHaveBeenLastCalledWith(sid, IMPLEMENT.model);
    expect(h.setEffort).toHaveBeenLastCalledWith(sid, IMPLEMENT.effort);
  });

  it("stay as picked by hand", async () => {
    const { id } = await started();
    await updateItemSettings(id, { effort: "max" });
    await switchMode(id, "implement", "now");
    expect(getItem(id)).toMatchObject({ model: DISCUSS.model, effort: "max" });
    updateItem(id, { auto_advance: 1 });
    await onPrOpened(id, 5);
    expect(getItem(id)).toMatchObject({ mode: "refinement", effort: "max" });
  });

  it("reach a session that ran with other ones, even when the item already has them", async () => {
    const { id } = await started();
    updateItem(id, { mode: "planning", ...IMPLEMENT });
    const sid = getItemRow(id).session_id;
    await switchMode(id, "implement", "now");
    expect(h.setModel).toHaveBeenCalledWith(sid, IMPLEMENT.model);
    expect(h.setEffort).toHaveBeenCalledWith(sid, IMPLEMENT.effort);
  });

  it("are not fixed by flipping auto-advance", async () => {
    const { id } = await started();
    await updateItemSettings(id, { autoAdvance: true });
    await switchMode(id, "implement", "now");
    expect(getItem(id)).toMatchObject({ autoAdvance: true, ...IMPLEMENT });
  });
});
