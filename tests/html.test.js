import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { lintHtml, decodeEntities } from "../src/core/html.js";

const fixture = (name) => fs.readFileSync(
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)),
  "utf8"
);

const rulesOf = (findings) => findings.map((f) => f.rule);

test("bad-page.html reports a missing page direction as an error", () => {
  const findings = lintHtml(fixture("bad-page.html"));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "page-direction");
  assert.equal(findings[0].severity, "error");
  assert.equal(findings[0].line, 2);
  // The page-level error is the root cause; token noise is suppressed.
  assert.equal(findings[0].suggestion, "Set dir=\"rtl\" on <html>.");
});

test("rtl-tokens.html reports every unisolated token exactly once", () => {
  const findings = lintHtml(fixture("rtl-tokens.html"));
  assert.deepEqual(rulesOf(findings), [
    "flipped-range",
    "flipped-range",
    "unisolated-token",
    "flipped-number",
    "unisolated-token",
    "unisolated-token"
  ]);
  assert.deepEqual(findings.map((f) => f.token), [
    "1–9",
    "10–20",
    "user@example.com",
    "+90 555 123 4567",
    "https://example.org/pricing",
    "example.org"
  ]);
  for (const f of findings) {
    assert.equal(f.severity, "warning");
    assert.equal(f.line <= 6, true, "nothing from the isolated line 7");
  }
});

test("clean.html has no findings", () => {
  assert.deepEqual(lintHtml(fixture("clean.html")), []);
});

test("surfaces.html scans visual text and attributes, skips non-visible text", () => {
  const findings = lintHtml(fixture("surfaces.html"));
  assert.deepEqual(findings.map((f) => [f.line, f.rule]), [
    [5, "unisolated-token"],
    [6, "unisolated-token"],
    [7, "unisolated-token"],
    [8, "flipped-range"]
  ]);
  const lines = new Set(findings.map((f) => f.line));
  // aria-label is not rendered text; script/style/hidden are not rendered.
  // The LRI/PDI-isolated address and the LTR <code> are correct.
  for (const line of [9, 10, 11, 12, 13, 14]) {
    assert.equal(lines.has(line), false, `line ${line} must stay clean`);
  }
});

test("directions.html applies dir=auto and respects explicit direction", () => {
  const findings = lintHtml(fixture("directions.html"));
  assert.deepEqual(findings.map((f) => [f.line, f.rule]), [
    [5, "rtl-block-ltr"],
    [12, "invalid-dir"]
  ]);
  // dir=auto with Arabic first resolves to rtl, so no block warning.
  // dir=auto with English first resolves to ltr, a deliberate choice.
  // dir="ltr" on the block and <pre> are deliberate.
});

test("controls.html reports control errors and the spaced range only", () => {
  const findings = lintHtml(fixture("controls.html"));
  assert.deepEqual(findings.map((f) => [f.line, f.rule, f.severity]), [
    [5, "bidi-controls", "error"],
    [6, "bidi-controls", "error"],
    [7, "bidi-override", "warning"],
    [9, "flipped-range", "warning"],
    [10, "flipped-number", "warning"]
  ]);
  assert.match(findings[0].message, /Unclosed LRI/);
  assert.match(findings[1].message, /PDI without a matching opening control/);
  // 3-5 on line 8 is safe (ASCII hyphen) and must not be reported.
  assert.equal(findings.some((f) => f.token === "3-5"), false);
});

test("dir=auto on a paragraph resolves from its first strong character", () => {
  const rtlFirst = lintHtml(
    `<html lang="en"><body><p dir="auto">مرحبا user@example.com</p></body></html>`
  );
  assert.deepEqual(rtlFirst.map((f) => f.rule), ["unisolated-token"]);

  const ltrFirst = lintHtml(
    `<html lang="en"><body><p dir="auto">Hello user@example.com مرحبا</p></body></html>`
  );
  assert.deepEqual(ltrFirst, []);
});

test("the terminal pattern from the portfolio stays clean", () => {
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<body>
  <div class="term" lang="en" dir="ltr">
    <div class="term-out">software engineer (AI, web, security)</div>
    <div class="term-out">email: hani12122001@gmail.com 1–9</div>
  </div>
  <p>للتحدث معي عبر <a href="mailto:hani12122001@gmail.com"><span dir="ltr">hani12122001@gmail.com</span></a>.</p>
</body>
</html>`;
  assert.deepEqual(lintHtml(html), []);
});

test("a container is not judged by children that set their own dir", () => {
  const html = `<!doctype html>
<html lang="en">
<body>
  <div class="actions">
    <a href="/">Back to the portfolio</a>
    <a href="/ar/" lang="ar" dir="rtl">العودة إلى النسخة العربية</a>
  </div>
</body>
</html>`;
  assert.deepEqual(lintHtml(html), []);
});

test("lone numbers and ranges follow the paragraph direction without RTL siblings", () => {
  const findings = lintHtml(fixture("rtl-lone-numbers.html"));
  assert.deepEqual(findings.map((f) => [f.line, f.rule, f.token]), [
    [5, "flipped-number", "444 22 28"],
    [6, "flipped-number", "444 22 28"],
    [7, "flipped-number", "444 22 28"],
    [8, "flipped-number", "+90 555 123 4567"],
    [9, "flipped-range", "1–9"],
    [10, "flipped-number", "2026-2027"]
  ]);
  // The short ASCII range 1–9 stays report-only; the lone domain, the
  // <bdi dir="ltr"> and the dir="ltr" block on lines 11–13 stay clean.
  assert.equal(findings.every((f) => f.line <= 10), true);
});

test("digit tokens led by Latin text or inside a date/time are not flagged", () => {
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<body>
  <p>Bateson, 2003, pp. 96–103 and more.</p>
  <p>Tel. +90 555 123 4567</p>
  <p>نشر في 05/03/2011 02:03GMT</p>
  <p>صفحات 96–103 هنا.</p>
  <p>اتصل +90 555 123 4567.</p>
</body>
</html>`;
  const findings = lintHtml(html);
  assert.deepEqual(findings.map((f) => [f.rule, f.token]), [
    ["flipped-range", "96–103"],
    ["flipped-number", "+90 555 123 4567"]
  ]);
});

test("columns point at the raw source even after entities", () => {
  const source = `<html lang="ar" dir="rtl"><body>\n<p>راسلنا &amp; user@example.com</p>\n</body></html>`;
  const findings = lintHtml(source);
  assert.equal(findings.length, 1);
  const f = findings[0];
  assert.equal(f.token, "user@example.com");
  assert.equal(f.column, 17);
  assert.equal(f.text.slice(f.column - 1, f.column - 1 + f.token.length), f.token);
});

test("decodeEntities handles named, decimal and hex references", () => {
  assert.equal(decodeEntities("&amp; &lt; &gt; &quot; &apos; &nbsp;"), "& < > \" ' \u00a0");
  assert.equal(decodeEntities("&#x2066;x&#x2069; &#8211; &ndash;"), "\u2066x\u2069 – –");
  assert.equal(decodeEntities("&unknown; &#xZZ;"), "&unknown; &#xZZ;");
});
