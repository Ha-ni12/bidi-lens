import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { lintHtml } from "../src/core/html.js";
import { lintCss } from "../src/core/css.js";
import { applyEdits, fixSource } from "../src/core/fix.js";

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

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "bidi-lens-fix-"));
}

/* ------------------------------------------------------------- unit: edits */

test("applyEdits applies from the end and skips edits that overlap a later one", () => {
  const source = "0123456789";
  const result = applyEdits(source, [
    { start: 2, end: 4, replacement: "A" },
    { start: 6, end: 8, replacement: "B" },
    { start: 7, end: 9, replacement: "OVERLAP" }
  ]);
  // [7,9) is applied first; [6,8) overlaps it and is dropped.
  assert.equal(result.text, "01A456OVERLAP9");
  assert.deepEqual(result.applied.map((e) => e.replacement), ["A", "OVERLAP"]);
});

test("applyEdits keeps insertion order for nested closers at the same offset", () => {
  // Outer control's closer is inserted first, so the inner closer ends up
  // first in the output: <inner><outer>.
  const result = applyEdits("abc", [
    { start: 3, end: 3, replacement: "O" },
    { start: 3, end: 3, replacement: "I" }
  ]);
  assert.equal(result.text, "abcIO");
});

/* --------------------------------------------------------- unit: HTML fixes */

test("fixSource wraps tokens but leaves ranges alone (report-only)", () => {
  const source = fixture("rtl-tokens.html");
  const fixed = fixSource(source, ".html");

  assert.equal(fixed.applied.length, 4);
  assert.deepEqual(fixed.remaining.map((f) => f.rule), ["flipped-range", "flipped-range"]);
  assert.match(fixed.source, /<bdi dir="ltr">user@example\.com<\/bdi>/);
  assert.match(fixed.source, /<bdi dir="ltr">\+90 555 123 4567<\/bdi>/);
  assert.match(fixed.source, /<bdi dir="ltr">https:\/\/example\.org\/pricing<\/bdi>/);
  assert.match(fixed.source, /<bdi dir="ltr">example\.org<\/bdi>/);
  // Ranges are a direction convention, not an automatic fix: both stay raw,
  // and the already-isolated range is not double-wrapped.
  assert.match(fixed.source, /المدة 1–9 دقائق/);
  assert.match(fixed.source, /والسعر 10–20/);
  assert.equal(fixed.source.includes("<bdi dir=\"ltr\">10–20</bdi>"), false);
  assert.equal((fixed.source.match(/<bdi dir="ltr">1–9<\/bdi>/g) || []).length, 1);

  // Idempotent: fixing the fixed source does nothing.
  const again = fixSource(fixed.source, ".html");
  assert.equal(again.applied.length, 0);
  assert.equal(again.source, fixed.source);
  assert.deepEqual(lintHtml(fixed.source).map((f) => f.rule), ["flipped-range", "flipped-range"]);
});

test("fixSource repairs a missing page dir, then the tokens it uncovers", () => {
  const fixed = fixSource(fixture("bad-page.html"), ".html");
  assert.equal(fixed.applied.length, 2);
  assert.deepEqual(fixed.remaining, []);
  assert.match(fixed.source, /<html lang="ar" dir="rtl">/);
  assert.match(fixed.source, /<bdi dir="ltr">user@example\.com<\/bdi>/);
  assert.deepEqual(fixed.applied.map((f) => f.rule), ["page-direction", "unisolated-token"]);
});

