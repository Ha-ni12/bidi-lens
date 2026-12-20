import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = path.join(root, "bin", "bidi-lens.js");
const fixture = (name) => path.join(root, "tests", "fixtures", name);

function run(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    cwd: options.cwd || root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" }
  });
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "bidi-lens-"));
}

test("clean files exit 0", () => {
  const result = run([fixture("clean.html"), fixture("clean.css"), "--no-color"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /No bidi issues found in 2 files/);
});

test("errors exit 1 and warnings do not", () => {
  const error = run([fixture("bad-page.html"), "--no-color"]);
  assert.equal(error.status, 1);
  assert.match(error.stdout, /error\s+page-direction/);
  assert.match(error.stdout, /1 error in 1 file/);

  const warning = run([fixture("rtl-tokens.html"), "--no-color"]);
  assert.equal(warning.status, 0);
  assert.match(warning.stdout, /6 warnings in 1 file/);
});

test("--max-warnings turns warnings into a failing exit code", () => {
  const result = run([fixture("rtl-tokens.html"), "--max-warnings", "0", "--no-color"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /6 warnings/);

  const allowed = run([fixture("rtl-tokens.html"), "--max-warnings=6", "--no-color"]);
  assert.equal(allowed.status, 0);
});

test("--json emits machine-readable findings", () => {
  const result = run([fixture("rtl-tokens.html"), fixture("clean.html"), "--json"]);
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.tool, "bidi-lens");
  assert.deepEqual(report.summary, { files: 2, errors: 0, warnings: 6, total: 6, fixed: 0 });
  const tokens = report.results.find((r) => r.file === "tests/fixtures/rtl-tokens.html");
  const clean = report.results.find((r) => r.file === "tests/fixtures/clean.html");
  assert.equal(tokens.findings.length, 6);
  assert.equal(clean.findings.length, 0);
  for (const f of tokens.findings) {
    assert.equal(typeof f.rule, "string");
    assert.equal(typeof f.severity, "string");
    assert.equal(typeof f.line, "number");
    assert.equal(typeof f.column, "number");
    assert.equal(typeof f.text, "string");
  }
});

test("--quiet shows only errors", () => {
  const result = run([fixture("rtl-tokens.html"), fixture("bad-page.html"), "--quiet", "--no-color"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /page-direction/);
  assert.doesNotMatch(result.stdout, /unisolated-token/);
  // --quiet hides warnings from the listing, but they still count in the summary.
  assert.match(result.stdout, /1 error, 6 warnings/);
});

test("directory scan discovers HTML and CSS and skips ignored directories", () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, "src"));
  fs.mkdirSync(path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, "src", "page.html"), fs.readFileSync(fixture("rtl-tokens.html")));
  fs.writeFileSync(path.join(dir, "src", "style.css"), fs.readFileSync(fixture("clean.css")));
  fs.writeFileSync(path.join(dir, "node_modules", "bad.html"), fs.readFileSync(fixture("bad-page.html")));
  fs.writeFileSync(path.join(dir, "src", "notes.txt"), "# not scanned");

  const result = run([".", "--json"], { cwd: dir });
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.summary.files, 2);
  assert.deepEqual(report.results.map((r) => r.file), ["src/page.html", "src/style.css"]);
  assert.equal(report.summary.warnings, 6);
});

test("--ignore skips a named directory", () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, "skip-me"));
  fs.writeFileSync(path.join(dir, "skip-me", "bad.html"), fs.readFileSync(fixture("bad-page.html")));
  fs.writeFileSync(path.join(dir, "ok.html"), fs.readFileSync(fixture("clean.html")));

  const without = run([".", "--json"], { cwd: dir });
  assert.equal(without.status, 1);

  const withIgnore = run([".", "--ignore", "skip-me", "--json"], { cwd: dir });
  assert.equal(withIgnore.status, 0);
  assert.equal(JSON.parse(withIgnore.stdout).summary.files, 1);
});

