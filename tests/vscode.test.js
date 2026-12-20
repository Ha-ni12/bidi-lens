import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import adapter from "../vscode/adapter.cjs";
import { BidiLens } from "../src/core/browser.js";
import { lintHtml } from "../src/core/html.js";
import { lintCss } from "../src/core/css.js";
import { fixSource } from "../src/core/fix.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = (name) => fs.readFileSync(path.join(root, "tests", "fixtures", name), "utf8");
const i18n = BidiLens.i18n;
const AR = /[\u0600-\u06FF]/;

function fakeDoc(text) {
  return {
    getText: () => text,
    positionAt: (offset) => adapter.positionAtText(text, offset)
  };
}

function sliceRange(text, range) {
  const starts = adapter.lineStarts(text);
  const offset = (pos) => starts[pos.line] + pos.character;
  return text.slice(offset(range.start), offset(range.end));
}

test("extensionForDocument maps suffixes and language ids", () => {
  assert.equal(adapter.extensionForDocument("page.html", "plaintext"), ".html");
  assert.equal(adapter.extensionForDocument("PAGE.HTM", "html"), ".html");
  assert.equal(adapter.extensionForDocument("doc.xhtml", "xml"), ".html");
  assert.equal(adapter.extensionForDocument("styles.css", "css"), ".css");
  assert.equal(adapter.extensionForDocument("Untitled-1", "html"), ".html");
  assert.equal(adapter.extensionForDocument("Untitled-2", "css"), ".css");
  assert.equal(adapter.extensionForDocument("App.vue", "vue"), ".vue");
  assert.equal(adapter.extensionForDocument("App.svelte", "svelte"), ".svelte");
  assert.equal(adapter.extensionForDocument("README.md", "markdown"), ".md");
  assert.equal(adapter.extensionForDocument("doc.mdx", "mdx"), ".md");
  assert.equal(adapter.extensionForDocument("Card.tsx", "typescriptreact"), ".jsx");
  assert.equal(adapter.extensionForDocument("Untitled-3", "javascriptreact"), ".jsx");
  assert.equal(adapter.extensionForDocument("Untitled-4", "markdown"), ".md");
  assert.equal(adapter.extensionForDocument("app.ts", "typescript"), null);
  assert.equal(adapter.extensionForDocument("style.scss", "scss"), null);
  assert.equal(adapter.extensionForDocument("", undefined), null);
});

test("positionAtText handles LF, CRLF, and lone CR", () => {
  assert.deepEqual(adapter.positionAtText("ab\ncd", 0), { line: 0, character: 0 });
  assert.deepEqual(adapter.positionAtText("ab\ncd", 3), { line: 1, character: 0 });
  assert.deepEqual(adapter.positionAtText("ab\ncd", 5), { line: 1, character: 2 });
  assert.deepEqual(adapter.positionAtText("ab\r\ncd", 4), { line: 1, character: 0 });
  assert.deepEqual(adapter.positionAtText("ab\rcd", 3), { line: 1, character: 0 });
  assert.deepEqual(adapter.positionAtText("ab\ncd", 999), { line: 1, character: 2 });
  assert.deepEqual(adapter.positionAtText("ab\ncd", -5), { line: 0, character: 0 });
});

test("HTML diagnostic ranges cover fix spans, tokens, and zero-width tags", () => {
  const source = fixture("rtl-tokens.html");
  const doc = fakeDoc(source);
  const findings = lintHtml(source);

  const email = findings.find((f) => f.token === "user@example.com");
  assert.equal(sliceRange(source, adapter.rangeForFinding(doc, email)), "user@example.com");

  const range = findings.find((f) => f.rule === "flipped-range");
  const rangeSpan = adapter.rangeForFinding(doc, range);
  assert.equal(sliceRange(source, rangeSpan), "1–9");
  assert.equal(rangeSpan.start.line, rangeSpan.end.line);
  assert.ok(rangeSpan.end.character > rangeSpan.start.character);

  // A zero-length finding on <html> widens to the tag name.
  const bad = `<html lang="ar">\n<body><p>مرحبا</p></body>\n</html>\n`;
  const badFinding = lintHtml(bad)[0];
  assert.equal(badFinding.rule, "page-direction");
  assert.equal(sliceRange(bad, adapter.rangeForFinding(fakeDoc(bad), badFinding)), "<html");

  // Attribute tokens use the raw source span (entities included).
  const surfaces = fixture("surfaces.html");
  const attrEmail = lintHtml(surfaces).find((f) => f.line === 6);
  assert.equal(sliceRange(surfaces, adapter.rangeForFinding(fakeDoc(surfaces), attrEmail)), "user@example.com");

  // A fix that includes leading whitespace is trimmed for display.
  const dirs = fixture("directions.html");
  const invalid = lintHtml(dirs).find((f) => f.rule === "invalid-dir");
  assert.equal(sliceRange(dirs, adapter.rangeForFinding(fakeDoc(dirs), invalid)), 'dir="sideways"');
});

