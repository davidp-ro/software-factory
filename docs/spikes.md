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
