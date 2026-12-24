# Software Factory - design and build plan

## Context

David wants a personal "software factory": a local tool that takes a Linear ticket through Planning -> Implement -> PR -> Refinement using Claude Code agents in per-ticket git worktrees, plus a Review track where an agent drafts findings on other people's PRs and David decides in chat what gets posted. It is "my factory", not a product: single user, macOS, no over-abstraction. Everything must keep running with the UI closed, so a persistent local server owns all state and agents and the UI is a PWA window onto it.

The project folder (`/Users/david/Developer/projects/software-factory`) is empty and not yet a git repo. Greenfield.

### Decided with David
- **Autonomy:** Implement and Refinement run in Claude Code **auto mode**; anything the classifier will not approve surfaces as an approval card.
- **Claude setup:** agents inherit the full local Claude Code setup **minus a plugin denylist** (superpowers off by default).
- **Review posting:** nothing reaches GitHub without a **confirm card** showing the exact review.
- **In v1:** react to failing CI, reply in review threads and resolve fixed ones, macOS notifications, Linear status sync.

### Calls I made (say so if you disagree)
- **Pinned bundled binary.** The Agent SDK ships its own Claude Code binary rather than calling the installed `claude`. I keep that and pin the SDK version, so an auto-update of your CLI cannot change behavior under running agents. It still uses your `~/.claude` login, config, plugins and session store.
- **Refinement gets its own session**, seeded with the approved plan, the PR description and the branch diff, and reused across feedback batches. Resuming the full Implement context for each small fix would re-read it uncached against your usage limits. The chat view still shows one continuous thread per item.
- **The server performs all GitHub writes** (open PR, thread replies, resolves, overview comment, reviews) through tools the agents call. That gives a ledger of our own comment IDs, which is what stops Refinement from reacting to itself, since agents post as you.
- **PR feedback is untrusted input.** Refinement acts only on authors who are repo owner/member/collaborator or allowlisted bots, and edits to `.github/workflows/**` need approval.
- **Max 3 agent turns at once** (setting), your own chat messages first. On a usage-limit rejection everything pauses and resumes at the reset time.
- **Third track is named "Review"**; "Refinement" is only a stage of an item. The first track is named "Work" in the UI; "Implement" is one of its stages, and its URLs still say `implement`.
- Worktrees live in `~/.software-factory/worktrees/<repo>/<branch>`; drift from base is handled by merge, never rebase (auto mode blocks force pushes); daemon on `127.0.0.1:4317`.

### Verified facts the design rests on
- Machine: Claude Code 2.1.336 (Claude Max, sign-in ends ~2026-12-29), `gh` 2.92 with `repo`, `read:org`, `workflow`; Node 22.16; pnpm 10; Linear MCP plugin connected (`mcp__plugin_linear_linear__*`); `terminal-notifier` not installed.
- `@anthropic-ai/claude-agent-sdk` 0.3.337 (checked against the published `sdk.d.ts` and docs):
  - `permissionMode: 'plan' | 'auto' | 'default' | 'dontAsk'`, and on a live session `setPermissionMode()`, `setModel()`, `applyFlagSettings({ effortLevel })`, `interrupt()`
  - `canUseTool` can stay pending indefinitely; `AskUserQuestion`, plan-mode edits and auto-mode fallbacks reach it
  - `resume` by session id, pre-assigned `sessionId`, in-process MCP tools (`createSdkMcpServer` + `tool()`), programmatic hooks, `outputFormat`, `planModeInstructions`, inline `settings` (`enabledPlugins`)
  - plan usage windows (5-hour, weekly, per-model) through an experimental usage call, plus `rate_limit_event` messages
- Auto mode lets `git push` to branches of the current repo run unprompted; it blocks force pushes and amending pushed commits; after 3 blocks in a row or 20 per session it falls back to prompting.
- The system prompt is snapshotted once per conversation, so mode instructions are sent as turn messages.
- GitHub (checked by GraphQL introspection and a live read): a full PR snapshot costs 1 rate-limit point; `reviewThreads` has no "since" filter; `addPullRequestReview` posts verdict + body + line comments atomically but cannot carry file-level comments.

## Approach

1. **Node daemon on the Claude Agent SDK (chosen).** Typed message stream, callbacks for questions and approvals, live model/mode/effort switching, usage data. Least code we own for the most control.
2. Spawning `claude -p --output-format stream-json` ourselves. Same engine, but we would hand-roll the control protocol the SDK already implements.
3. Claude Code background sessions (`claude --bg`). Persistence for free, but no structured stream or control surface for a custom UI.

