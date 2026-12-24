import { type ChatEvent, findingsHeading } from "@sf/shared";
import { describe, expect, it } from "vitest";
import { findingsPlaces, inCheckout } from "../src/components/chat/timeline";

let seq = 0;
const event = (kind: ChatEvent["kind"], payload: object) =>
  ({ seq: ++seq, thread: "review:1", sessionId: "s", createdAt: "", kind, payload }) as unknown as ChatEvent;
const call = (toolUseId: string, name: string) =>
  event("tool_call", { toolUseId, name, input: {}, parent: null });
const result = (toolUseId: string, content: string, isError = false) =>
  event("tool_result", { toolUseId, content, isError, parent: null });

const REPORT = "mcp__factory__report_findings";
const report = (roundId: string) => `${findingsHeading(roundId)}\n#1 A finding`;

describe("where a round's findings go", () => {
  it("is the call that reported them last", () => {
    const events = [
      call("a", REPORT),
      result("a", report("r1")),
      call("b", REPORT),
      result("b", report("r1")),
      call("c", REPORT),
      result("c", report("r2")),
    ];
    expect([...findingsPlaces(events)]).toEqual([
      ["r1", "b"],
      ["r2", "c"],
    ]);
  });

  it("is never another tool whose output starts the same way", () => {
    const events = [call("a", "Bash"), result("a", report("r1"))];
    expect(findingsPlaces(events).size).toBe(0);
  });

  it("is not a call that failed", () => {
    const events = [call("a", REPORT), result("a", report("r1"), true)];
    expect(findingsPlaces(events).size).toBe(0);
  });
});

describe("paths in the checkout", () => {
  it.each([
    ["/a/app/src/x.ts", "src/x.ts"],
    ["cat '/a/app/src/x.ts' > /a/app/out", "cat 'src/x.ts' > out"],
    ["cd /a/app && ls", "cd . && ls"],
    ["cd /a/app/ && ls", "cd ./ && ls"],
    ["--dir=/a/app/src", "--dir=src"],
    ["/a/app/.env", ".env"],
    ["/a/app", "."],
  ])("are shortened: %s", (text, short) => {
    expect(inCheckout(text, "/a/app")).toBe(short);
  });

  it.each(["/a/app-web/x.ts", "/a/app.bak/x.ts", "/private/a/app/x.ts", "/a/application"])(
    "are left alone when they only look alike: %s",
    (text) => {
      expect(inCheckout(text, "/a/app")).toBe(text);
    },
  );

  it("are left alone without a checkout", () => {
    expect(inCheckout("/a/app/x.ts", null)).toBe("/a/app/x.ts");
  });

  it("can have characters a pattern would read differently", () => {
    expect(inCheckout("/a/app (1)+/x.ts", "/a/app (1)+")).toBe("x.ts");
  });
});
