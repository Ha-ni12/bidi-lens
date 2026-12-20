import test from "node:test";
import assert from "node:assert/strict";

import { lintHtml } from "../src/core/html.js";
import { lintCss } from "../src/core/css.js";
import { lintMarkdown } from "../src/core/markdown.js";
import { lintJsx } from "../src/core/jsx.js";
import { lintTrojan } from "../src/core/trojan.js";
import { fixSource } from "../src/core/fix.js";

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const PIECES = [
  "<p>", "</p>", '<div dir="rtl">', "</div>", "<style>", "</style>",
  'margin-left: 1px;', '[dir="rtl"] .x {', "}", "<!-- bidi-lens-disable -->",
  "<!-- bidi-lens-enable -->", "<!-- bidi-lens-disable-next-line -->",
  "user@example.com", "راسلنا على ", "+90 555 123 4567", "1–9", "1-9",
  "\u2066", "\u2069", "\u202E", "\u202C", "`code`", "```", "\n",
  "https://example.org/x", '<bdi dir="ltr">', "</bdi>", '"string"',
  "// comment\n", '<Card title="x">', "{expr}", "&amp;", "&#x2066;",
  "<script>var x = 1;</script>", "<!--", "-->", "<", ">", "\"", "'"
];

function makeSource(next) {
  const count = 8 + Math.floor(next() * 28);
  let out = "";
  for (let i = 0; i < count; i++) out += PIECES[Math.floor(next() * PIECES.length)];
  return out;
}

function assertPositions(findings, source, label) {
  const lines = source.split("\n");
  for (const finding of findings) {
    assert.ok(Number.isInteger(finding.line) && finding.line >= 1, label + ": line");
    assert.ok(finding.line <= lines.length, label + ": line in range " + finding.line + "/" + lines.length);
    const lineText = lines[finding.line - 1].replace(/\r$/, "");
    assert.ok(finding.column >= 1 && finding.column <= lineText.length + 1, label + ": column");
    assert.ok(finding.endColumn >= finding.column, label + ": endColumn");
    assert.equal(typeof finding.message, "string");
  }
}

test("random inputs never throw and always produce valid positions", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const next = rng(seed);
    const source = makeSource(next);

    const html = lintHtml(source);
    assertPositions(html, source, "html seed " + seed);
    lintHtml(source, { fixRanges: true, sfc: true });

    const css = lintCss(source);
    assertPositions(css, source, "css seed " + seed);

    const md = lintMarkdown(source);
    assertPositions(md, source, "markdown seed " + seed);

    const jsx = lintJsx(source);
    assertPositions(jsx, source, "jsx seed " + seed);

    const trojan = lintTrojan(source);
    assertPositions(trojan, source, "trojan seed " + seed);

    for (const ext of [".html", ".css", ".md", ".tsx"]) {
      const fixed = fixSource(source, ext);
      assert.equal(typeof fixed.source, "string");
      assertPositions(fixed.remaining, fixed.source, "fixed " + ext + " seed " + seed);
      // Fixing an already-fixed source must be a no-op.
      const again = fixSource(fixed.source, ext);
      assert.equal(again.applied.length, 0, "idempotent " + ext + " seed " + seed);
      assert.equal(again.source, fixed.source, "idempotent source " + ext + " seed " + seed);
    }
  }
});

test("deeply malformed nesting stays bounded", () => {
  const source = '<div dir="rtl">'.repeat(300) + "راسلنا على user@example.com" + "</div>".repeat(50);
  const findings = lintHtml(source);
  assertPositions(findings, source, "deep nesting");
  assert.ok(findings.some((f) => f.token === "user@example.com"));
  const fixed = fixSource(source, ".html");
  assert.equal(typeof fixed.source, "string");
});