test("fixSource isolates lone numbers and adds the page dir first when both are missing", () => {
  const fixed = fixSource(fixture("rtl-lone-numbers.html"), ".html");
  assert.equal(fixed.applied.length, 5);
  assert.deepEqual(fixed.remaining.map((f) => [f.rule, f.token]), [["flipped-range", "1–9"]]);
  assert.match(fixed.source, /<p>اتصل <bdi dir="ltr">444 22 28<\/bdi><\/p>/);
  assert.match(fixed.source, /<p><bdi dir="ltr">444 22 28<\/bdi><\/p>/);
  assert.match(fixed.source, /<a href="tel:4442228"><bdi dir="ltr">444 22 28<\/bdi><\/a>/);
  assert.match(fixed.source, /<p><bdi dir="ltr">\+90 555 123 4567<\/bdi><\/p>/);
  // Existing isolates, explicit LTR blocks and the lone domain are untouched;
  // the neutral-dash range stays report-only and the date range is isolated.
  assert.match(fixed.source, /<p><bdi dir="ltr">444 22 28<\/bdi><\/p>\n  <p dir="ltr">444 22 28<\/p>/);
  assert.equal((fixed.source.match(/<bdi dir="ltr">444 22 28<\/bdi>/g) || []).length, 4);
  assert.match(fixed.source, /<p>المدة 1–9<\/p>/);
  assert.match(fixed.source, /<p>الفترة <bdi dir="ltr">2026-2027<\/bdi><\/p>/);
  assert.equal(fixSource(fixed.source, ".html").applied.length, 0);

  // The ankara-style flow: an RTL page without dir and a phone-only block.
  // Fixing the page uncovers the digit group, which the same pass isolates.
  const page = fixSource(
    `<!doctype html>\n<html lang="ar">\n<body><p><a href="tel:4442228">444 22 28</a></p></body>\n</html>\n`,
    ".html"
  );
  assert.deepEqual(page.applied.map((f) => f.rule), ["page-direction", "flipped-number"]);
  assert.deepEqual(page.remaining, []);
  assert.match(page.source, /<html lang="ar" dir="rtl">/);
  assert.match(page.source, /<a href="tel:4442228"><bdi dir="ltr">444 22 28<\/bdi><\/a>/);
});

test("an explicit dir=ltr on <html> is reported but never auto-changed", () => {
  const source = `<!doctype html>\n<html lang="ar" dir="ltr">\n<body><p>مرحبا بالعالم</p></body>\n</html>\n`;
  const fixed = fixSource(source, ".html");
  assert.equal(fixed.source, source);
  assert.equal(fixed.applied.length, 0);
  assert.deepEqual(fixed.remaining.map((f) => f.rule), ["page-direction"]);
});

