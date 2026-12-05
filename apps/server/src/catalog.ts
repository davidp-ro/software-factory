import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { ModelOption } from "@sf/shared";
import { childEnv } from "./exec";
import { kvGet, kvSet } from "./store";
import { errorMessage, log } from "./util";

const FALLBACK_MODELS: ModelOption[] = [
  { value: "default", label: "Default", efforts: ["low", "medium", "high", "xhigh", "max"] },
  { value: "opus", label: "Opus", efforts: ["low", "medium", "high", "xhigh", "max"] },
  { value: "sonnet", label: "Sonnet", efforts: ["low", "medium", "high", "xhigh", "max"] },
  { value: "haiku", label: "Haiku", efforts: [] },
];

let models: ModelOption[] = kvGet("catalog:models", FALLBACK_MODELS);
let plugins: string[] = [];

async function* never(): AsyncGenerator<never> {
  await new Promise(() => {});
}

export async function refreshModels() {
  const q = query({ prompt: never(), options: { cwd: "/tmp", env: childEnv, settingSources: [] } });
  try {
    const list = await q.supportedModels();
    models = list.map((m) => ({
      value: m.value,
      label: m.displayName,
      efforts: m.supportedEffortLevels ?? [],
    }));
    kvSet("catalog:models", models);
  } catch (err) {
    log.warn("could not load the model list", errorMessage(err));
  } finally {
    q.close();
  }
}

export async function refreshPlugins() {
  const dir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  try {
    const data = JSON.parse(await readFile(join(dir, "plugins", "installed_plugins.json"), "utf8")) as {
      plugins?: Record<string, unknown>;
    };
    plugins = Object.keys(data.plugins ?? {}).sort();
  } catch (err) {
    log.warn("could not read installed plugins", errorMessage(err));
  }
}

export const getModels = () => models;
export const getInstalledPlugins = () => plugins;
