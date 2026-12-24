import { describe, expect, it } from "vitest";
import { afterImplementTurn, modeAfterPrOpened, opensPr, prNeedsApproval } from "../src/items/advance";

const on = { mode: "implement", auto_advance: 1 } as const;
const off = { mode: "implement", auto_advance: 0 } as const;

describe("when an Implement turn ends without a PR", () => {
  it("nudges once, then asks the user, with auto-advance on", () => {
    expect(afterImplementTurn({ ...on, nudged: 0 })).toBe("nudge");
    expect(afterImplementTurn({ ...on, nudged: 1 })).toBe("ask_user");
  });

  it("just stops with auto-advance off", () => {
    expect(afterImplementTurn({ ...off, nudged: 0 })).toBe("stop");
    expect(afterImplementTurn({ ...off, nudged: 1 })).toBe("stop");
  });
});

describe("when a PR opens", () => {
  it("moves on to Refinement only with auto-advance on", () => {
    expect(modeAfterPrOpened(on)).toBe("refinement");
    expect(modeAfterPrOpened(off)).toBe("implement");
  });

  it("never leaves Discuss on its own", () => {
    expect(modeAfterPrOpened({ mode: "discuss", auto_advance: 1 })).toBe("discuss");
  });

  it("stays in Refinement once there", () => {
    expect(modeAfterPrOpened({ mode: "refinement", auto_advance: 0 })).toBe("refinement");
  });
});

describe("before a PR opens", () => {
  it("asks the user with auto-advance off, and always in Discuss", () => {
    expect(prNeedsApproval(on)).toBe(false);
    expect(prNeedsApproval(off)).toBe(true);
    expect(prNeedsApproval({ mode: "discuss", auto_advance: 1 })).toBe(true);
  });

  it("recognizes the ways an agent opens one", () => {
    expect(opensPr("mcp__factory__open_pr", { title: "x" })).toBe(true);
    for (const command of [
      "gh pr create --fill",
      "git push && gh pr create",
      "gh -R o/r pr create",
      "gh pr new",
    ])
      expect(opensPr("Bash", { command })).toBe(true);
  });

  it("lets everything else through", () => {
    for (const command of ["gh pr view 12", "git push", "echo create", "gh pr list && echo create"])
      expect(opensPr("Bash", { command })).toBe(false);
    expect(opensPr("mcp__factory__update_pr_description", {})).toBe(false);
    expect(opensPr("Bash", {})).toBe(false);
  });
});
