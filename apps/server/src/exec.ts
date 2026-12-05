import { execFile, execFileSync, spawn } from "node:child_process";
import { log } from "./util";

function captureLoginEnv(): Record<string, string> {
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) base[k] = v;
  try {
    const shell = process.env.SHELL || "/bin/zsh";
    const out = execFileSync(shell, ["-ilc", "env -0"], {
      timeout: 15000,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const entry of out.split("\0")) {
      const i = entry.indexOf("=");
      if (i > 0) base[entry.slice(0, i)] = entry.slice(i + 1);
    }
  } catch (err) {
    log.warn("Could not capture login shell environment", err);
  }
  for (const k of ["SF_HOME", "SF_PORT", "SF_DEV_ORIGINS"]) delete base[k];
  return {
    ...base,
    GIT_TERMINAL_PROMPT: "0",
    GH_PROMPT_DISABLED: "1",
    GIT_EDITOR: "true",
    GH_PAGER: "",
    PAGER: "cat",
  };
}

/** Environment for every child process: the user's login shell env, so launchd sees the same PATH. */
export const childEnv = captureLoginEnv();

export class ExecError extends Error {
  constructor(
    message: string,
    readonly stdout: string,
    readonly stderr: string,
    readonly code: number | null,
  ) {
    super(message);
  }
}

export function run(
  cmd: string,
  args: string[],
  opts: { cwd?: string; input?: string; timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      cmd,
      args,
      {
        cwd: opts.cwd,
        env: { ...childEnv, ...opts.env },
        maxBuffer: 64 * 1024 * 1024,
        timeout: opts.timeoutMs ?? 120_000,
      },
      (err, stdout, stderr) => {
        if (err) {
          const code =
            typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : null;
          const detail = stderr.trim() || stdout.trim() || err.message;
          reject(
            new ExecError(`${cmd} ${args.slice(0, 3).join(" ")} failed: ${detail}`, stdout, stderr, code),
          );
        } else resolve(stdout);
      },
    );
    if (opts.input !== undefined) child.stdin?.end(opts.input);
  });
}

export const git = (cwd: string, args: string[], opts: { timeoutMs?: number } = {}) =>
  run("git", args, { cwd, timeoutMs: opts.timeoutMs }).then((s) => s.trimEnd());

export const gh = (args: string[], opts: { cwd?: string; input?: string; timeoutMs?: number } = {}) =>
  run("gh", args, opts);

export async function ghJson<T>(args: string[], opts: { cwd?: string; input?: string } = {}): Promise<T> {
  return JSON.parse(await gh(args, opts)) as T;
}

export async function ghGraphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const out = await gh(["api", "graphql", "--input", "-"], { input: JSON.stringify({ query, variables }) });
  const parsed = JSON.parse(out) as { data?: T; errors?: { message: string }[] };
  if (parsed.errors?.length) throw new Error(`GraphQL: ${parsed.errors.map((e) => e.message).join("; ")}`);
  return parsed.data as T;
}

/** Runs a shell script in the user's login shell and returns combined output. */
export function runScript(
  script: string,
  cwd: string,
  timeoutMs = 20 * 60_000,
): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const shell = childEnv.SHELL || "/bin/zsh";
    const child = spawn(shell, ["-lc", script], { cwd, env: childEnv });
    let output = "";
    const onData = (d: Buffer) => {
      output += d.toString();
      if (output.length > 200_000) output = output.slice(-100_000);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, output });
    });
  });
}
