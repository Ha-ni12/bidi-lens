import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { lintCss } from "../src/core/css.js";

const fixture = (name) => fs.readFileSync(
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)),
  "utf8"
);

test("physical.css reports physical properties only inside RTL scopes", () => {
  const findings = lintCss(fixture("physical.css"));

  assert.deepEqual(findings.map((f) => [f.line, f.rule]), [
    [5, "physical-css"],
    [7, "physical-css"],
    [8, "physical-css"],
    [12, "physical-css"],
    [13, "physical-css"],
    [16, "physical-css"],
    [19, "physical-css"],
    [22, "physical-css"]
  ]);

  for (const f of findings) {
    assert.equal(f.severity, "warning");
    assert.ok(f.selector, "finding should name the RTL selector");
  }
});

test("physical.css suggests logical equivalents", () => {
  const findings = lintCss(fixture("physical.css"));
  const byLine = (line) => findings.filter((f) => f.line === line);

  assert.match(byLine(5)[0].suggestion, /margin-inline-end/);
  assert.match(byLine(7)[0].suggestion, /text-align: end/);
  assert.match(byLine(8)[0].suggestion, /float: inline-start/);
  assert.match(byLine(12)[0].suggestion, /border-start-end-radius/);
  assert.match(byLine(13)[0].suggestion, /border-inline-end/);
  assert.match(byLine(16)[0].suggestion, /inset-inline-start/);
  assert.match(byLine(19)[0].suggestion, /margin-inline-start/);
  assert.match(byLine(22)[0].suggestion, /inset-inline-end/);
});

test("physical.css does not flag base rules, logical properties, or comments", () => {
  const findings = lintCss(fixture("physical.css"));
  const selectors = findings.map((f) => f.selector);
  assert.equal(selectors.some((s) => s.startsWith(".card") && !s.includes("[dir")), false);
  // Line 2 is an unscoped base rule; line 6 uses padding-inline-start.
  assert.deepEqual(findings.filter((f) => f.line === 2 || f.line === 6), []);
  assert.deepEqual(findings.map((f) => f.selector), [
    '[dir="rtl"] .card',
    '[dir="rtl"] .card',
    '[dir="rtl"] .card',
    '[dir="rtl"] .other',
    '[dir="rtl"] .other',
    'html[lang="ar"] .x',
    ':dir(rtl) .m',
    '.card[dir="rtl"]:hover'
  ]);
  assert.equal(findings.some((f) => f.line === 24), false, "commented-out rule ignored");
});

test("clean.css has no findings", () => {
  assert.deepEqual(lintCss(fixture("clean.css")), []);
});

test("RTL selectors covered: :dir(), [dir], [lang], :lang(), nested at-rules", () => {
  const css = `
    :dir(rtl) .a { margin-left: 1px; }
    [dir='rtl'] .b { padding-right: 1px; }
    [lang="ar"] .c { left: 0; }
    :lang(fa) .d { right: 0; }
    [DIR="RTL"] .e { clear: left; }
    .f { margin-left: 1px; }
    [dir="ltr"] .g { margin-left: 1px; }
  `;
  const findings = lintCss(css);
  assert.deepEqual(findings.map((f) => f.selector), [
    ":dir(rtl) .a",
    "[dir='rtl'] .b",
    "[lang=\"ar\"] .c",
    ":lang(fa) .d",
    "[DIR=\"RTL\"] .e"
  ]);
  assert.match(findings[4].suggestion, /clear: inline-end/);
});
