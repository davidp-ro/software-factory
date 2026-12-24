import { homedir } from "node:os";
import { join } from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";

export const claudeDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");

/** A session's settings with the denylisted plugins off, except those its role turns on itself. */
export function pluginSettings(denylist: string[], settings: Options["settings"]) {
  const own = typeof settings === "object" ? settings : {};
  return {
    ...own,
    enabledPlugins: { ...Object.fromEntries(denylist.map((p) => [p, false])), ...own.enabledPlugins },
  };
}