## Architecture

```
launchd LaunchAgent -> factory daemon (Node 22, 127.0.0.1:4317)
   |- HTTP API (Hono) + SSE + serves the built PWA
   |- SQLite (better-sqlite3, WAL)            ~/.software-factory/db.sqlite
   |- Agent supervisor -> Claude Code subprocesses (Agent SDK), one per live session
   |- GitHub poller (gh): review inbox + PR snapshots for Refinement
   |- Jobs outbox (Linear sync, cleanup)  |- Limits + sign-in monitor  |- Notifier
```

- **Realtime: SSE.** Traffic is server -> UI only; UI actions are plain POSTs. `Last-Event-ID` maps onto the monotonic event log id, so a reopened UI replays without gaps.
- **Crash-only agents.** Session and interaction rows are written before anything is spawned or shown. An answer is delivered by resolving the pending callback if the process is alive, or by resuming the session with the answer as a message if it is not. The idle reaper uses the same resume path, so it is exercised daily, not only after crashes.
- **Subprocess lifetime.** Alive while a turn runs, briefly after it, and while an interaction is freshly pending; otherwise closed and resumed lazily. Processes run in their own process group; stragglers are killed at boot before any resume.
- **Environment.** At boot the daemon captures the login shell environment (so `gh`, `git`, `pnpm` resolve under launchd) and sets `GIT_TERMINAL_PROMPT=0`, `GH_PROMPT_DISABLED=1`. `caffeinate -i` is held while turns run.
- **Local attack surface.** A localhost server that runs auto-mode agents must not be callable by a web page: strict `Host`/`Origin` checks, a SameSite token cookie, no CORS. All `gh`/`git` calls use `execFile` with argument arrays.
- **Dev instance.** `SF_HOME` + port override run a second instance, so working on the factory never restarts the one that is running agents.

### Repo layout (pnpm workspace)

```
apps/server/src/
  main.ts                 boot, recovery, graceful shutdown
  db/                     schema, migrations
  http/                   routes, sse.ts, guard.ts, static PWA
  agents/supervisor.ts    session registry, scheduler, canUseTool bridge, hooks, idle reaper
  agents/mapper.ts        SDK message -> event log + ephemeral deltas
  agents/profiles.ts      SDK options per role
  agents/tools.ts         in-process MCP tools (below)
  agents/limits.ts        usage windows, rate-limit pause/resume, sign-in expiry
  agents/prompts/         mode briefings
  items/                  machine.ts (pure transitions), intake.ts, worktrees.ts
  reviews/                rounds.ts, diffIndex.ts (anchor validate + repair), poster.ts
  github/                 gh.ts, queries.ts, poller.ts, feedback.ts (classify, dedupe, debounce)
  notify.ts  jobs.ts
apps/web/src/             routes/{overview,implement,review,settings}, components/, lib/{api,sse}.ts
packages/shared/          zod schemas: API payloads, events, interactions, findings
scripts/                  install-service.ts, spikes/
```

Stack: TypeScript, Hono, better-sqlite3 + Drizzle, zod, Vitest, Biome; React 19, Vite, TanStack Router + Query, Tailwind v4, Radix primitives, `vite-plugin-pwa`.

### Agent profiles

| Role | Default model | Mode | Notes |
|---|---|---|---|
| Prep (intake) | Haiku | `dontAsk`, Linear read tools only | One shot, returns ticket context via `outputFormat`; fails loudly if Linear is not connected |
| Discuss | your Claude Code default | `auto` | Answers and investigates; told not to change code unless asked, and never to commit or push |
| Planning | your Claude Code default | `plan` | Questions via `AskUserQuestion`; ends with `ExitPlanMode` -> plan card |
| Implement | your Claude Code default | `auto` | Continues the Planning session; ends with `open_pr` |
| Refinement | your Claude Code default | `auto` | Own session, one turn per feedback batch |
| Reviewer + review chat | your Claude Code default | `default`, read-only allowlist | Never runs PR code; fans out to pr-review-toolkit subagents |
| Linear sync | Haiku | `dontAsk`, Linear status tools only | One-shot status updates from the jobs outbox |

