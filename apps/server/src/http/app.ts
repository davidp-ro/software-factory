import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  AddReviewBody,
  type Bootstrap,
  CreateItemBody,
  CreateWorkspaceBody,
  InteractionResponse,
  NewRoundBody,
  SendMessageBody,
  SwitchModeBody,
  UpdateItemBody,
  UpdateSettingsBody,
  UpdateWorkspaceBody,
} from "@sf/shared";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ZodError, type z } from "zod";
import { respond } from "../agents/interactions";
import { getHealth, refreshSignIn, refreshUsage } from "../agents/limits";
import { supervisor } from "../agents/supervisor";
import { getInstalledPlugins, getModels, refreshModels, refreshPlugins } from "../catalog";
import { config } from "../config";
import { pollNow } from "../github/poller";
import {
  archiveItem,
  createItem,
  retryItem,
  sendItemMessage,
  stopItem,
  switchMode,
  updateItemSettings,
} from "../items/lifecycle";
import {
  addReview,
  dismissReview,
  getReviewDetail,
  newRound,
  sendReviewMessage,
  startReview,
  stopReview,
} from "../reviews/rounds";
import {
  BadRequest,
  getItem,
  getReview,
  getSettings,
  lastSeq,
  listInteractionsForUi,
  listItems,
  listReviews,
  listWorkspaces,
  NotFound,
  threadEvents,
  updateSettings,
} from "../store";
import { errorMessage, log } from "../util";
import { createWorkspace, deleteWorkspace, listBranches, updateWorkspace } from "../workspaces";
import { guard } from "./guard";
import { stream } from "./sse";

async function body<T extends z.ZodType>(
  c: { req: { json: () => Promise<unknown> } },
  schema: T,
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    raw = {};
  }
  return schema.parse(raw);
}

export function bootstrap(): Bootstrap {
  return {
    workspaces: listWorkspaces(),
    items: listItems(),
    reviews: listReviews(),
    interactions: listInteractionsForUi(),
    health: { ...getHealth(), agents: supervisor.stats() },
    settings: getSettings(),
    models: getModels(),
    installedPlugins: getInstalledPlugins(),
    lastSeq: lastSeq(),
  };
}

export function createApp() {
  const app = new Hono();
  app.use("*", guard);

  app.onError((err, c) => {
    let status: ContentfulStatusCode = 500;
    let message = errorMessage(err);
    if (err instanceof NotFound) status = 404;
    else if (err instanceof BadRequest) status = 400;
    else if (err instanceof ZodError) {
      status = 400;
      message = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    } else log.error(`${c.req.method} ${c.req.path} failed`, err);
    return c.json({ error: message }, status);
  });

  const api = new Hono();

  api.get("/bootstrap", (c) => c.json(bootstrap()));
  api.get("/stream", (c) => stream(c));
  api.get("/threads/:thread/events", (c) => {
    const before = c.req.query("before");
    const limit = Math.min(Number(c.req.query("limit") ?? 200) || 200, 1000);
    return c.json(threadEvents(c.req.param("thread"), before ? Number(before) : null, limit));
  });

  // workspaces
  api.post("/workspaces", async (c) => c.json(await createWorkspace(await body(c, CreateWorkspaceBody))));
  api.patch("/workspaces/:id", async (c) =>
    c.json(updateWorkspace(c.req.param("id"), await body(c, UpdateWorkspaceBody))),
  );
  api.delete("/workspaces/:id", (c) => {
    deleteWorkspace(c.req.param("id"));
    return c.json({ ok: true });
  });
  api.get("/workspaces/:id/branches", async (c) => c.json(await listBranches(c.req.param("id"))));

  // items
  api.post("/items", async (c) => c.json(getItem(createItem(await body(c, CreateItemBody)))));
  api.patch("/items/:id", async (c) => {
    const id = c.req.param("id");
    await updateItemSettings(id, await body(c, UpdateItemBody));
    return c.json(getItem(id));
  });
  api.post("/items/:id/mode", async (c) => {
    const { mode, when } = await body(c, SwitchModeBody);
    await switchMode(c.req.param("id"), mode, when);
    return c.json({ ok: true });
  });
  api.post("/items/:id/messages", async (c) => {
    await sendItemMessage(c.req.param("id"), (await body(c, SendMessageBody)).text);
    return c.json({ ok: true });
  });
  api.post("/items/:id/stop", async (c) => {
    await stopItem(c.req.param("id"));
    return c.json({ ok: true });
  });
  api.post("/items/:id/retry", async (c) => {
    await retryItem(c.req.param("id"));
    return c.json({ ok: true });
  });
  api.post("/items/:id/archive", async (c) => {
    await archiveItem(c.req.param("id"));
    return c.json({ ok: true });
  });

  // interactions
  api.post("/interactions/:id/respond", async (c) => {
    await respond(c.req.param("id"), await body(c, InteractionResponse));
    return c.json({ ok: true });
  });

  // reviews
  api.post("/reviews", async (c) => {
    const { workspaceId, pr } = await body(c, AddReviewBody);
    return c.json(getReview(await addReview(workspaceId, pr)));
  });
  api.get("/reviews/:id", (c) => c.json(getReviewDetail(c.req.param("id"))));
  api.post("/reviews/:id/start", (c) => c.json(startReview(c.req.param("id"))));
  api.post("/reviews/:id/messages", async (c) => {
    sendReviewMessage(c.req.param("id"), (await body(c, SendMessageBody)).text);
    return c.json({ ok: true });
  });
  api.post("/reviews/:id/new-round", async (c) =>
    c.json(newRound(c.req.param("id"), (await body(c, NewRoundBody)).fresh)),
  );
  api.post("/reviews/:id/stop", async (c) => {
    await stopReview(c.req.param("id"));
    return c.json({ ok: true });
  });
  api.delete("/reviews/:id", (c) => {
    dismissReview(c.req.param("id"));
    return c.json({ ok: true });
  });

  // settings, health, polling
  api.patch("/settings", async (c) => c.json(updateSettings(await body(c, UpdateSettingsBody))));
  api.post("/health/refresh", async (c) => {
    await Promise.all([refreshUsage(), refreshSignIn(), refreshModels(), refreshPlugins()]);
    return c.json({ ...getHealth(), agents: supervisor.stats() });
  });
  api.post("/poll", async (c) => {
    await pollNow();
    return c.json({ ok: true });
  });

  api.all("*", (c) => c.json({ error: "Not found" }, 404));
  app.route("/api", api);

  // The built PWA, with SPA fallback for client routes.
  app.use("*", serveStatic({ root: config.webDist }));
  app.get("*", async (c) => {
    try {
      return c.html(await readFile(join(config.webDist, "index.html"), "utf8"));
    } catch {
      return c.text("The web UI is not built yet. Run `pnpm build` (or use the Vite dev server).", 503);
    }
  });

  return app;
}
