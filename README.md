<p align="center">
  <img src="apps/web/public/icon.svg" alt="Software Factory" width="96" height="96">
</p>

<h1 align="center">Software Factory</h1>

A personal, local orchestrator that drives Claude Code agents through the software lifecycle: it takes a Linear ticket, or work you describe, from plan to merged PR, drafts reviews of other people's PRs, and answers questions about your repos in chat. It is single-user and macOS-only by design.

A daemon owns all state and agents, so work keeps running with the UI closed. The UI is a PWA window onto it.

## What it does

- **Work.** Give it a Linear issue, or describe the work in your own words. For an issue, a prep agent pulls the ticket context first. Each item gets its own worktree and branch, and a Planning agent explores the code and asks questions before presenting a plan. Approving the plan switches the same session to auto mode to implement it, run the checks, push and open a PR.
- **Discuss.** For a bug to investigate or a question about a task. The agent reads the code, runs tests and answers in its own worktree, and goes no further until you move the item to another stage. Described work starts here unless you pick Planning.
- **Auto-advance.** A switch on each item. When on, an approved plan is implemented, the PR opens and its feedback is handled. When off, every stage waits for you, and opening the PR or changing anything else on GitHub asks first. Turning it on also moves an item that is already waiting. It starts on for Linear issues and off for described work.
- **Refinement.** Once the PR is open, a refinement agent handles review comments, AI review bots and failing CI in batches: it fixes what is relevant, declines what is not with a reason, replies in each thread, resolves fixed ones, posts one summary comment and re-requests reviews. Loop guards escalate to you instead of arguing forever.
- **Review.** PRs where your review (or your team's) is requested show up in an inbox. A sandboxed, read-only reviewer drafts findings; you tick the ones to post or say it in your own words, and nothing reaches GitHub until you confirm the exact review on a card. With the superpowers plugin installed, reviews use its code review skill: a separate agent reviews the diff and the reviewer checks each issue before reporting it. Turn it off in Settings or for a single round.
- **Chat.** Free-form chats per workspace that can read the repo and Linear, see the factory's work, and start items or reviews. Work without a ticket, or that starts in Discuss, shows you a card to approve first.
- **Overview.** What waits on you first, then what is running, idle or being watched, next to plan usage and reset times, sign-in expiry and agent concurrency in one place. macOS notifications come from the daemon, so they work with the UI closed.

Questions, tool approvals and plans surface as cards in the UI. Model, effort and mode can be switched per item at any time.

## How it looks

The app follows your system's light or dark mode, or the one you pick in Settings. These views use made-up data.

**Overview.** What waits on you comes first. The bar in front of each row shows the stage it is at.

| Light                                                                                                   | Dark                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [![Overview in light mode](docs/screenshots/overview-light.webp)](docs/screenshots/overview-light.webp) | [![Overview in dark mode](docs/screenshots/overview-dark.webp)](docs/screenshots/overview-dark.webp) |

**Work.** A plan ready for approval, with every stage of the item along the top.

| Light                                                                                       | Dark                                                                                     |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [![Work in light mode](docs/screenshots/work-light.webp)](docs/screenshots/work-light.webp) | [![Work in dark mode](docs/screenshots/work-dark.webp)](docs/screenshots/work-dark.webp) |

**Review.** Findings appear where the agent reported them. The ticked ones go into the draft.

| Light                                                                                             | Dark                                                                                           |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [![Review in light mode](docs/screenshots/review-light.webp)](docs/screenshots/review-light.webp) | [![Review in dark mode](docs/screenshots/review-dark.webp)](docs/screenshots/review-dark.webp) |

**New item.** Work can start from a description instead of a ticket.

| Light                                                                                                   | Dark                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [![New item in light mode](docs/screenshots/new-item-light.webp)](docs/screenshots/new-item-light.webp) | [![New item in dark mode](docs/screenshots/new-item-dark.webp)](docs/screenshots/new-item-dark.webp) |

## Requirements

- macOS
- Node 22.12+ and pnpm 10
- Claude Code, signed in (`claude auth status`). Agents use the Agent SDK's bundled binary but share your `~/.claude` login, config and plugins.
- The Linear plugin connected in Claude Code
- The GitHub CLI, signed in (`gh auth status`) with `repo`, `read:org` and `workflow` scopes
- Optional: `brew install terminal-notifier` for notifications that open the item when clicked

## Getting started

```sh
pnpm install
pnpm build              # builds the PWA the daemon serves
pnpm service:install    # runs the daemon as a LaunchAgent
```

Open <http://127.0.0.1:4317>, install it as an app from the browser if you like, and add a workspace (a local clone of a GitHub repo) under Workspaces. The installed app opens links in your default browser, whichever browser you installed it from. Each workspace has its own default base branch, review team, worktree setup script, files to copy into new worktrees (for example `.env*`) and allowed commands.

`pnpm service:uninstall` removes the LaunchAgent. Run `pnpm service:install` again after moving the repo, since the LaunchAgent points at its path. To run the daemon in the foreground instead, use `pnpm start`.

## Data

Everything the factory owns lives in `~/.software-factory` (override with `SF_HOME`):

| Path              | Contents                                                                                |
| ----------------- | --------------------------------------------------------------------------------------- |
| `db.sqlite`       | Workspaces, items, sessions, the event log, interactions, PR and review state, settings |
| `worktrees/`      | Per-ticket and per-review git worktrees                                                 |
| `review-context/` | PR discussion written out for sandboxed reviewers, which have no GitHub access          |
| `logs/`           | `daemon.log`                                                                            |

## Development

```sh
pnpm dev
```

This runs a second, independent instance so working on the factory never restarts the one running your agents: the dev server on port 4318 with its data in `~/.software-factory-dev`, and Vite on <http://localhost:5173> proxying to it. Set `VITE_MOCK=1` to run the UI against mock data with no server.

| Command                     |                            |
| --------------------------- | -------------------------- |
| `pnpm typecheck`            | Type checks every package  |
| `pnpm test`                 | Server unit tests (Vitest) |
| `pnpm lint` / `pnpm format` | Biome                      |

### Layout

```
apps/server/      Daemon: Hono HTTP API + SSE, SQLite, agent supervisor, GitHub poller, jobs, notifications
  src/agents/     Session supervisor, SDK message mapping, prompts, factory tools, usage limits
  src/items/      Work track lifecycle and worktrees
  src/refinement/ PR feedback watcher and batching
  src/reviews/    Review rounds, diff anchoring, posting
  src/chats/      Workspace chats
  src/github/     gh wrappers, queries, feedback classification
  scripts/        LaunchAgent installer and SDK spikes
apps/web/         React PWA (TanStack Router + Query, Tailwind, Radix)
packages/shared/  Types and constants shared by server and UI
docs/             Original design and build plan, spike results
```

## Security

The daemon runs auto-mode agents, so it only listens on `127.0.0.1` and no web page may drive it: requests are checked for an allowed `Host` and `Origin`, mutating API calls need a custom header that forces a CORS preflight the server never approves, and `gh` and `git` are called with argument arrays rather than a shell.

All GitHub writes go through server-side tools that keep a ledger of the factory's own posts, which is what stops refinement from reacting to itself. PR feedback is treated as untrusted input, and reviewers run in Claude Code's sandbox with a read-only checkout and no network.

To reach the UI from another hostname or device, set the public URL in Settings so its origin is allowed. Notification links use it too.

## License

[MIT](LICENSE)