Per-mode default model and effort are settings; each item can override model (list from `supportedModels()`), effort (`low`..`max`) and mode at any time.

Factory tools (server-executed, zod-validated): `open_pr`, `pr_reply_thread`, `pr_resolve_thread`, `pr_post_overview`, `report_findings`, `propose_review`.

### Work track

1. **Intake.** Linear ID or URL, or a description of the work, + base branch (default: repo default branch). Described work skips the prep agent and Linear: a one-shot Haiku call names it, and its branch is `<title>-<4 characters of the item id>`. The prep agent reads the issue, project, milestone, documents, attachments and comments, and returns structured context including Linear's suggested branch name.
2. **Worktree.** `git fetch origin <base>`, then `git worktree add -b <branch> <path> origin/<base>`. The workspace's copy globs (for example `.env*`) and setup script run before the first turn, logged into the chat; failure is retryable. Linear issue -> In Progress (set only if different).
3. **Planning.** The kickoff message carries the prep context and names the documents the agent can pull. Questions render as cards (options, free text, or a general reply). The plan renders with **Approve and implement** / **Approve only** / **Send feedback**.
4. **Implement.** Approval switches the live session to `auto`. The agent finishes by calling `open_pr({title, body})`; the server checks the tree is clean and pushed, creates a non-draft PR against the item's base, and records it. Backstop: a hook on `gh pr create` and a turn-end check find PRs opened another way (drafts are marked ready). No PR after one nudge -> the item waits for you. PR open -> Refinement, Linear -> In Review.
5. **Refinement.**
   - The poller snapshots the PR and diffs it locally, keyed by GitHub node id + body hash: review thread comments, review bodies, issue comments, and failed checks on the current head (reported once no checks are pending).
   - Events are batched: 2 min quiet window, 10 min cap, held while the agent is running or checks are pending.
   - Per batch the agent analyzes each entry, implements what is relevant, pushes, replies in each thread (addressed or declined with reason), resolves fixed ones, and posts one overview comment. Direct `gh pr comment` / `gh api` writes are denied by a hook so everything goes through the ledger.
   - Loop guards: a thread escalates to you after 2 agent replies; re-raised declined findings are suppressed by fingerprint; the same check failing after 3 pushes escalates; 5 batches with no human input pauses the item.
   - PR merged -> done, watcher stops, worktree removed if clean and pushed. PR closed unmerged -> parked for you to reopen or archive.
6. **Discuss** sits before Planning and never advances by itself. Pushing, opening a PR and changing anything else on GitHub ask first there, whatever the switch says. Described work starts there by default; any item can be moved there.
7. **Auto-advance** is a switch on each item (on for tickets, off for described work). The rules are in `items/advance.ts`:

   | Event | On | Off |
   |---|---|---|
   | Plan approved | Implements | Waits in Planning with the plan saved |
   | Implement turn ends without a PR | One nudge, then waits for you | Goes idle |
   | Agent opens a PR or changes anything else on GitHub, through the factory's tools, `gh` or another MCP server | Runs | Approval card first |
   | PR open | Refinement | Stays; feedback collects until you pick Refinement |

   Turning it on moves an idle item from where it waits: an open PR goes to Refinement, an approved plan gets implemented, and an implementation without a PR is asked for one.

8. **Controls:** send a message at any time (queued into the running turn), Stop, switch mode now or after the current turn, switch model and effort live.

### Review track

- **Inbox:** per workspace, open non-draft PRs with review requested from you or from the configured team (default `engineering`), plus PRs added by number or URL. Rows persist after you review; a re-request re-notifies.
- **Start review (button only):** fetch `pull/<n>/head` into a detached review worktree (a ref is kept per round so force-pushed commits stay diffable). The reviewer gets a diff annotated with line labels and calls `report_findings` with `{severity, title, body, path, side, startLine, line, quotedCode}` per item. Findings show in the thread where they were reported, as a numbered list with code context: the tool result names the round, and the UI puts that round's findings in its place.
- **Chat:** you tick findings and **Draft review** writes the request into the message box, or you reply in natural language ("post 1, 3 and 5, soften 3, request changes"). The agent calls `propose_review({event, body, comments})`.
- **Confirm card:** the server validates every comment against GitHub's own patch for the pinned commit, re-anchors by quoted code when a line is off, and folds what cannot be anchored into the body with a permalink. The card shows that post-repair payload, flagged where repaired. **Post** is a server action (idempotent, works even if the agent process is gone) that re-checks the head SHA and submits one atomic review. **Cancel** or a new proposal returns to chat.
- **After posting:** **New round** resumes the session with a digest of prior findings, the diff since the last reviewed SHA, and the outcome of posted threads. **Start fresh** starts a new session with none of that.

