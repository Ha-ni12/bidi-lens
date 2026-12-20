import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { lintHtml } from "../src/core/html.js";
import { lintCss } from "../src/core/css.js";
import { lintMarkdown } from "../src/core/markdown.js";
import { lintJsx } from "../src/core/jsx.js";
import { lintTrojan } from "../src/core/trojan.js";
import { fixSource } from "../src/core/fix.js";
import { parseConfigText } from "../src/core/config.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = path.join(root, "bin", "bidi-lens.js");
const fixturePath = (name) => path.join(root, "tests", "fixtures", name);
const fixture = (name) => fs.readFileSync(fixturePath(name), "utf8");

function run(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    cwd: options.cwd || root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" }
  });
}

function tempDir(prefix = "bidi-lens-feat-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function git(cwd, args) {
  return spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

/* ------------------------------------------------------------ suppressions */

test("HTML suppression directives filter by line, block and rule", () => {
  const source = `<html lang="ar" dir="rtl"><body>
<!-- bidi-lens-disable-next-line unisolated-token -->
<p>راسلنا على hidden@example.com</p>
<p>راسلنا على visible@example.com</p>
<!-- bidi-lens-disable flipped-range -->
<p>المدة 1–9 دقائق. راسلنا على second@example.com</p>
<!-- bidi-lens-enable -->
<p>راسلنا على third@example.com</p> <!-- bidi-lens-disable-line unisolated-token -->
<p>راسلنا على fourth@example.com</p>
</body></html>`;
  const tokens = lintHtml(source).map((f) => f.token);
  assert.deepEqual(tokens, ["visible@example.com", "second@example.com", "fourth@example.com"]);

  // Suppressed findings are not fixed either.
  const fixed = fixSource(source, ".html");
  assert.equal(fixed.source.includes("hidden@example.com</bdi>"), false);
  assert.equal(fixed.source.includes("visible@example.com</bdi>"), true);
  assert.equal(fixed.source.includes("1–9</bdi>"), false);
  assert.equal(fixed.source.includes("second@example.com</bdi>"), true);
});

test("CSS suppression directives work in block and next-line forms", () => {
  const source = `/* bidi-lens-disable-next-line physical-css */
[dir="rtl"] .a { margin-left: 1px; }
[dir="rtl"] .b { margin-left: 2px; }
/* bidi-lens-disable */
[dir="rtl"] .c { margin-left: 3px; }
/* bidi-lens-enable */
[dir="rtl"] .d { margin-left: 4px; }
`;
  const findings = lintCss(source);
  assert.deepEqual(findings.map((f) => f.cssProp), ["margin-left", "margin-left"]);
  assert.deepEqual(findings.map((f) => f.line), [3, 7]);
});

test("Markdown and JSX suppression directives work", () => {
  const md = [
    "<!-- bidi-lens-disable-next-line -->",
    "راسلنا على hidden@example.com",
    "راسلنا على visible@example.com"
  ].join("\n");
  assert.deepEqual(lintMarkdown(md).map((f) => f.token), ["visible@example.com"]);

  const jsx = [
    "export const A = () => (",
    "  <p>",
    "    {/* bidi-lens-disable-next-line unisolated-token */}",
    "    راسلنا على hidden@example.com",
    "    راسلنا على visible@example.com",
    "  </p>",
    ");"
  ].join("\n");
  assert.deepEqual(lintJsx(jsx).map((f) => f.token), ["visible@example.com"]);
});

/* --------------------------------------------------------- inline styles */

test("inline <style> blocks and style attributes are scanned and fixed", () => {
  const source = `<html lang="ar" dir="rtl"><head><style>
[dir="rtl"] .card { margin-left: 12px; }
</style></head><body>
<div style="padding-right: 4px; text-align: left">نص عربي</div>
<div dir="ltr" style="margin-left: 4px">English</div>
</body></html>`;
  const findings = lintHtml(source);
  assert.deepEqual(findings.map((f) => [f.rule, f.cssProp, f.cssValue]), [
    ["physical-css", "margin-left", null],
    ["physical-css", "padding-right", null],
    ["physical-css", "text-align", "left"]
  ]);

  const fixed = fixSource(source, ".html");
  assert.deepEqual(fixed.remaining, []);
  assert.match(fixed.source, /\[dir="rtl"\] \.card \{ margin-inline-end: 12px; \}/);
  assert.match(fixed.source, /style="padding-inline-start: 4px; text-align: end"/);
  // An LTR element's inline style is not in an RTL scope.
  assert.match(fixed.source, /<div dir="ltr" style="margin-left: 4px">English<\/div>/);
});

/* --------------------------------------------------------------- fixRanges */

test("fixRanges opts into range isolation in the core and CLI", () => {
  const source = fixture("rtl-tokens.html");
  const off = lintHtml(source);
  assert.equal(off.filter((f) => f.rule === "flipped-range").every((f) => !("_fix" in f)), true);
  const on = lintHtml(source, { fixRanges: true });
  assert.equal(on.filter((f) => f.rule === "flipped-range").every((f) => "_fix" in f), true);

  const fixedOff = fixSource(source, ".html", {}, {});
  assert.equal(fixedOff.applied.length, 4);
  const fixedOn = fixSource(source, ".html", {}, { fixRanges: true });
  assert.equal(fixedOn.applied.length, 6);
  assert.deepEqual(fixedOn.remaining, []);
  assert.match(fixedOn.source, /<bdi dir="ltr">1–9<\/bdi>/);

  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "page.html"), source);
  const cli = run([".", "--fix", "--fix-ranges", "--json"], { cwd: dir });
  assert.equal(cli.status, 0);
  const report = JSON.parse(cli.stdout);
  assert.deepEqual(report.summary, { files: 1, errors: 0, warnings: 0, total: 0, fixed: 6 });
  assert.match(fs.readFileSync(path.join(dir, "page.html"), "utf8"), /<bdi dir="ltr">1–9<\/bdi>/);

  fs.writeFileSync(path.join(dir, "page.html"), source);
  fs.writeFileSync(path.join(dir, "bidi-lens.config.json"), JSON.stringify({ fixRanges: true }));
  const viaConfig = run([".", "--fix", "--json"], { cwd: dir });
  assert.equal(viaConfig.status, 0);
  assert.equal(JSON.parse(viaConfig.stdout).summary.fixed, 6);
});

