#!/usr/bin/env node
/* Bidi Lens — build the distributable extension zip (Chrome Web Store / share).
 *
 * Zero dependencies: walks extension/, validates that the manifest and the
 * popup reference real files, then writes a standard ZIP (deflate) to
 * release/bidi-lens-extension-<version>.zip with a SHA-256 checksum.
 *
 * The icon SVG sources in extension/icons/*.svg are development sources and
 * are left out of the zip; the PNG exports are included.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionDir = path.join(root, "extension");
const releaseDir = path.join(root, "release");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

function fail(message) {
  console.error(`pack-extension: ${message}`);
  process.exit(1);
}

function walk(dir, base, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).split(path.sep).join("/");
    if (entry.isDirectory()) {
      walk(full, base, out);
    } else if (entry.isFile()) {
      // SVG files under icons/ are sources for the PNG exports.
      if (rel.startsWith("icons/") && rel.endsWith(".svg")) continue;
      out.push(rel);
    }
  }
  return out;
}

const manifestPath = path.join(extensionDir, "manifest.json");
if (!fs.existsSync(manifestPath)) fail("extension/manifest.json is missing");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

if (manifest.manifest_version !== 3) fail("manifest_version must be 3");
if (manifest.version !== pkg.version) {
  fail(`version mismatch: package.json ${pkg.version} vs manifest.json ${manifest.version}`);
}
if (typeof manifest.description !== "string" || manifest.description.length > 132) {
  fail(`manifest description must be at most 132 characters (got ${manifest.description?.length})`);
}

const files = walk(extensionDir, extensionDir, []).sort();
const fileSet = new Set(files);

function requireFile(rel, why) {
  if (!fileSet.has(rel)) fail(`missing file "${rel}" (${why})`);
}

// Manifest references.
requireFile(manifest.action?.default_popup || "popup.html", "action.default_popup");
for (const [size, rel] of Object.entries(manifest.icons || {})) {
  requireFile(rel, `icons.${size}`);
}
for (const [size, rel] of Object.entries(manifest.action?.default_icon || {})) {
  requireFile(rel, `action.default_icon.${size}`);
}

// popup.html references (stylesheets, scripts, images).
const popupHtml = fs.readFileSync(path.join(extensionDir, "popup.html"), "utf8");
for (const match of popupHtml.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const ref = match[1];
  if (/^(https?:|data:|#)/.test(ref)) continue;
  requireFile(ref.replace(/^\.\//, ""), "popup.html reference");
}

// Core / auto-fix scripts referenced by popup.js.
const popupJs = fs.readFileSync(path.join(extensionDir, "popup.js"), "utf8");
for (const match of popupJs.matchAll(/"(core\/[a-z]+\.js|autofix\.js)"/g)) {
  requireFile(match[1], "popup.js reference");
}
for (const required of [
  "manifest.json", "popup.html", "popup.css", "popup.js", "autofix.js", "compat.js",
  "core/chars.js", "core/i18n.js", "core/tokens.js", "core/controls.js",
  "core/rules.js", "core/dom.js", "icons/icon16.png", "icons/icon32.png",
  "icons/icon48.png", "icons/icon64.png", "icons/icon128.png"
]) {
  requireFile(required, "expected extension file");
}

/* ------------------------------------------------------------------ ZIP */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const time = ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    (Math.floor(date.getSeconds() / 2) & 0x1f);
  const day = (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { time, day };
}

const localParts = [];
const centralParts = [];
let offset = 0;
const rows = [];

for (const rel of files) {
  const full = path.join(extensionDir, rel);
  const data = fs.readFileSync(full);
  const stat = fs.statSync(full);
  const name = Buffer.from(rel, "utf8");
  const crc = crc32(data);

  const deflated = zlib.deflateRawSync(data, { level: 9 });
  const useDeflate = deflated.length < data.length;
  const body = useDeflate ? deflated : data;
  const method = useDeflate ? 8 : 0;
  const { time, day } = dosDateTime(stat.mtime);

  // Local file header.
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);          // version needed
  local.writeUInt16LE(0x0800, 6);      // UTF-8 names
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(day, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  localParts.push(local, name, body);

  // Central directory record.
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(0x031e, 4);    // made by: Unix, 3.0
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(method, 10);
  central.writeUInt16LE(time, 12);
  central.writeUInt16LE(day, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30);        // extra
  central.writeUInt16LE(0, 32);        // comment
  central.writeUInt16LE(0, 34);        // disk
  central.writeUInt16LE(0, 36);        // internal attrs
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  central.writeUInt32LE(offset, 42);
  centralParts.push(central, name);

  rows.push({ rel, size: data.length, packed: body.length, method });
  offset += local.length + name.length + body.length;
}

const centralSize = centralParts.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(0, 4);
end.writeUInt16LE(0, 6);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);
end.writeUInt16LE(0, 20);

const zip = Buffer.concat([...localParts, ...centralParts, end]);

fs.mkdirSync(releaseDir, { recursive: true });
const outFile = path.join(releaseDir, `bidi-lens-extension-${pkg.version}.zip`);
fs.writeFileSync(outFile, zip);
const sha256 = crypto.createHash("sha256").update(zip).digest("hex");

console.log(`Extension ${manifest.name} ${manifest.version} -> ${path.relative(root, outFile)}`);
console.log(`${files.length} files, ${zip.length} bytes (${(zip.length / 1024).toFixed(1)} KB)`);
for (const row of rows) {
  const mode = row.method === 8 ? "deflate" : "store  ";
  console.log(`  ${mode}  ${String(row.size).padStart(6)}  ${row.rel}`);
}
console.log(`sha256  ${sha256}`);