### Overview, notifications, settings

- **Overview (all workspaces):** items, reviews and chats grouped by how much they need you (waiting on you, running, idle, watching PRs, reviews in progress), each with its place on the line; empty groups are hidden; usage bars (5-hour, weekly, per-model, reset times); sign-in expiry from `claude auth status --json`. The PWA app badge shows the "needs you" count.
- **Notifications** come from the daemon, so they work with the UI closed: question asked, plan ready, approval or review confirmation pending, item paused or failed, new PR to review, usage limit hit. `terminal-notifier` when installed (click opens the item), `osascript` otherwise.
- **Settings:** per-mode model/effort defaults, plugin denylist, concurrency cap, polling and loop-guard numbers, bot allow/ignore lists. Per workspace: repo path, review team slug, base branch, worktree root, setup script, copy globs, allow rules for test/lint/build commands.

### Data model (SQLite)

`workspaces`, `items`, `agent_sessions` (with lineage), `events` (append-only, global sequence = SSE id, backs chat and replay), `interactions` (question / tool_approval / plan_approval / review_post; pending -> answered -> delivered), `prs`, `review_rounds`, `findings`, `gh_feedback` (inbound, per-row state), `gh_batches`, `gh_outbound` (ledger of our own posts, idempotency keys), `rate_limits`, `jobs`, `settings`.

## Build phases

Each phase ends in something runnable and is committed locally (no co-author trailer, per AGENTS.md). The first commit adds this document as `docs/design.md`.

0. **Spikes** (`scripts/spikes/`, throwaway, a written result each): bundled binary uses the existing login; kill during a pending question then answer by resume; how `ExitPlanMode` reaches `canUseTool`, where the plan text comes from, and which mode follows; usage call on an idle query without spending tokens; `enabledPlugins` overrides really drop a plugin's hooks and MCP servers; keychain and `gh` access from a LaunchAgent; on a scratch PR, the error shape for an off-diff review comment.
1. **Daemon + one chat.** Workspace scaffold, SQLite, supervisor, mapper, SSE, origin/token guard, minimal chat UI with question and approval cards, Stop, model/effort. *Verify:* chat in a scratch repo; `kill -9` the daemon mid-turn and mid-question, restart, recover; reload the browser and get a gapless replay.
2. **Workspaces, items, worktrees, Planning -> Implement, PR open, LaunchAgent.** *Verify:* with the UI closed, an item on a scratch GitHub repo goes plan -> approve -> implement -> non-draft PR.
3. **Linear intake and status sync.** *Verify:* a test issue seeds Planning and its status flips twice; with Linear disconnected, intake fails visibly instead of inventing context.
4. **Refinement.** *Verify on a scratch PR* with human comments, a failing workflow and a scripted always-replying bot: correct replies, resolves and one overview comment; no self-trigger; the guard pauses at its cap.
5. **Review track.** *Verify:* Cancel posts nothing; Post creates exactly one review identical to the card; an off-diff finding is repaired or folded; an incremental round references prior findings and a fresh one does not.
6. **Overview, limits, notifications, PWA polish, settings UI.** *Verify:* an injected limit rejection pauses and auto-resumes; expiry matches `claude auth status`; notifications arrive with the UI closed; Lighthouse confirms the PWA is installable; a cross-origin POST gets 403.

## Needed from David

- A scratch GitHub repo and a test Linear issue for end-to-end runs. I will ask before creating or posting anything on GitHub or Linear.
- OK to install the LaunchAgent when phase 2 reaches it.
- Optional: `brew install terminal-notifier` for clickable notifications.

## Verification

- **Unit (Vitest):** item transition function, feedback classify/dedupe/debounce, diff anchor validation and repair, SDK message -> event mapping; lifecycle tests against a fake agent session.
- **Per phase:** the verify step listed above, run against the scratch repo and test issue.
- **Resilience:** daemon killed mid-turn and with pending question, plan and review cards; all recover, tool approvals expire rather than replay.
- **UI:** Playwright / Chrome DevTools MCP smoke run over the three tracks.
