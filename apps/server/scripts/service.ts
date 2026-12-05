import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { config } from "../src/config";

const LABEL = "dev.software-factory.daemon";
const plistPath = join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
const serverDir = resolve(import.meta.dirname, "..");
const domain = `gui/${userInfo().uid}`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function plist(): string {
  const args = [process.execPath, "--import", "tsx", "src/main.ts"];
  const env: Record<string, string> = {
    PATH: `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
    SF_HOME: config.home,
    SF_PORT: String(config.port),
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${esc(a)}</string>`).join("\n")}
  </array>
  <key>WorkingDirectory</key><string>${esc(serverDir)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(env)
  .map(([k, v]) => `    <key>${k}</key><string>${esc(v)}</string>`)
  .join("\n")}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${esc(join(config.logsDir, "daemon.log"))}</string>
  <key>StandardErrorPath</key><string>${esc(join(config.logsDir, "daemon.log"))}</string>
</dict>
</plist>
`;
}

function bootout() {
  try {
    execFileSync("launchctl", ["bootout", `${domain}/${LABEL}`], { stdio: "ignore" });
  } catch {}
}

const command = process.argv[2];
if (command === "install") {
  mkdirSync(dirname(plistPath), { recursive: true });
  bootout();
  writeFileSync(plistPath, plist());
  execFileSync("launchctl", ["bootstrap", domain, plistPath], { stdio: "inherit" });
  console.log(`Installed ${LABEL}: http://127.0.0.1:${config.port} (logs in ${config.logsDir}/daemon.log)`);
} else if (command === "uninstall") {
  bootout();
  if (existsSync(plistPath)) rmSync(plistPath);
  console.log(`Removed ${LABEL}`);
} else {
  console.error("usage: service.ts install|uninstall");
  process.exit(1);
}
