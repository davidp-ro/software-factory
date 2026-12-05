import { type ChildProcess, spawn } from "node:child_process";
import { serve } from "@hono/node-server";
import { startLimitsMonitor } from "./agents/limits";
import { recoverSessions, startReaper, supervisor } from "./agents/supervisor";
import { refreshModels, refreshPlugins } from "./catalog";
import { config } from "./config";
import { db } from "./db";
import { run } from "./exec";
import { startPoller } from "./github/poller";
import { createApp } from "./http/app";
import { recoverItems } from "./items/lifecycle";
import "./items/linear";
import { startJobs } from "./jobs";
import { recoverReviews, refreshReviewToken } from "./reviews/rounds";
import { errorMessage, log } from "./util";

/** Agent processes left over from a previous daemon run would race with resumed sessions. */
async function killStragglers() {
  const out = await run("ps", ["-E", "-ww", "-o", "pid=,command="]).catch(() => "");
  const tag = `SF_OWNER=${config.home}`;
  for (const line of out.split("\n")) {
    if (!line.includes(tag)) continue;
    const pid = Number(line.trim().split(/\s+/)[0]);
    if (!pid || pid === process.pid) continue;
    try {
      process.kill(pid, "SIGKILL");
      log.warn(`killed leftover agent process ${pid}`);
    } catch {}
  }
}

/** Keeps the Mac awake while agent turns run. */
function holdAwake() {
  let child: ChildProcess | null = null;
  setInterval(() => {
    const busy = supervisor.stats().running > 0;
    if (busy && !child) {
      child = spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
      child.on("exit", () => {
        child = null;
      });
    } else if (!busy && child) {
      child.kill();
      child = null;
    }
  }, 10_000).unref();
}

async function main() {
  await killStragglers();

  const interrupted = recoverSessions();
  recoverReviews();
  recoverItems(interrupted);

  const server = serve({ fetch: createApp().fetch, hostname: config.host, port: config.port }, (info) => {
    log.info(`software factory listening on http://${config.host}:${info.port} (home ${config.home})`);
  });

  startReaper();
  startJobs();
  startLimitsMonitor();
  startPoller();
  holdAwake();
  void refreshModels();
  void refreshPlugins();
  void refreshReviewToken();

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info(`${signal}: shutting down`);
    supervisor.shutdown();
    server.close();
    db.close();
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("unhandledRejection", (err) => log.error("unhandled rejection", errorMessage(err)));
}

main().catch((err) => {
  log.error("boot failed", err);
  process.exit(1);
});
