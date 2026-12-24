import { expect, it } from "vitest";
import { draftRequest } from "../src/lib/findings";

it("asks for the picked findings and names the ones to leave out", () => {
  expect(draftRequest([1, 2, 4], [3, 5])).toBe(
    "Draft the review with findings 1, 2 and 4. Leave out 3 and 5.",
  );
  expect(draftRequest([2], [1])).toBe("Draft the review with finding 2. Leave out 1.");
});

it("does not list them when nothing is left out", () => {
  expect(draftRequest([1, 2], [])).toBe("Draft the review with all findings.");
});