test("config validates fixRanges and baseline", () => {
  const parsed = parseConfigText(JSON.stringify({ fixRanges: true, baseline: "base.json" }));
  assert.equal(parsed.fixRanges, true);
  assert.equal(parsed.baseline, "base.json");
  assert.throws(() => parseConfigText(JSON.stringify({ fixRanges: "yes" })), /fixRanges must be true or false/);
  assert.throws(() => parseConfigText(JSON.stringify({ baseline: "" })), /baseline must be a file path/);
});

/* --------------------------------------------------------------- Markdown */

test("Markdown scans prose, skips code/link destinations, and fixes tokens", () => {
  const source = [
    "# عنوان",
    "",
    "راسلنا على user@example.com أو زر example.org.",
    "",
    "`user@ignored.com` and [docs](https://ignored.example/path)",
    "",
    "```js",
    "const x = \"user@code.com\";",
    "```",
    "",
    "المدة 1–9 دقائق."
  ].join("\n");
  const findings = lintMarkdown(source);
  assert.deepEqual(findings.map((f) => [f.rule, f.token]), [
    ["unisolated-token", "user@example.com"],
    ["unisolated-token", "example.org"],
    ["flipped-range", "1–9"]
  ]);
  assert.equal(findings[0].line, 3);

  const fixed = fixSource(source, ".md");
  assert.equal(fixed.applied.length, 2);
  assert.deepEqual(fixed.remaining.map((f) => f.rule), ["flipped-range"]);
  assert.match(fixed.source, /<bdi dir="ltr">user@example\.com<\/bdi>/);
  assert.match(fixed.source, /<bdi dir="ltr">example\.org<\/bdi>/);
  assert.match(fixed.source, /`user@ignored\.com`/);
  assert.match(fixed.source, /\[docs\]\(https:\/\/ignored\.example\/path\)/);
});

