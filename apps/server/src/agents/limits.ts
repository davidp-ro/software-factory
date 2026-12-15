import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Health, UsageWindow } from "@sf/shared";
import { bus } from "../bus";
import { childEnv, run } from "../exec";
import { viewerLogin } from "../github/api";
import { notify } from "../notify";
import { getSettings, kvGet, kvSet } from "../store";
import { errorMessage, log } from "../util";
import { agentEvents, setBackgroundGate, supervisor } from "./supervisor";

const WINDOW_LABELS: Record<string, string> = {
  five_hour: "5-hour",
  seven_day: "Weekly",
  seven_day_opus: "Weekly (Opus)",
  seven_day_sonnet: "Weekly (Sonnet)",
  seven_day_oauth_apps: "Weekly (apps)",
};

const health: Health = kvGet<Health>("health", {
  usage: { windows: [], subscription: null, fetchedAt: null, error: null },
  rateLimit: { status: "allowed", resetsAt: null, window: null },
  signIn: { method: null, endsAt: null, endsEarliest: null, error: null },
  gh: { ok: false, login: null, error: null },
  agents: { live: 0, running: 0, maxConcurrent: 3, queued: 0 },
});

export function getHealth(): Health {
  return { ...health, agents: supervisor.stats() };
}

function publish() {
  kvSet("health", health);
  bus.publish({ type: "health", health: getHealth() });
}

async function* never(): AsyncGenerator<never> {
  await new Promise(() => {});
}

export async function refreshUsage() {
  const q = query({ prompt: never(), options: { cwd: "/tmp", env: childEnv, settingSources: [] } });
  try {
    const u = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
    const windows: UsageWindow[] = [];
    const rl = (u.rate_limits ?? {}) as Record<string, any>;
    for (const [key, w] of Object.entries(rl)) {
      if (key === "model_scoped" && Array.isArray(w)) {
        for (const m of w)
          windows.push({
            key: `model:${m.display_name}`,
            label: `Weekly (${m.display_name})`,
            utilization: m.utilization,
            resetsAt: m.resets_at,
          });
      } else if (w && typeof w === "object" && "utilization" in w && WINDOW_LABELS[key]) {
        windows.push({ key, label: WINDOW_LABELS[key]!, utilization: w.utilization, resetsAt: w.resets_at });
      }
    }
    health.usage = {
      windows,
      subscription: u.subscription_type,
      fetchedAt: new Date().toISOString(),
      error: null,
    };
  } catch (err) {
    health.usage = { ...health.usage, error: errorMessage(err) };
  } finally {
    q.close();
  }
  publish();
}

export async function refreshSignIn() {
  try {
    const out = await run("claude", ["auth", "status", "--json"], { timeoutMs: 20_000 });
    const s = JSON.parse(out) as Record<string, any>;
    const text = await run("claude", ["auth", "status", "--text"], { timeoutMs: 20_000 }).catch(() => "");
    const range = text.match(/Sign-in ends: between (\d{4}-\d{2}-\d{2})/);
    health.signIn = {
      method: [s.authMethod, s.subscriptionType].filter(Boolean).join(" - ") || null,
      endsAt: s.loginExpiresAt ?? null,
      endsEarliest: range?.[1] ? new Date(`${range[1]}T00:00:00`).toISOString() : null,
      error: s.loggedIn === false ? "Not logged in" : null,
    };
  } catch (err) {
    health.signIn = { ...health.signIn, error: errorMessage(err) };
  }
  try {
    health.gh = { ok: true, login: await viewerLogin(), error: null };
  } catch (err) {
    health.gh = { ok: false, login: null, error: errorMessage(err) };
  }
  publish();
}

let resumeTimer: NodeJS.Timeout | null = null;
const rateLimitedWaiters = new Set<() => void>();

/** Called when the limit clears, so owners can resume work they parked. */
export function onLimitCleared(fn: () => void) {
  rateLimitedWaiters.add(fn);
}

function clearLimit() {
  health.rateLimit = { status: "allowed", resetsAt: null, window: null };
  publish();
  supervisor.pump();
  for (const fn of rateLimitedWaiters) fn();
}

export function isRateLimited() {
  return health.rateLimit.status === "rejected";
}

agentEvents.on("rate_limit", (info: any) => {
  const prev = health.rateLimit.status;
  const resetsAt = info.resetsAt ? new Date(info.resetsAt * 1000).toISOString() : null;
  health.rateLimit = { status: info.status, resetsAt, window: info.rateLimitType ?? null };
  if (info.utilization != null && info.rateLimitType) {
    const w = health.usage.windows.find((x) => x.key === info.rateLimitType);
    if (w) w.utilization = Math.round(info.utilization * (info.utilization <= 1 ? 100 : 1));
  }
  publish();
  if (info.status === "rejected" && prev !== "rejected") {
    notify(
      "Usage limit reached",
      resetsAt
        ? `Agents paused until ${new Date(resetsAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}`
        : "Agents paused",
    );
    if (resumeTimer) clearTimeout(resumeTimer);
    const delay = resetsAt
      ? Math.max(30_000, new Date(resetsAt).getTime() - Date.now() + 30_000)
      : 15 * 60_000;
    resumeTimer = setTimeout(clearLimit, delay);
  }
});

setBackgroundGate(() => {
  if (isRateLimited()) return "rate_limited";
  const pct = getSettings().pauseBackgroundAbovePct;
  const hot = health.usage.windows.find(
    (w) => (w.key === "five_hour" || w.key === "seven_day") && (w.utilization ?? 0) >= pct,
  );
  return hot ? `usage_above_${pct}` : null;
});

export function startLimitsMonitor() {
  const usage = () => refreshUsage().catch((e) => log.warn("usage refresh failed", errorMessage(e)));
  const signIn = () => refreshSignIn().catch((e) => log.warn("sign-in refresh failed", errorMessage(e)));
  usage();
  signIn();
  setInterval(usage, 5 * 60_000).unref();
  setInterval(signIn, 60 * 60_000).unref();
  setInterval(() => bus.publish({ type: "health", health: getHealth() }), 15_000).unref();
}
