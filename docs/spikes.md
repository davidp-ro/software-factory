# Spike results (2026-12-05, Agent SDK 0.3.337, bundled Claude Code)

Scripts live in `apps/server/scripts/spikes/`. All runs used Haiku.

| Spike | Result |
|---|---|
| Bundled binary uses the existing login | Pass. `accountInfo()` reports the Claude Max login, `apiProvider: firstParty`. |
| `AskUserQuestion` round trip | Pass. `canUseTool` gets `{questions}` and `opts.toolUseID`; answering with `{questions, answers}` works. |
| `ExitPlanMode` in plan mode | Pass. `canUseTool("ExitPlanMode", {plan, planFilePath})`. Calling `setPermissionMode()` inside the callback before allowing switches the mode (`system/status` follows), and the agent continues implementing in the same turn. |
| Close while a question is pending, answer by resume | Pass. `q.close()` while `canUseTool` is pending, then `query({resume})` with "You asked X. My answer: Y" continues the same session correctly. |
| Usage on an idle query | Pass. A query whose prompt generator never yields can call `usage_EXPERIMENTAL_...()`, `accountInfo()`, `supportedModels()` at $0. Returns `five_hour`, `seven_day`, per-model windows with `utilization` and `resets_at`. |
| Plugin denylist via inline `settings.enabledPlugins` | Pass. `{ "superpowers@claude-plugins-official": false }` removes its 15 skills (and hooks). |
| Model list | `supportedModels()` returns aliases (`default`, `opus`, `fable`, `sonnet`, `haiku`) and pinned ids with `supportedEffortLevels`. |
| Session state | `system/session_state_changed` reports `running` / `requires_action` / `idle`. |

Not spiked (needs a scratch GitHub repo): the 422 shape for an off-diff review comment. The poster validates anchors against GitHub's patch before posting and reports any API error on the confirm card without changing the payload.

## Review sandbox (scripts/spikes/sandbox.ts)

Claude Code's Bash sandbox (`sandbox.enabled`, `allowUnsandboxedCommands: false`) plus `permissions.blockReadsOutsideWorkingDirectories`:

- Reads outside the working directories (`~/.zshrc`) and writes inside the checkout are denied by the OS.
- Network outside `allowedDomains` fails (curl to example.com).
- `gh` would need read access to `~/.config/gh`, Mach lookup to `com.apple.trustd*` / `com.apple.SecurityServer` for TLS verification (otherwise `OSStatus -26276`), and `GH_TOKEN` in the environment because the keychain is not reachable. Review sessions therefore get no GitHub access at all: the daemon writes the PR discussion into the review context directory, and the sandbox allows no network.
- `git` in a worktree needs read access to the main repository's `.git`.

## Superpowers reviews (scripts/spikes/superpowers-review.ts, 2026-12-24, Agent SDK 0.3.354)

A review session with the superpowers plugin enabled, `skills: ["superpowers:requesting-code-review"]` and only that skill's folder added to the readable paths:

- The skill and its `code-reviewer.md` template load, a subagent reviews the diff, and the findings land on the planted bugs' lines, on both sides of the diff.
- Subagents run in the background by default, which ends the turn before they report. `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` keeps the whole review in one turn.
- The built-in `ReportFindings` tool competes with the factory's `report_findings`, so it is disallowed and the factory tools are always loaded.
- Still denied: the rest of `~/.claude` (settings, other skills), `~/.zshrc`, git in the skill folder, network, writes in the checkout, and loading any other superpowers skill.

## Asking in auto mode (scripts/spikes/auto-ask.ts, 2026-12-24, Agent SDK 0.3.354)

A `PreToolUse` hook that returns `permissionDecision: "ask"` reaches `canUseTool` in `auto` mode, both for a Bash command and for an MCP tool listed in `allowedTools`. This is what puts the approval card in front of `open_pr` when an item's auto-advance is off.