/* -------------------------------------------------------------------- JSX */

test("JSX scans text nodes, skips strings/comments, and wraps with <bdi>", () => {
  const source = [
    "export function Card() {",
    "  // راسلنا على comment@example.com",
    "  const label = \"راسلنا على string@example.com\";",
    "  return (",
    "    <p>",
    "      راسلنا على user@example.com أو زر example.org.",
    "      زيارة https://example.org/pricing الآن.",
    "      {\"don't\"} <span>user@ignored-in-string.com</span>",
    "    </p>",
    "  );",
    "}"
  ].join("\n");
  const findings = lintJsx(source);
  assert.deepEqual(findings.map((f) => [f.rule, f.token]), [
    ["unisolated-token", "user@example.com"],
    ["unisolated-token", "example.org"],
    ["unisolated-token", "https://example.org/pricing"]
  ]);
  assert.equal(findings.every((f) => f.line >= 6 && f.line <= 7), true);

  const fixed = fixSource(source, ".tsx");
  assert.equal(fixed.applied.length, 3);
  assert.deepEqual(fixed.remaining, []);
  assert.match(fixed.source, /<bdi dir="ltr">user@example\.com<\/bdi>/);
  assert.match(fixed.source, /<bdi dir="ltr">https:\/\/example\.org\/pricing<\/bdi>/);
  assert.match(fixed.source, /const label = "راسلنا على string@example\.com";/);
});

test("JSX scans placeholder/title/alt attribute strings and isolates tokens in place", () => {
  const source = [
    "export function Field({ label }) {",
    "  return (",
    "    <div dir=\"rtl\">",
    "      <p title=\"نص عادي\">مرحبا <span>{`قيمة ${label}`}</span></p>",
    "      <input placeholder=\"أدخل بريدك user@example.com هنا\" title={'اتصل على +90 555 123 4567'} />",
    "      <img alt=\"زوروا https://example.org/pricing اليوم\"",
    "           title='نطاق 1–9 محايد' />",
    "      <input placeholder={label} aria-label=\"بريد user@ignored.example.com\" />",
    "    </div>",
    "  );",
    "}"
  ].join("\n");

  const findings = lintJsx(source);
  assert.deepEqual(findings.map((f) => [f.rule, f.token, f.attribute, f.line]), [
    ["unisolated-token", "user@example.com", "placeholder", 5],
    ["flipped-number", "+90 555 123 4567", "title", 5],
    ["unisolated-token", "https://example.org/pricing", "alt", 6],
    ["flipped-range", "1–9", "title", 7]
  ]);
  assert.equal(findings.filter((f) => f._fix).length, 3, "range stays report-only by default");

  const fixed = fixSource(source, ".tsx");
  assert.equal(fixed.applied.length, 3);
  assert.deepEqual(fixed.remaining.map((f) => [f.rule, f.token]), [["flipped-range", "1–9"]]);
  assert.match(fixed.source, /placeholder="أدخل بريدك \u2066user@example\.com\u2069 هنا"/);
  assert.match(fixed.source, /title=\{'اتصل على \u2066\+90 555 123 4567\u2069'\}/);
  assert.match(fixed.source, /alt="زوروا \u2066https:\/\/example\.org\/pricing\u2069 اليوم"/);
  assert.match(fixed.source, /title="نص عادي"/);
  assert.match(fixed.source, /placeholder=\{label\}/);
  assert.match(fixed.source, /aria-label="بريد user@ignored\.example\.com"/);
  assert.match(fixed.source, /title='نطاق 1\u20139 محايد'/);

  const withRanges = fixSource(source, ".tsx", {}, { fixRanges: true });
  assert.equal(withRanges.applied.length, 4);
  assert.deepEqual(withRanges.remaining, []);
  assert.match(withRanges.source, /title='نطاق \u20661\u20139\u2069 محايد'/);
});

