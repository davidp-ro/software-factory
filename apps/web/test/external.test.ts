import { beforeEach, expect, it, vi } from "vitest";
import { handleExternalLinks, openExternal } from "../src/lib/external";
import { ApiError, setTransport } from "../src/lib/transport";

const PR = "https://github.com/acme/app/pull/12";

const request = vi.fn();
const windowOpen = vi.fn();
let displayMode: string;
let page: EventTarget;

beforeEach(() => {
  request.mockReset().mockResolvedValue({ ok: true });
  windowOpen.mockReset();
  setTransport({ request, openStream: () => () => {} });

  displayMode = "standalone";
  page = new EventTarget();
  const stored = new Map<string, string>();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === `(display-mode: ${displayMode})` }));
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  vi.stubGlobal("window", { open: windowOpen });
  vi.stubGlobal("document", page);
  visit("http://127.0.0.1:4317/overview");
});

function visit(url: string) {
  vi.stubGlobal("location", new URL(url));
}

/** Clicks something inside a link, or outside any link when `href` is null. */
function click(href: string | null, { type = "click", button = 0 } = {}) {
  const event = new Event(type, { cancelable: true });
  const link = href === null ? null : new URL(href, location.href);
  Object.defineProperties(event, { target: { value: { closest: () => link } }, button: { value: button } });
  page.dispatchEvent(event);
  return event;
}

const sentToDaemon = () => request.mock.calls.map(([method, path, body]) => [method, path, body.url]);

it("sends links to the daemon from the installed app", () => {
  openExternal(PR);
  expect(sentToDaemon()).toEqual([["POST", "/api/open-url", PR]]);
  expect(windowOpen).not.toHaveBeenCalled();
});

it("opens links itself in a browser tab", () => {
  displayMode = "browser";
  openExternal(PR);
  expect(request).not.toHaveBeenCalled();
  expect(windowOpen).toHaveBeenCalledWith(PR, "_blank", "noopener,noreferrer");
});

it("opens links itself on another device", () => {
  visit("https://factory.example.com/overview");
  openExternal(PR);
  expect(request).not.toHaveBeenCalled();
  expect(windowOpen).toHaveBeenCalledOnce();
});

it("opens the link itself when the daemon can't", async () => {
  request.mockRejectedValue(new ApiError("Can't reach the factory daemon", 0));
  openExternal(PR);
  await vi.waitFor(() => expect(windowOpen).toHaveBeenCalledWith(PR, "_blank", "noopener,noreferrer"));
});

it("still knows it is the installed app in fullscreen", () => {
  handleExternalLinks();
  displayMode = "fullscreen";
  openExternal(PR);
  expect(sentToDaemon()).toHaveLength(1);
});

it("does not take a fullscreen browser tab for the installed app", () => {
  displayMode = "browser";
  handleExternalLinks();
  displayMode = "fullscreen";
  openExternal(PR);
  expect(request).not.toHaveBeenCalled();
});

it.each([
  ["a click", {}],
  ["a middle click", { type: "auxclick", button: 1 }],
])("takes over %s on an external link", (_name, how) => {
  handleExternalLinks();
  expect(click(PR, how).defaultPrevented).toBe(true);
  expect(sentToDaemon()).toEqual([["POST", "/api/open-url", PR]]);
});

it.each([
  ["a link within the app", "/reviews/1", {}],
  ["a mail link", "mailto:someone@example.com", {}],
  ["a right click", PR, { type: "auxclick", button: 2 }],
  ["a click outside any link", null, {}],
])("leaves %s alone", (_name, href, how) => {
  handleExternalLinks();
  expect(click(href, how).defaultPrevented).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

it("leaves external links alone in a browser tab", () => {
  displayMode = "browser";
  handleExternalLinks();
  expect(click(PR).defaultPrevented).toBe(false);
  expect(request).not.toHaveBeenCalled();
});
