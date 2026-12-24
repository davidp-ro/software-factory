import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The server opens its database on import: each test file gets its own, and none can reach the real one.
process.env.SF_HOME = mkdtempSync(join(tmpdir(), "sf-test-"));
