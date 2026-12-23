import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { buildPlayground } from "../scripts/build-playground.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundlePath = path.join(root, "docs", "playground.js");

function loadBundle() {
  const source = fs.readFileSync(bundlePath, "utf8");
  const context = vm.createContext({ console });
  context.globalThis = context;
  vm.runInContext(source, context, { filename: "docs/playground.js" });
  return context;
}

test("docs/playground.js matches the built engine sources", () => {
  assert.equal(fs.readFileSync(bundlePath, "utf8"), buildPlayground());
});

test("playground bundle lints and safely fixes an RTL HTML sample", () => {
  const ctx = loadBundle();
  const api = ctx.BidiLensPlayground;
  const sample = [
    `<p dir="rtl" lang="ar">راسلنا على user@example.com أو زر example.org/?id=42 قبل 1–9.</p>`,
    `<p dir="rtl" lang="ar">اتصل على +90 555 123 4567 الآن.</p>`
  ].join("\n");

  const findings = api.lintHtml(sample);
  assert.deepEqual(Array.from(findings, (f) => f.rule), [
    "unisolated-token", "unisolated-token", "flipped-range", "flipped-number"
  ]);

  const fixed = api.fixHtml(sample);
  assert.equal(fixed.source, [
    `<p dir="rtl" lang="ar">راسلنا على <bdi dir="ltr">user@example.com</bdi> أو زر <bdi dir="ltr">example.org/?id=42</bdi> قبل 1–9.</p>`,
    `<p dir="rtl" lang="ar">اتصل على <bdi dir="ltr">+90 555 123 4567</bdi> الآن.</p>`
  ].join("\n"));
  assert.deepEqual(Array.from(fixed.remaining, (f) => f.rule), ["flipped-range"]);
});

test("playground bundle exposes Arabic-localized findings", () => {
  const ctx = loadBundle();
  const findings = ctx.BidiLensPlayground.lintHtml(`<p dir="rtl" lang="ar">راسلنا على user@example.com الآن.</p>`);
  const localized = ctx.BidiLens.i18n.finding(findings[0], "ar");
  assert.match(localized.message, /user@example\.com/);
  assert.match(localized.message, /[\u0600-\u06FF]/);
  assert.notEqual(localized.message, findings[0].message);
});