test("CSS diagnostic ranges are non-empty and cover the physical property", () => {
  const source = fixture("physical.css");
  const findings = lintCss(source);
  assert.equal(findings.length, 8);
  for (const finding of findings) {
    const span = adapter.rangeForFinding(fakeDoc(source), finding);
    assert.ok(sliceRange(source, span).length > 0, "non-empty range for " + finding.message);
    assert.ok(
      span.start.line < span.end.line || span.start.character < span.end.character,
      "range should not be empty for " + finding.message
    );
  }
  assert.match(sliceRange(source, adapter.rangeForFinding(fakeDoc(source), findings[0])), /margin-left/);
});

test("diagnosticFor localizes messages and marks fixability", () => {
  const source = fixture("rtl-tokens.html");
  const doc = fakeDoc(source);
  const findings = lintHtml(source);
  const range = findings.find((f) => f.rule === "flipped-range");
  const email = findings.find((f) => f.token === "user@example.com");

  const en = adapter.diagnosticFor(doc, range, { locale: "en", i18n });
  assert.equal(en.source, "Bidi Lens");
  assert.equal(en.severity, "warning");
  assert.equal(en.code, "flipped-range");
  assert.equal(en.fixable, false);
  assert.match(en.message, /uses a neutral dash/);
  assert.match(en.message, /\nIf you want left-to-right order/);

  const ar = adapter.diagnosticFor(doc, range, { locale: "ar", i18n });
  assert.match(ar.message, AR);
  assert.match(ar.message, /1–9/);
  assert.equal(/\{token\}/.test(ar.message), false);

  const emailEn = adapter.diagnosticFor(doc, email, { locale: "en", i18n });
  assert.equal(emailEn.fixable, true);
  assert.match(emailEn.message, /Wrap it in <bdi dir="ltr">user@example\.com<\/bdi>/);

  assert.equal(adapter.severityFor({ severity: "error" }), "error");
  assert.equal(adapter.severityFor({ severity: "warning" }), "warning");
  assert.equal(adapter.severityFor({}), "warning");
});

test("quickFixFor returns exact edits only for safe fixes", () => {
  const source = fixture("rtl-tokens.html");
  const doc = fakeDoc(source);
  const findings = lintHtml(source);
  const email = findings.find((f) => f.token === "user@example.com");

  const qf = adapter.quickFixFor(doc, email, { locale: "en", i18n });
  assert.equal(qf.title, 'Bidi Lens: wrap user@example.com in <bdi dir="ltr">');
  assert.equal(qf.rule, "unisolated-token");
  assert.equal(qf.fix.replacement, '<bdi dir="ltr">user@example.com</bdi>');
  assert.equal(source.slice(qf.fix.start, qf.fix.end), "user@example.com");

  const range = findings.find((f) => f.rule === "flipped-range");
  assert.equal(adapter.quickFixFor(doc, range, { locale: "en", i18n }), null);

  const ar = adapter.quickFixFor(doc, email, { locale: "ar", i18n });
  assert.match(ar.title, AR);
  assert.match(ar.title, /user@example\.com/);

  // Insertion fixes (adding dir="rtl") have a zero-length edit range.
  const bad = `<html lang="ar"><body><p>مرحبا</p></body></html>`;
  const badFinding = lintHtml(bad)[0];
  assert.equal(badFinding.rule, "page-direction");
  const insert = adapter.quickFixFor(fakeDoc(bad), badFinding, { locale: "en", i18n });
  assert.equal(insert.fix.start, insert.fix.end);
  assert.equal(insert.fix.replacement, ' dir="rtl"');
  assert.deepEqual(insert.range.start, insert.range.end);
  assert.equal(insert.title, 'Bidi Lens: add dir="rtl" to <html>');
});

test("rule config merging and locale resolution follow the documented precedence", () => {
  assert.deepEqual(
    adapter.mergeRuleConfig({ "flipped-range": "off" }, { "unisolated-token": "error" }),
    { "flipped-range": "off", "unisolated-token": "error" }
  );
  assert.deepEqual(
    adapter.mergeRuleConfig(
      { "flipped-range": "off" },
      { "flipped-range": "warning", bogus: "loud", "flipped-number": "nope" }
    ),
    { "flipped-range": "warning" }
  );
  assert.deepEqual(adapter.mergeRuleConfig(null, undefined), {});

  assert.equal(adapter.resolveLocale("ar", "en", "en"), "ar");
  assert.equal(adapter.resolveLocale("en", "ar", "ar"), "en");
  assert.equal(adapter.resolveLocale("auto", "ar-SA", "en"), "en");
  assert.equal(adapter.resolveLocale("auto", "en-US", "ar"), "ar");
  assert.equal(adapter.resolveLocale("auto", "ar", null), "ar");
  assert.equal(adapter.resolveLocale("auto", "en", null), "en");
  assert.equal(adapter.resolveLocale("auto", "fr", null), "en");
  assert.equal(adapter.resolveLocale(undefined, "ar", null), "ar");
});

