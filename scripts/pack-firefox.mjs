/* Bidi Lens — Firefox package.
 *
 * Copies extension/ to release/firefox-unpacked, adjusts the manifest for
 * Firefox MV3 (Gecko id, minimum version, no Chrome-only fields) and writes
 * release/bidi-lens-firefox-<version>.zip. compat.js maps the promise-based
 * browser namespace onto chrome for the popup and content scripts.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createZip } from "./lib/zip.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionDir = path.join(root, "extension");
const releaseDir = path.join(root, "release");
const stageDir = path.join(releaseDir, "firefox-unpacked");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });
fs.cpSync(extensionDir, stageDir, { recursive: true });

const manifestPath = path.join(stageDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
delete manifest.minimum_chrome_version;
manifest.browser_specific_settings = {
  gecko: {
    id: "bidi-lens@ha-ni12.github.io",
    strict_min_version: "142.0",
    data_collection_permissions: { required: ["none"] }
  }
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile()) {
      out.push({
        name: path.relative(base, full).split(path.sep).join("/"),
        data: fs.readFileSync(full),
        mtime: fs.statSync(full).mtime
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const entries = walk(stageDir);
const zip = createZip(entries);
fs.mkdirSync(releaseDir, { recursive: true });
const outFile = path.join(releaseDir, `bidi-lens-firefox-${pkg.version}.zip`);
fs.writeFileSync(outFile, zip);
console.log(`Firefox extension ${manifest.name} ${manifest.version} -> ${path.relative(root, outFile)}`);
console.log(`${entries.length} files, ${zip.length} bytes`);