test("config file can disable or re-grade rules", () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "bad.html"), fs.readFileSync(fixture("bad-page.html")));

  fs.writeFileSync(path.join(dir, "bidi-lens.config.json"), JSON.stringify({
    rules: { "page-direction": "off" }
  }));
  const off = run([".", "--json"], { cwd: dir });
  assert.equal(off.status, 0);
  assert.equal(JSON.parse(off.stdout).summary.total, 0);

  fs.writeFileSync(path.join(dir, "bidi-lens.config.json"), JSON.stringify({
    rules: { "page-direction": "warning" },
    maxWarnings: 0
  }));
  const downgraded = run([".", "--json"], { cwd: dir });
  assert.equal(downgraded.status, 1);
  const report = JSON.parse(downgraded.stdout);
  assert.equal(report.results[0].findings[0].severity, "warning");
  assert.deepEqual(report.summary, { files: 1, errors: 0, warnings: 1, total: 1, fixed: 0 });
});

test("usage errors exit 2", () => {
  const unknown = run(["--nope"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option/);

  const missing = run(["does-not-exist.html", "--no-color"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /No such file or directory/);

  const badConfig = run(["--config", "does-not-exist.json"]);
  assert.equal(badConfig.status, 2);

  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "ok.html"), fs.readFileSync(fixture("clean.html")));
  fs.writeFileSync(path.join(dir, "bidi-lens.config.json"), JSON.stringify({
    rules: { "page-dirction": "off" }
  }));
  const typo = run([".", "--json"], { cwd: dir });
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /Unknown rule "page-dirction"/);
});

test("--lang ar localizes the report and the JSON output", () => {
  const pretty = run([fixture("rtl-tokens.html"), "--lang", "ar", "--no-color"]);
  assert.equal(pretty.status, 0);
  assert.match(pretty.stdout, /الملاحظات: 6/);
  assert.match(pretty.stdout, /النطاق «1–9»/);
  assert.match(pretty.stdout, /الإصلاح: إن أردت ترتيبه من اليسار إلى اليمين فضع حوله <bdi dir="ltr">1–9<\/bdi>/);
  assert.match(pretty.stdout, /6 تحذيرات في ملف واحد/);

  const json = JSON.parse(run([fixture("rtl-tokens.html"), "--lang=ar", "--json"]).stdout);
  assert.equal(json.results[0].findings.length, 6);
  assert.equal(json.results[0].findings[0].rule, "flipped-range");
  assert.match(json.results[0].findings[0].message, /النطاق «1–9»/);
  assert.match(json.results[0].findings[0].suggestion, /<bdi dir="ltr">1–9<\/bdi>/);
  assert.equal(json.summary.warnings, 6);

  const bad = run([fixture("clean.html"), "--lang", "fr"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--lang must be "en" or "ar"/);
});

test("config language selects Arabic and --lang overrides it", () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "bad.html"), fs.readFileSync(fixture("bad-page.html")));
  fs.writeFileSync(path.join(dir, "bidi-lens.config.json"), JSON.stringify({ language: "ar" }));

  const configured = run([".", "--no-color"], { cwd: dir });
  assert.equal(configured.status, 1);
  assert.match(configured.stdout, /لغة الصفحة هي «ar»/);
  assert.match(configured.stdout, /خطأ واحد في ملف واحد/);

  const overridden = run([".", "--lang", "en", "--no-color"], { cwd: dir });
  assert.match(overridden.stdout, /The page language is "ar"/);

  fs.writeFileSync(path.join(dir, "bidi-lens.config.json"), JSON.stringify({ language: "fr" }));
  const bad = run([".", "--no-color"], { cwd: dir });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /language must be "en" or "ar"/);
});

test("--help and --version", () => {
  const help = run(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /--max-warnings/);

  const version = run(["--version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test("pretty output includes a code frame for the finding line", () => {
  const result = run([fixture("rtl-tokens.html"), "--no-color"]);
  assert.match(result.stdout, /5:12\s+warning\s+flipped-range/);
  assert.match(result.stdout, /5 │.*1–9/);
  assert.match(result.stdout, /fix: If you want left-to-right order, wrap it in <bdi dir="ltr">1–9<\/bdi>/);
});
