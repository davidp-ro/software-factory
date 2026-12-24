import { homedir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { config } from "../src/config";

it("never points tests at the real data directory", () => {
  expect(config.home.startsWith(join(homedir(), ".software-factory"))).toBe(false);
  expect(config.dbPath.startsWith(config.home)).toBe(true);
});