test("fixSource leaves flipped-range alone under merged rules", () => {
  const source = fixture("rtl-tokens.html");

  const fixed = fixSource(source, ".html", adapter.mergeRuleConfig({}, {}));
  assert.equal(fixed.applied.length, 4);
  assert.deepEqual(fixed.remaining.map((f) => f.rule), ["flipped-range", "flipped-range"]);
  assert.equal(fixed.source.includes('<bdi dir="ltr">10–20</bdi>'), false);
  assert.match(fixed.source, /<bdi dir="ltr">user@example\.com<\/bdi>/);

  const withUnisolatedOff = fixSource(
    source, ".html", adapter.mergeRuleConfig({ "unisolated-token": "off" }, {})
  );
  assert.equal(withUnisolatedOff.applied.length, 1, "only the phone is fixed");
  assert.equal(withUnisolatedOff.remaining.filter((f) => f.rule === "flipped-range").length, 2);
  assert.match(withUnisolatedOff.source, /راسلنا على user@example\.com/);
});

test("notice strings render in both languages", () => {
  assert.match(adapter.fixAllTitle("en", i18n), /^Bidi Lens: Fix all safe issues/);
  assert.match(adapter.fixAllTitle("ar", i18n), AR);
  assert.match(adapter.fixedNotice("en", i18n, 3), /fixed 3/);
  assert.match(adapter.fixedNotice("ar", i18n, 3), /3/);
  assert.match(adapter.noFixesNotice("en", i18n), /no safe fixes/i);
  assert.match(adapter.noFixesNotice("ar", i18n), AR);
  assert.match(adapter.configErrorNotice("en", i18n, "bidi-lens.config.json", "bad"), /bidi-lens\.config\.json/);
  assert.match(adapter.configErrorNotice("ar", i18n, "bidi-lens.config.json", "bad"), AR);
});

test("VS Code manifest, NLS catalogs, and entry points are consistent", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "vscode", "package.json"), "utf8"));
  const en = JSON.parse(fs.readFileSync(path.join(root, "vscode", "package.nls.json"), "utf8"));
  const ar = JSON.parse(fs.readFileSync(path.join(root, "vscode", "package.nls.ar.json"), "utf8"));

  assert.equal(manifest.name, "bidi-lens");
  assert.equal(manifest.publisher, "ha-ni12");
  assert.equal(manifest.main, "./extension.cjs");
  assert.ok(manifest.engines.vscode);
  assert.ok(fs.existsSync(path.join(root, "vscode", "extension.cjs")));
  assert.ok(fs.existsSync(path.join(root, "vscode", "adapter.cjs")));
  assert.ok(fs.existsSync(path.join(root, "vscode", "README.md")));

  const commands = manifest.contributes.commands.map((c) => c.command);
  assert.deepEqual(commands, ["bidiLens.fixAll", "bidiLens.scanWorkspace", "bidiLens.openDocs"]);
  assert.ok(manifest.activationEvents.includes("onCommand:bidiLens.fixAll"));
  assert.ok(manifest.activationEvents.includes("onCommand:bidiLens.applyFix"));
  assert.ok(manifest.activationEvents.includes("onCommand:bidiLens.scanWorkspace"));
  assert.ok(manifest.activationEvents.includes("onCommand:bidiLens.openDocs"));
  for (const lang of ["html", "css", "markdown", "vue", "svelte", "javascriptreact", "typescriptreact"]) {
    assert.ok(manifest.activationEvents.includes("onLanguage:" + lang), "activation for " + lang);
  }

  const props = manifest.contributes.configuration.properties;
  for (const key of ["bidiLens.enable", "bidiLens.language", "bidiLens.useConfigFile", "bidiLens.rules", "bidiLens.fixRanges"]) {
    assert.ok(props[key], "missing setting " + key);
  }

  const refs = new Set();
  for (const match of JSON.stringify(manifest).matchAll(/%([\w.]+)%/g)) refs.add(match[1]);
  assert.ok(refs.size >= 5, "manifest uses NLS placeholders");
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ar).sort(), "NLS catalogs have the same keys");
  for (const key of refs) {
    assert.equal(typeof en[key], "string", "en nls " + key);
    assert.equal(typeof ar[key], "string", "ar nls " + key);
    assert.equal(key === "displayName" || AR.test(ar[key]), true, "ar nls " + key + " is Arabic");
    assert.equal(/\{\w+\}/.test(en[key] + ar[key]), false, "no placeholders in " + key);
  }

  const source = fs.readFileSync(path.join(root, "vscode", "extension.cjs"), "utf8");
  assert.match(source, /registerCommand\("bidiLens\.fixAll"/);
  assert.match(source, /registerCommand\("bidiLens\.applyFix"/);
  assert.match(source, /registerCommand\("bidiLens\.scanWorkspace"/);
  assert.match(source, /registerCommand\("bidiLens\.openDocs"/);
  assert.match(source, /vscode\.env\.openExternal/);
  assert.match(source, /vscode\.helpLabel/);
  assert.match(source, /SourceFixAll\.append\("bidiLens"\)/);
  assert.match(source, /vscode\.workspace\.onDidCloseTextDocument/);
  // Active-editor fixes go through TextEditor.edit so VS Code's HTML
  // auto-closing-tags hook does not mistake them for typed opening tags.
  assert.match(source, /editor\.edit\(\(builder\) => builder\.replace/);
});
