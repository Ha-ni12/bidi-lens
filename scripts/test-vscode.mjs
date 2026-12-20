/* Bidi Lens ? VS Code integration test runner.
 *
 * Stages the extension, creates a throwaway workspace and launches the
 * installed VS Code with temporary --user-data-dir and --extensions-dir so
 * the user's editor profile is never touched. vscode/test/runTests.cjs runs
 * inside the real extension host and asserts on diagnostics, quick fixes,
 * settings, localization, config files, and CSS.
 *
 * The test host writes a JSONL report to BIDI_LENS_TEST_REPORT; the runner
 * requires a "done" marker so a CLI that returns before the tests finish can
 * never be mistaken for a pass.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { stageVscode } from "./pack-vscode.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vscodeDir = path.join(root, "vscode");
const fixtures = path.join(root, "tests", "fixtures");

function quoteWin(arg) {
  return /[\s"]/.test(arg) ? '"' + arg.replace(/"/g, '\\"') + '"' : arg;
}

function spawnCommand(cmd, args, options) {
  if (process.platform === "win32") {
    const line = [cmd, ...args].map(quoteWin).join(" ");
    return spawn(
      process.env.ComSpec || "cmd.exe",
      ["/d", "/s", "/c", '"' + line + '"'],
      { ...options, windowsVerbatimArguments: true }
    );
  }
  return spawn(cmd, args, options);
}

function findCode() {
  if (process.env.VSCODE_BIN) return process.env.VSCODE_BIN;
  return process.platform === "win32" ? "code.cmd" : "code";
}

function readReport(reportPath) {
  let text = "";
  try {
    text = fs.readFileSync(reportPath, "utf8");
  } catch {
    return [];
  }
  const events = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // Ignore a partially written last line.
    }
  }
  return events;
}

async function main() {
  stageVscode();

  const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), "bidi-lens-vscode-ws-"));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bidi-lens-vscode-user-"));
  const extensionsDir = fs.mkdtempSync(path.join(os.tmpdir(), "bidi-lens-vscode-ext-"));
  const reportPath = path.join(os.tmpdir(), `bidi-lens-vscode-report-${process.pid}.jsonl`);
  try {
    fs.rmSync(reportPath, { force: true });
  } catch {
    // Fresh path per process; ignore.
  }

  const copy = (from, to) => fs.copyFileSync(path.join(fixtures, from), path.join(workspaceDir, to));
  copy("rtl-tokens.html", "page.html");
  copy("rtl-tokens.html", "page2.html");
  copy("rtl-tokens.html", "settings.html");
  copy("rtl-tokens.html", "config.html");
  copy("physical.css", "styles.css");
  fs.writeFileSync(path.join(workspaceDir, "notes.txt"), "# Not scanned\n\nالمدة 1–9 دقائق.\n");

  const testsPath = path.join(vscodeDir, "test", "runTests.cjs");
  const args = [
    `--extensionDevelopmentPath=${vscodeDir}`,
    `--extensionTestsPath=${testsPath}`,
    `--user-data-dir=${userDataDir}`,
    `--extensions-dir=${extensionsDir}`,
    "--disable-gpu",
    // GitHub's Ubuntu runners restrict unprivileged user namespaces (AppArmor),
    // so the Electron sandbox cannot start; /dev/shm is also small in containers.
    ...(process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage", "--password-store=basic"] : []),
    "--skip-welcome",
    "--skip-release-notes",
    "--disable-workspace-trust",
    "--disable-updates",
    "--wait",
    workspaceDir
  ];

  const code = findCode();
  console.log(`VS Code: ${code}`);
  console.log(`Workspace: ${workspaceDir}`);

  const child = spawnCommand(code, args, {
    stdio: "inherit",
    env: {
      ...process.env,
      BIDI_LENS_TEST_WORKSPACE: workspaceDir,
      BIDI_LENS_TEST_EXT_ID: "ha-ni12.bidi-lens",
      BIDI_LENS_TEST_REPORT: reportPath
    }
  });

  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    console.error("VS Code integration tests timed out after 180s");
    if (process.platform === "win32" && child.pid) {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      child.kill("SIGKILL");
    }
  }, 180000);

  const exitCode = await new Promise((resolve) => {
    child.on("error", (err) => {
      console.error("Failed to launch VS Code:", err.message);
      resolve(1);
    });
    child.on("exit", (codeValue, signal) => {
      resolve(codeValue == null ? (signal ? 1 : 0) : codeValue);
    });
  });
  clearTimeout(timeout);

  const events = readReport(reportPath);
  const done = events.some((event) => event.event === "done" && event.ok === true);
  const errors = events.filter((event) => event.event === "error");
  const steps = events.filter((event) => event.event === "step").length;
  for (const event of events) {
    if (event.event === "step") console.log("  ok  " + event.name);
  }

  if (exitCode !== 0 || timedOut || errors.length || !done) {
    console.error(`VS Code integration failed (exit ${exitCode}, done marker: ${done}).`);
    if (errors.length) {
      for (const event of errors) console.error(event.message);
    } else if (!done) {
      console.error("VS Code did not run the extension tests to completion (no done marker in the report).");
    }
    console.error("Temp files kept for inspection:");
    console.error(`  workspace:  ${workspaceDir}`);
    console.error(`  user-data:  ${userDataDir}`);
    console.error(`  extensions: ${extensionsDir}`);
    console.error(`  report:     ${reportPath}`);
    process.exitCode = 1;
    return;
  }

  for (const dir of [workspaceDir, userDataDir, extensionsDir]) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows can keep a lock briefly; leaving a temp dir is harmless.
    }
  }
  try {
    fs.rmSync(reportPath, { force: true });
  } catch {
    // Ignore.
  }
  console.log(`VS Code integration: ${steps} checks passed`);
  process.exitCode = 0;
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
