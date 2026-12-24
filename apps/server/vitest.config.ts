import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The server opens its database on import: never let a test reach the real one.
    env: { SF_HOME: mkdtempSync(join(tmpdir(), "sf-test-")) },
  },
});