test("JSX attribute controls are closed or removed inside the value", () => {
  const source = [
    "export const Card = () => (",
    "  <img alt=\"بريد \u2066مستخدم هنا\" title=\"نص \u2069 آخر\" />",
    ");"
  ].join("\n");
  const findings = lintJsx(source);
  assert.deepEqual(findings.map((f) => [f.rule, f.control, f.controlKind, f.attribute]), [
    ["bidi-controls", "LRI", "unclosed", "alt"],
    ["bidi-controls", "PDI", "unmatched-close", "title"]
  ]);
  const fixed = fixSource(source, ".tsx");
  assert.equal(fixed.applied.length, 2);
  assert.deepEqual(fixed.remaining, []);
  assert.match(fixed.source, /alt="بريد \u2066مستخدم هنا\u2069"/);
  assert.match(fixed.source, /title="نص  آخر"/);
});

test("CLI discovers Markdown, Vue, Svelte and JSX files", () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "page.md"), "راسلنا على user@example.com\n");
  fs.writeFileSync(path.join(dir, "App.vue"), `<template><p dir="rtl">راسلنا على user@example.com</p></template>\n`);
  fs.writeFileSync(path.join(dir, "App.svelte"), `<p dir="rtl">راسلنا على user@example.com</p>\n`);
  fs.writeFileSync(path.join(dir, "Card.tsx"), "export const A = () => <p>راسلنا على user@example.com</p>;\n");
  const result = run([".", "--json"], { cwd: dir });
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.results.map((r) => r.file), ["App.svelte", "App.vue", "Card.tsx", "page.md"]);
  assert.equal(report.summary.total, 4);
});

/* ----------------------------------------------------------- Trojan Source */

test("Trojan Source mode flags every hidden bidi control as an error", () => {
  const source = "const a = 1;\u202E // evil\n\u2066x\u2069\n";
  const findings = lintTrojan(source);
  assert.deepEqual(findings.map((f) => [f.rule, f.control, f.severity, f.line, f.column]), [
    ["bidi-override", "RLO", "error", 1, 13],
    ["bidi-controls", "LRI", "error", 2, 1],
    ["bidi-controls", "PDI", "error", 2, 3]
  ]);

  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "evil.js"), source);
  fs.writeFileSync(path.join(dir, "clean.js"), "const b = 2;\n");
  const result = run([".", "--trojan-source", "--json"], { cwd: dir });
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.summary.errors, 3);
  assert.deepEqual(report.results.filter((r) => r.findings.length).map((r) => r.file), ["evil.js"]);

  const conflict = run([".", "--trojan-source", "--fix"], { cwd: dir });
  assert.equal(conflict.status, 2);
  assert.match(conflict.stderr, /cannot be combined/);
});

/* ------------------------------------------------------------------ SARIF */

test("--sarif emits SARIF 2.1.0 with rules and locations", () => {
  const result = run([fixturePath("rtl-tokens.html"), "--sarif"]);
  assert.equal(result.status, 0);
  const sarif = JSON.parse(result.stdout);
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs.length, 1);
  const runInfo = sarif.runs[0];
  assert.equal(runInfo.tool.driver.name, "Bidi Lens");
  assert.ok(runInfo.tool.driver.rules.some((r) => r.id === "flipped-range"));
  assert.equal(runInfo.results.length, 6);
  const first = runInfo.results[0];
  assert.equal(first.ruleId, "flipped-range");
  assert.equal(first.level, "warning");
  const loc = first.locations[0].physicalLocation;
  assert.match(loc.artifactLocation.uri, /rtl-tokens\.html$/);
  assert.equal(loc.region.startLine, 5);
  assert.equal(loc.region.startColumn, 12);
  assert.ok(loc.region.endColumn > loc.region.startColumn);
  assert.match(first.message.text, /neutral dash/);

  const both = run([fixturePath("rtl-tokens.html"), "--sarif", "--json"]);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /cannot be combined/);
});

