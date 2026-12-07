import { existsSync } from "node:fs";
import { config } from "./config";
import { run } from "./exec";
import { getSettings } from "./store";
import { log } from "./util";

const recent = new Map<string, number>();
const TERMINAL_NOTIFIER = ["/opt/homebrew/bin/terminal-notifier", "/usr/local/bin/terminal-notifier"].find(
  (p) => existsSync(p),
);

function appUrl(path: string) {
  const base = getSettings().publicUrl || `http://127.0.0.1:${config.port}`;
  return `${base.replace(/\/$/, "")}${path}`;
}

const escapeAppleScript = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/** Native macOS notification. Identical notifications within a minute are dropped. */
export function notify(title: string, body: string, path = "/overview") {
  if (!getSettings().notifications) return;
  const key = `${title}|${body}`;
  const t = Date.now();
  if ((recent.get(key) ?? 0) > t - 60_000) return;
  recent.set(key, t);
  const subtitle = "Software Factory";
  const p = TERMINAL_NOTIFIER
    ? run(TERMINAL_NOTIFIER, [
        "-title",
        title,
        "-subtitle",
        subtitle,
        "-message",
        body.slice(0, 240),
        "-open",
        appUrl(path),
        "-group",
        key.slice(0, 60),
      ])
    : run("osascript", [
        "-e",
        `display notification "${escapeAppleScript(body.slice(0, 240))}" with title "${escapeAppleScript(title)}" subtitle "${subtitle}"`,
      ]);
  p.catch((err) => log.warn("notification failed", err.message));
}

export function threadPath(thread: string) {
  const [kind, id] = thread.split(":");
  if (kind === "item") return `/implement/${id}`;
  return kind === "chat" ? `/chat/${id}` : `/review/${id}`;
}
