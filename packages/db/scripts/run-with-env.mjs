import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(scriptDir, "..");
const rootEnvPath = path.resolve(pkgDir, "../../.env");

function loadRootEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  process.loadEnvFile(envPath);
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("\uFEFF")) {
      const cleanKey = key.slice(1);
      if (cleanKey && process.env[cleanKey] === undefined) {
        process.env[cleanKey] = process.env[key];
      }
      delete process.env[key];
    }
  }
  if (process.env.DATABASE_URL && !process.env.DIRECT_URL) {
    process.env.DIRECT_URL = process.env.DATABASE_URL;
  }
}

function quoteWindowsArg(arg) {
  if (arg.length === 0) return '""';
  if (!/[\s"&|<>^()]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

loadRootEnv(rootEnvPath);

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts/run-with-env.mjs <command> [args...]");
  process.exit(1);
}

const isWindows = process.platform === "win32";
const child = isWindows
  ? spawn(
      process.env.ComSpec || "cmd.exe",
      ["/d", "/s", "/c", `"${[command, ...args].map(quoteWindowsArg).join(" ")}"`],
      {
        cwd: pkgDir,
        stdio: "inherit",
        env: process.env,
        windowsVerbatimArguments: true,
      },
    )
  : spawn(command, args, {
      cwd: pkgDir,
      stdio: "inherit",
      env: process.env,
    });

process.on("SIGINT", () => {
  // Let the child process handle Ctrl+C and determine the final exit code.
});

child.on("error", (error) => {
  console.error(`Failed to run ${command}:`, error.message);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
