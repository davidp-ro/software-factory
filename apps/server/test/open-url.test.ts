import { CSRF_HEADER } from "@sf/shared";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ run: vi.fn(async () => "") }));
vi.mock("../src/exec", async (original) => ({ ...(await original<object>()), run: h.run }));

const { config } = await import("../src/config");
const { createApp } = await import("../src/http/app");

const app = createApp();
const post = (body: unknown, headers: Record<string, string> = { [CSRF_HEADER]: "1" }) =>
  app.request("/api/open-url", {
    method: "POST",
    headers: { host: `127.0.0.1:${config.port}`, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => h.run.mockClear());

it.each(["https://github.com/acme/app/pull/12#discussion_r1", "http://localhost:3000/preview?a=1&b=2"])(
  "opens %s in the default browser",
  async (url) => {
    const res = await post({ url });
    expect(res.status).toBe(200);
    expect(h.run.mock.calls).toEqual([["open", [url]]]);
  },
);

it.each([
  "file:///Applications/Calculator.app",
  "/Applications/Calculator.app",
  "vscode://file/etc/hosts",
  "javascript:alert(1)",
  "-a Calculator",
  "",
])("refuses to open %j", async (url) => {
  const res = await post({ url });
  expect(res.status).toBe(400);
  expect(h.run).not.toHaveBeenCalled();
});

it("refuses requests without the CSRF header", async () => {
  const res = await post({ url: "https://github.com" }, {});
  expect(res.status).toBe(403);
  expect(h.run).not.toHaveBeenCalled();
});
