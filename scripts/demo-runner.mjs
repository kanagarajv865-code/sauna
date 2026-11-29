import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const [action, ...allArgs] = process.argv.slice(2);
const rawArgs = allArgs.filter((arg) => arg !== "--");

if (action !== "up" && action !== "down") {
  console.error("Usage: node scripts/demo-runner.mjs <up|down> [options]");
  process.exit(1);
}

const isWindows = process.platform === "win32";

function mapWindowsArgs(args) {
  return args.map((arg) => {
    if (arg === "--check") return "-CheckOnly";
    if (arg === "--skip-install") return "-SkipInstall";
    if (arg === "--no-docker") return "-NoDocker";
    if (arg === "--volumes" || arg === "-v") return "-Volumes";
    return arg;
  });
}

const scriptFile = path.join(
  scriptDir,
  action === "up"
    ? isWindows
      ? "demo-up.ps1"
      : "demo-up.sh"
    : isWindows
      ? "demo-down.ps1"
      : "demo-down.sh",
);

const command = isWindows ? "powershell.exe" : "bash";
const commandArgs = isWindows
  ? ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptFile, ...mapWindowsArgs(rawArgs)]
  : [scriptFile, ...rawArgs];

const child = spawn(command, commandArgs, {
  stdio: "inherit",
  env: process.env,
});

child.on("error", (error) => {
  console.error(`Failed to launch ${command}:`, error.message);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