/* --------------------------------------------------------------- baseline */

test("baseline records findings, suppresses them, and keeps new findings", () => {
  const dir = tempDir();
  const page = path.join(dir, "page.html");
  fs.writeFileSync(page, fixture("rtl-tokens.html"));

  const created = run([".", "--update-baseline", "bidi-lens.baseline.json", "--json"], { cwd: dir });
  assert.equal(created.status, 0);
  assert.deepEqual(JSON.parse(created.stdout).summary, { files: 1, errors: 0, warnings: 0, total: 0, fixed: 0 });
  const baselinePath = path.join(dir, "bidi-lens.baseline.json");
  const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  assert.equal(baseline.version, 1);
  assert.equal(Object.values(baseline.findings).reduce((a, b) => a + b, 0), 6);

  const plain = run([".", "--json"], { cwd: dir });
  assert.equal(JSON.parse(plain.stdout).summary.warnings, 6);

  const suppressed = run([".", "--baseline", "bidi-lens.baseline.json", "--json"], { cwd: dir });
  assert.equal(suppressed.status, 0);
  assert.equal(JSON.parse(suppressed.stdout).summary.warnings, 0);

  // Inserting a line above existing findings must not invalidate the baseline.
  fs.writeFileSync(page, "\n" + fixture("rtl-tokens.html"));
  const shifted = run([".", "--baseline", "bidi-lens.baseline.json", "--json"], { cwd: dir });
  assert.equal(JSON.parse(shifted.stdout).summary.warnings, 0);

  // A genuinely new finding still shows up.
  fs.writeFileSync(page, fixture("rtl-tokens.html").replace(
    "</body>",
    "<p>راسلنا على brand-new@example.com</p>\n</body>"
  ));
  const withNew = run([".", "--baseline", "bidi-lens.baseline.json", "--json"], { cwd: dir });
  assert.equal(withNew.status, 0);
  const report = JSON.parse(withNew.stdout);
  assert.equal(report.summary.warnings, 1);
  assert.equal(report.results[0].findings[0].token, "brand-new@example.com");

  const missing = run([".", "--baseline", "nope.json"], { cwd: dir });
  assert.equal(missing.status, 2);
});

/* ----------------------------------------------------------- changed-only */

test("--changed-only and --since lint only changed and untracked files", () => {
  const dir = tempDir("bidi-lens-git-");
  const init = git(dir, ["init", "-q"]);
  assert.equal(init.status, 0, "git init should work");
  fs.writeFileSync(path.join(dir, "clean.html"), fixture("clean.html"));
  fs.writeFileSync(path.join(dir, "page.html"), fixture("clean.html"));
  assert.equal(git(dir, ["add", "."]).status, 0);
  const commit = git(dir, [
    "-c", "user.email=test@example.com", "-c", "user.name=Test",
    "commit", "-q", "-m", "init"
  ]);
  assert.equal(commit.status, 0, "git commit should work");

  fs.writeFileSync(path.join(dir, "page.html"), fixture("rtl-tokens.html"));
  fs.writeFileSync(path.join(dir, "new.html"), fixture("bad-page.html"));

  const changed = run([".", "--changed-only", "--json"], { cwd: dir });
  const report = JSON.parse(changed.stdout);
  assert.deepEqual(report.results.map((r) => r.file), ["new.html", "page.html"]);

  const since = run([".", "--since", "HEAD", "--json"], { cwd: dir });
  assert.deepEqual(JSON.parse(since.stdout).results.map((r) => r.file), ["new.html", "page.html"]);

  const all = run([".", "--json"], { cwd: dir });
  assert.deepEqual(JSON.parse(all.stdout).results.map((r) => r.file), ["clean.html", "new.html", "page.html"]);

  const bad = run([".", "--since", "no-such-ref"], { cwd: dir });
  assert.equal(bad.status, 2);
});
