import { db } from "./db";
import { errorMessage, log, newId, now } from "./util";

type JobHandler = (payload: any) => Promise<void>;
const handlers = new Map<string, JobHandler>();

export function registerJob(kind: string, handler: JobHandler) {
  handlers.set(kind, handler);
}

export function enqueueJob(kind: string, payload: unknown, delayMs = 0) {
  db.prepare(
    "INSERT INTO jobs (id, kind, payload, status, run_after, created_at) VALUES (?, ?, ?, 'pending', ?, ?)",
  ).run(newId(), kind, JSON.stringify(payload), new Date(Date.now() + delayMs).toISOString(), now());
}

type JobRow = { id: string; kind: string; payload: string; attempts: number };
const MAX_ATTEMPTS = 4;
let busy = false;

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const jobs = db
      .prepare(
        "SELECT id, kind, payload, attempts FROM jobs WHERE status = 'pending' AND run_after <= ? ORDER BY run_after LIMIT 5",
      )
      .all(now()) as JobRow[];
    for (const job of jobs) {
      const handler = handlers.get(job.kind);
      if (!handler) continue;
      db.prepare("UPDATE jobs SET status = 'running', attempts = attempts + 1 WHERE id = ?").run(job.id);
      try {
        await handler(JSON.parse(job.payload));
        db.prepare("UPDATE jobs SET status = 'done' WHERE id = ?").run(job.id);
      } catch (err) {
        const attempts = job.attempts + 1;
        const retry = attempts < MAX_ATTEMPTS;
        log.warn(`job ${job.kind} failed (attempt ${attempts})`, errorMessage(err));
        db.prepare("UPDATE jobs SET status = ?, last_error = ?, run_after = ? WHERE id = ?").run(
          retry ? "pending" : "failed",
          errorMessage(err),
          new Date(Date.now() + 60_000 * 2 ** attempts).toISOString(),
          job.id,
        );
      }
    }
  } finally {
    busy = false;
  }
}

export function startJobs() {
  db.prepare("UPDATE jobs SET status = 'pending' WHERE status = 'running'").run();
  setInterval(() => void tick(), 5_000).unref();
}
