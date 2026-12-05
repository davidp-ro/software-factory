import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const home = process.env.SF_HOME ?? join(homedir(), ".software-factory");
const port = Number(process.env.SF_PORT ?? 4317);

export const config = {
  home,
  port,
  host: "127.0.0.1",
  dbPath: join(home, "db.sqlite"),
  worktreesDir: join(home, "worktrees"),
  reviewContextDir: join(home, "review-context"),
  logsDir: join(home, "logs"),
  webDist: resolve(import.meta.dirname, "../../web/dist"),
  /** Extra origins allowed to call the API, e.g. the Vite dev server. */
  extraOrigins: (process.env.SF_DEV_ORIGINS ?? "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  linearToolPrefix: "mcp__plugin_linear_linear__",
};

for (const dir of [config.home, config.worktreesDir, config.reviewContextDir, config.logsDir]) {
  mkdirSync(dir, { recursive: true });
}
