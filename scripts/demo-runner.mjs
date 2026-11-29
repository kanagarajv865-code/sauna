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

function buildShellArgs(args) {
  return isWindows
    ? ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptFile, ...mapWindowsArgs(args)]
    : [scriptFile, ...args];
}

process.on("SIGINT", () => {
  // Let the child launcher handle Ctrl+C and determine the final exit code.
});

function launch(command, fallbackCommand) {
  const child = spawn(command, buildShellArgs(rawArgs), {
    stdio: "inherit",
    env: process.env,
  });

  child.on("error", (error) => {
    if (error && error.code === "ENOENT" && fallbackCommand) {
      launch(fallbackCommand, null);
      return;
    }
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
}

launch(isWindows ? "powershell.exe" : "bash", isWindows ? "pwsh.exe" : null);