test("fixSource closes unclosed controls, removes stray closers, keeps overrides", () => {
  const source = fixture("controls.html");
  const fixed = fixSource(source, ".html");

  assert.equal(fixed.applied.length, 3);
  // Balanced override and the report-only range stay for a human to review.
  assert.deepEqual(fixed.remaining.map((f) => [f.rule, f.severity]), [
    ["bidi-override", "warning"],
    ["flipped-range", "warning"]
  ]);

  // The unclosed LRI (written as an entity) is closed at the end of its text.
  assert.match(fixed.source, /&#x2066;والبقية\.\u2069<\/p>/);
  // The stray PDI is gone.
  assert.equal(fixed.source.includes("محرف إغلاق بلا فتح &#x2069;"), false);
  // The RLO/PDF pair is untouched.
  assert.match(fixed.source, /&#x202E;مقلوب&#x202C;/);
  // Safe ASCII range untouched; spaced range reported only; digit group wrapped.
  assert.match(fixed.source, /النطاق 3-5 سليم/);
  assert.match(fixed.source, /النطاق 3 - 5 مشكلة/);
  assert.equal(fixed.source.includes("<bdi dir=\"ltr\">3 - 5</bdi>"), false);
  assert.match(fixed.source, /<bdi dir="ltr">123 456 789<\/bdi>/);
});

test("nested unclosed controls are closed inner-first", () => {
  const source = `<html lang="en"><body><p dir="rtl">مرحبا \u202babc \u2066xyz</p></body></html>`;
  const fixed = fixSource(source, ".html");
  assert.deepEqual(fixed.remaining, []);
  assert.match(fixed.source, /xyz\u2069\u202c<\/p>/);
});

test("fixSource removes invalid dir, which can reveal a block to fix in turn", () => {
  const source = fixture("directions.html");
  const fixed = fixSource(source, ".html");
  assert.deepEqual(fixed.remaining, []);
  assert.equal(fixed.applied.length, 3);
  assert.match(fixed.source, /<div dir="rtl">هذه فقرة عربية بلا اتجاه صريح/);
  assert.match(fixed.source, /<div dir="rtl">نص عربي مع اتجاه غير صالح\.<\/div>/);
  // Deliberate directions stay as the author wrote them.
  assert.match(fixed.source, /<div dir="ltr">هذا قرار المؤلف/);
  assert.match(fixed.source, /<pre>هذه فقرة عربية داخل كود\.<\/pre>/);
  assert.equal(fixed.source.includes("sideways"), false);
});

test("attribute tokens are isolated with LRI/PDI, text tokens with <bdi>", () => {
  const fixed = fixSource(fixture("surfaces.html"), ".html");
  assert.equal(fixed.applied.length, 3);
  assert.deepEqual(fixed.remaining.map((f) => f.rule), ["flipped-range"]);
  assert.match(fixed.source, /placeholder="بريدك \u2066user@example\.com\u2069"/);
  assert.match(fixed.source, /alt="زيارة \u2066example\.org\u2069 الآن"/);
  assert.match(fixed.source, /title="السعر 1–9 دولار"/);
  assert.match(fixed.source, /<p>راسلنا على <bdi dir="ltr">user@example\.com<\/bdi><\/p>/);
  // Untouched: aria-label, script, style, hidden, already isolated, code.
  assert.match(fixed.source, /aria-label="user@example\.com"/);
  assert.match(fixed.source, /<script>var s = "user@example\.com 1–9";<\/script>/);
  assert.match(fixed.source, /<div hidden>راسلنا على user@example\.com<\/div>/);
  assert.deepEqual(lintHtml(fixed.source).map((f) => f.rule), ["flipped-range"]);
});

test("entity-encoded tokens are wrapped at their raw source span", () => {
  const source = `<html lang="ar" dir="rtl"><body><p>راسلنا على user&#64;example.com الآن.</p></body></html>`;
  const fixed = fixSource(source, ".html");
  assert.deepEqual(fixed.remaining, []);
  assert.match(fixed.source, /<bdi dir="ltr">user&#64;example\.com<\/bdi>/);
  assert.equal((fixed.source.match(/<bdi/g) || []).length, 1);
});

test("flipped-range is reported in text and attributes but never auto-fixed", () => {
  const source = `<html lang="ar" dir="rtl"><body><p>المدة 1–9 دقائق.</p><img alt="السعر 10–20 دولار"></body></html>`;
  const fixed = fixSource(source, ".html");
  assert.equal(fixed.applied.length, 0);
  assert.equal(fixed.source, source);
  assert.deepEqual(
    fixed.remaining.map((f) => [f.rule, f.token]),
    [["flipped-range", "1–9"], ["flipped-range", "10–20"]]
  );
  assert.equal(fixed.remaining.every((f) => !("_fix" in f)), true);
});

/* ---------------------------------------------------------- unit: CSS fixes */

test("fixSource rewrites physical CSS to logical properties only in RTL scopes", () => {
  const source = fixture("physical.css");
  const fixed = fixSource(source, ".css");

  assert.equal(fixed.applied.length, 8);
  assert.deepEqual(fixed.remaining, []);
  assert.match(fixed.source, /\[dir="rtl"\] \.card \{\n  margin-inline-end: 12px;/);
  assert.match(fixed.source, /text-align: end;/);
  assert.match(fixed.source, /float: inline-start;/);
  assert.match(fixed.source, /border-start-end-radius: 4px;/);
  assert.match(fixed.source, /border-inline-end: 1px solid red;/);
  assert.match(fixed.source, /html\[lang="ar"\] \.x \{ inset-inline-start: 0; \}/);
  assert.match(fixed.source, /:dir\(rtl\) \.m \{ margin-inline-start: 2px; \}/);
  assert.match(fixed.source, /\.card\[dir="rtl"\]:hover \{ inset-inline-end: 3px; \}/);

  // Untouched: unscoped base rule and the commented-out rule.
  assert.match(fixed.source, /^\.card \{ margin-left: 12px; padding-right: 4px; \}$/m);
  assert.match(fixed.source, /\/\* \[dir="rtl"\] \.commented \{ margin-left: 1px; \} \*\//);

  const again = fixSource(fixed.source, ".css");
  assert.equal(again.applied.length, 0);
  assert.deepEqual(lintCss(fixed.source), []);
});

/* --------------------------------------------------------------- CLI --fix */

test("CLI --fix rewrites files, reports fixes, and exits clean", () => {
  const dir = tempDir();
  const file = path.join(dir, "page.html");
  fs.writeFileSync(file, fixture("rtl-tokens.html"));

  const result = run([".", "--fix", "--json"], { cwd: dir });
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.summary, { files: 1, errors: 0, warnings: 2, total: 2, fixed: 4 });
  assert.deepEqual(report.results[0].findings.map((f) => f.rule), ["flipped-range", "flipped-range"]);
  assert.equal(report.results[0].fixes.length, 4);
  assert.equal(report.results[0].fixes[0].rule, "unisolated-token");

  const written = fs.readFileSync(file, "utf8");
  assert.match(written, /<bdi dir="ltr">user@example\.com<\/bdi>/);
  assert.match(written, /المدة 1–9 دقائق/);
  assert.equal((written.match(/<bdi dir="ltr">1–9<\/bdi>/g) || []).length, 1, "ranges are not auto-wrapped");

  // Re-running finds only the report-only ranges and changes nothing.
  const again = run([".", "--fix", "--json"], { cwd: dir });
  assert.equal(again.status, 0);
  const againReport = JSON.parse(again.stdout);
  assert.equal(againReport.summary.fixed, 0);
  assert.equal(againReport.summary.total, 2);
  assert.equal(fs.readFileSync(file, "utf8"), written);
});

test("CLI --fix-dry-run reports fixes without touching the file", () => {
  const dir = tempDir();
  const file = path.join(dir, "page.html");
  const original = fixture("rtl-tokens.html");
  fs.writeFileSync(file, original);

  const dry = run([".", "--fix-dry-run", "--no-color"], { cwd: dir });
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /4 fixes available, 2 findings/);
  assert.match(dry.stdout, /would fix\s+unisolated-token\s+wrap user@example\.com in <bdi dir="ltr">/);
  assert.doesNotMatch(dry.stdout, /would fix\s+flipped-range/);
  assert.match(dry.stdout, /2 warnings in 1 file/);
  assert.match(dry.stdout, /4 fixable/);
  assert.equal(fs.readFileSync(file, "utf8"), original, "dry run must not write");

  const json = JSON.parse(run([".", "--fix-dry-run", "--json"], { cwd: dir }).stdout);
  assert.equal(json.summary.fixed, 4);
  assert.equal(fs.readFileSync(file, "utf8"), original, "dry run must not write");
});

test("CLI --fix leaves manual findings and respects --max-warnings", () => {
  const dir = tempDir();
  const file = path.join(dir, "controls.html");
  fs.writeFileSync(file, fixture("controls.html"));

  const result = run([".", "--fix", "--json"], { cwd: dir });
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.summary, { files: 1, errors: 0, warnings: 2, total: 2, fixed: 3 });
  assert.deepEqual(report.results[0].findings.map((f) => f.rule), ["bidi-override", "flipped-range"]);

  fs.writeFileSync(file, fixture("controls.html"));
  const strict = run([".", "--fix", "--max-warnings", "0", "--json"], { cwd: dir });
  assert.equal(strict.status, 1);
  assert.equal(JSON.parse(strict.stdout).summary.warnings, 2);
});

test("CLI --fix does not apply rules disabled in config", () => {
  const dir = tempDir();
  const file = path.join(dir, "page.html");
  fs.writeFileSync(file, fixture("rtl-tokens.html"));
  fs.writeFileSync(path.join(dir, "bidi-lens.config.json"), JSON.stringify({
    rules: { "unisolated-token": "off" }
  }));

  const result = run([".", "--fix", "--json"], { cwd: dir });
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.summary, { files: 1, errors: 0, warnings: 2, total: 2, fixed: 1 });

  const written = fs.readFileSync(file, "utf8");
  assert.match(written, /<bdi dir="ltr">\+90 555 123 4567<\/bdi>/);
  assert.match(written, /راسلنا على user@example\.com أو/);
  assert.equal((written.match(/<bdi dir="ltr">1–9<\/bdi>/g) || []).length, 1);
});

test("CLI --fix --lang ar localizes fixes and summaries", () => {
  const dir = tempDir();
  const file = path.join(dir, "page.html");
  fs.writeFileSync(file, fixture("rtl-tokens.html"));

  const dry = run([".", "--fix-dry-run", "--lang", "ar", "--no-color"], { cwd: dir });
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /الإصلاحات المتاحة: 4/);
  assert.match(dry.stdout, /متاح\s+unisolated-token\s+تغليف user@example\.com بـ <bdi dir="ltr">/);
  assert.doesNotMatch(dry.stdout, /متاح\s+flipped-range/);
  assert.match(dry.stdout, /الملاحظات: 2/);
  assert.equal(fs.readFileSync(file, "utf8"), fixture("rtl-tokens.html"));

  const fixed = run([".", "--fix", "--lang", "ar", "--json"], { cwd: dir });
  assert.equal(fixed.status, 0);
  const report = JSON.parse(fixed.stdout);
  assert.equal(report.summary.fixed, 4);
  assert.match(report.results[0].fixes[0].description, /تغليف user@example\.com/);
  const written = fs.readFileSync(file, "utf8");
  assert.match(written, /<bdi dir="ltr">user@example\.com<\/bdi>/);
  assert.equal((written.match(/<bdi dir="ltr">1–9<\/bdi>/g) || []).length, 1);

  const remaining = run([".", "--lang", "ar", "--no-color"], { cwd: dir });
  assert.equal(remaining.status, 0);
  assert.match(remaining.stdout, /الملاحظات: 2/);

  const clean = run([fixturePath("clean.html"), "--lang", "ar", "--no-color"]);
  assert.equal(clean.status, 0);
  assert.match(clean.stdout, /لا توجد مشاكل اتجاه نص في ملف واحد\./);
});

test("CLI --fix reports unfixed findings and exits 2 when a file cannot be written", () => {
  const dir = tempDir();
  const file = path.join(dir, "page.html");
  fs.writeFileSync(file, fixture("rtl-tokens.html"));
  fs.chmodSync(file, 0o444);
  try {
    const result = run([".", "--fix", "--json"], { cwd: dir });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /cannot write/);
    const report = JSON.parse(result.stdout);
    assert.equal(report.summary.fixed, 0);
    assert.equal(report.summary.warnings, 6);
    assert.equal(report.results[0].findings.length, 6);
    assert.equal(fs.readFileSync(file, "utf8"), fixture("rtl-tokens.html"));
  } finally {
    fs.chmodSync(file, 0o666);
  }
});

test("CLI --fix repairs CSS files too", () => {
  const dir = tempDir();
  const file = path.join(dir, "style.css");
  fs.writeFileSync(file, fixture("physical.css"));

  const result = run([".", "--fix", "--json"], { cwd: dir });
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.summary.fixed, 8);
  assert.equal(report.summary.total, 0);
  assert.match(fs.readFileSync(file, "utf8"), /margin-inline-end: 12px;/);
});
