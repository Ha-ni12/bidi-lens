/* Bidi Lens ? VS Code extension packaging.
 *
 * Stages the shared core into vscode/vendor/ (with its own package.json so
 * the files stay ESM inside the CommonJS extension folder) and runs
 * `vsce package` to produce release/bidi-lens-<version>.vsix.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vscodeDir = path.join(root, "vscode");
const vendorDir = path.join(vscodeDir, "vendor");
const releaseDir = path.join(root, "release");
// Pinned so packaging stays reproducible and works on the Node 20 floor.
const VSCE_SPEC = "@vscode/vsce@3.9.2";

const VENDOR_FILES = [
  "src/core/browser.js",
  "src/core/html.js",
  "src/core/css.js",
  "src/core/fix.js",
  "src/core/config.js",
  "src/core/suppressions.js",
  "src/core/markdown.js",
  "src/core/jsx.js",
  "extension/core/chars.js",
  "extension/core/i18n.js",
  "extension/core/tokens.js",
  "extension/core/controls.js",
  "extension/core/rules.js"
];

export function stageVscode() {
  fs.rmSync(vendorDir, { recursive: true, force: true });
  for (const rel of VENDOR_FILES) {
    const dest = path.join(vendorDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, rel), dest);
  }
  fs.writeFileSync(
    path.join(vendorDir, "package.json"),
    JSON.stringify({ type: "module" }, null, 2) + "\n"
  );
  fs.copyFileSync(
    path.join(root, "extension", "icons", "icon128.png"),
    path.join(vscodeDir, "icon.png")
  );
  fs.copyFileSync(path.join(root, "LICENSE"), path.join(vscodeDir, "LICENSE"));
}

function syncVersion() {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const manifestPath = path.join(vscodeDir, "package.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.version !== rootPkg.version) {
    manifest.version = rootPkg.version;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  }
  return rootPkg.version;
}

function quoteWin(arg) {
  return /[\s"]/.test(arg) ? '"' + arg.replace(/"/g, '\\"') + '"' : arg;
}

export function packVscode() {
  stageVscode();
  const version = syncVersion();
  fs.mkdirSync(releaseDir, { recursive: true });
  const out = path.join(releaseDir, `bidi-lens-${version}.vsix`);
  const args = ["--yes", VSCE_SPEC, "package", "--no-dependencies", "--out", out];
  const result = process.platform === "win32"
    ? spawnSync(
      process.env.ComSpec || "cmd.exe",
      ["/d", "/s", "/c", '"' + ["npx.cmd", ...args].map(quoteWin).join(" ") + '"'],
      { cwd: vscodeDir, stdio: "inherit", windowsVerbatimArguments: true }
    )
    : spawnSync("npx", args, { cwd: vscodeDir, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`vsce package failed with exit code ${result.status}`);
  }
  console.log(
    `VS Code extension: ${path.relative(root, out)} (${fs.statSync(out).size} bytes)`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  packVscode();
}
