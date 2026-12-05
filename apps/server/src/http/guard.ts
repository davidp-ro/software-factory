import { CSRF_HEADER } from "@sf/shared";
import type { MiddlewareHandler } from "hono";
import { config } from "../config";
import { getSettings } from "../store";

function allowedHosts(): Set<string> {
  const hosts = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
  for (const o of allowedOrigins()) hosts.add(new URL(o).host);
  return hosts;
}

function allowedOrigins(): Set<string> {
  const origins = new Set([
    `http://127.0.0.1:${config.port}`,
    `http://localhost:${config.port}`,
    ...config.extraOrigins,
  ]);
  const pub = getSettings().publicUrl;
  if (pub) {
    try {
      origins.add(new URL(pub).origin);
    } catch {}
  }
  return origins;
}

/**
 * The daemon runs agents in auto mode, so no web page may drive it. Host checks stop DNS rebinding,
 * Origin checks stop cross-site requests, and the custom header forces a preflight we never approve.
 */
export const guard: MiddlewareHandler = async (c, next) => {
  const host = c.req.header("host") ?? "";
  if (!allowedHosts().has(host)) return c.json({ error: "Forbidden host" }, 403);
  const origin = c.req.header("origin");
  if (origin && !allowedOrigins().has(origin)) return c.json({ error: "Forbidden origin" }, 403);
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (mutating && c.req.path.startsWith("/api/") && !c.req.header(CSRF_HEADER)) {
    return c.json({ error: `Missing ${CSRF_HEADER} header` }, 403);
  }
  if (c.req.method === "OPTIONS") return c.body(null, 403);
  await next();
};
