import { describe, expect, it } from "vitest";
import { firstPerson, voiceError } from "../src/agents/voice";

describe("posting voice", () => {
  it("flags text that reads as the user speaking", () => {
    expect(firstPerson("I'm approving this PR.")).toEqual(["I'm"]);
    expect(firstPerson("I think this is fine")).toEqual(["I"]);
    expect(firstPerson("Thanks! We should merge this after my fix.")).toEqual(["We", "my"]);
    expect(firstPerson("Let me know, or ping us.")).toEqual(["me", "us"]);
    expect(firstPerson("Fixed in our latest commit.")).toEqual(["our"]);
    expect(voiceError("Fixed.", "I've updated the title")).toContain('"I\'ve"');
  });

  it("allows neutral text, code and quotes", () => {
    for (const ok of [
      "Approved.",
      "Fixed in abc1234: the null check now runs before the write.",
      "Not changed: the caller already validates this. Is the retry meant to run on 4xx too?",
      "Blocking I/O in the handler; the US region is unaffected.",
      "> I think this needs a test\n\nAdded `test/my.test.ts`.",
      "```ts\nconst I = 1; // my value\n```\nMoved the constant.",
      "See https://example.com/we/our/me for the spec.",
      "Owners, hours, awesome users and wee changes are unaffected.",
      "<!-- software-factory:item=x -->",
    ])
      expect(firstPerson(ok)).toEqual([]);
    expect(voiceError("Approved.")).toBeNull();
  });
});
