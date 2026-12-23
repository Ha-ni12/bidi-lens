import test from "node:test";
import assert from "node:assert/strict";

import { BidiLens } from "../src/core/browser.js";

const i18n = BidiLens.i18n;
const AR = /[\u0600-\u06FF]/;

test("locale helpers normalize unknown values to English", () => {
  assert.equal(i18n.normalize("ar"), "ar");
  assert.equal(i18n.normalize("en"), "en");
  assert.equal(i18n.normalize("fr"), "en");
  assert.equal(i18n.normalize(undefined), "en");
  assert.equal(i18n.isRTL("ar"), true);
  assert.equal(i18n.isRTL("en"), false);
});

test("Arabic counts follow Arabic plural rules", () => {
  assert.equal(i18n.count("ar", "error", 0), "لا أخطاء");
  assert.equal(i18n.count("ar", "error", 1), "خطأ واحد");
  assert.equal(i18n.count("ar", "error", 2), "خطآن");
  assert.equal(i18n.count("ar", "error", 3), "3 أخطاء");
  assert.equal(i18n.count("ar", "error", 10), "10 أخطاء");
  assert.equal(i18n.count("ar", "error", 11), "11 خطأً");
  assert.equal(i18n.count("ar", "error", 103), "103 أخطاء");
  assert.equal(i18n.count("ar", "file", 1), "ملف واحد");
  assert.equal(i18n.count("ar", "file", 4), "4 ملفات");

  assert.equal(i18n.count("en", "error", 0), "0 errors");
  assert.equal(i18n.count("en", "error", 1), "1 error");
  assert.equal(i18n.count("en", "error", 2), "2 errors");
});

test("every finding rule renders in Arabic with no leftover placeholders", () => {
  const samples = [
    { rule: "page-direction", lang: "ar", dirDetail: "missing", message: "m", suggestion: "s" },
    { rule: "page-direction", lang: "fa", dirDetail: "ltr", message: "m", suggestion: "s" },
    { rule: "rtl-block-ltr", message: "m", suggestion: "s" },
    { rule: "unisolated-token", token: "user@example.com", message: "m", suggestion: "s" },
    { rule: "flipped-range", token: "1–9", message: "m", suggestion: "s" },
    { rule: "flipped-number", token: "+90 555 123 4567", message: "m", suggestion: "s" },
    { rule: "bidi-controls", control: "LRI", controlKind: "unclosed", message: "m", suggestion: "s" },
    { rule: "bidi-controls", control: "RLE", controlKind: "unclosed", message: "m", suggestion: "s" },
    { rule: "bidi-controls", control: "PDI", controlKind: "unmatched-close", message: "m", suggestion: "s" },
    { rule: "bidi-override", control: "RLO", message: "m", suggestion: "s" },
    { rule: "invalid-dir", dirValue: "sideways", message: "m", suggestion: "s" },
    { rule: "invalid-dir", dirValue: null, message: "m", suggestion: "s" },
    { rule: "physical-css", cssProp: "margin-left", cssValue: null, cssLogical: "margin-inline-end", message: "m", suggestion: "s" },
    { rule: "physical-css", cssProp: "text-align", cssValue: "left", cssLogical: "end", message: "m", suggestion: "s" },
    { rule: "rtl-text-align", message: "m", suggestion: "s" }
  ];

  for (const sample of samples) {
    const en = i18n.finding(sample, "en");
    assert.equal(en.message, "m", "English returns the engine message");
    assert.equal(en.suggestion, "s");

    const ar = i18n.finding(sample, "ar");
    assert.match(ar.message, AR, `${sample.rule} message is Arabic`);
    assert.match(ar.suggestion, AR, `${sample.rule} suggestion is Arabic`);
    assert.equal(/\{\w+\}/.test(ar.message + ar.suggestion), false, `${sample.rule} has no leftover placeholder`);
  }

  // Spot-check that parameters are interpolated, not dropped.
  assert.match(i18n.finding(samples[0], "ar").message, /«ar»/);
  assert.match(i18n.finding(samples[3], "ar").suggestion, /user@example\.com/);
  assert.match(i18n.finding(samples[4], "ar").message, /1–9/);
  assert.match(i18n.finding(samples[6], "ar").suggestion, /PDI \(U\+2069\)/);
  assert.match(i18n.finding(samples[7], "ar").suggestion, /PDF \(U\+202C\)/);
  assert.match(i18n.finding(samples[12], "ar").suggestion, /margin-inline-end/);
  assert.match(i18n.finding(samples[13], "ar").suggestion, /text-align: end/);
  assert.match(i18n.finding(samples[13], "ar").message, /text-align: left/);
});

test("unknown rules fall back to the engine strings", () => {
  const sample = { rule: "something-new", message: "engine message", suggestion: "engine suggestion" };
  assert.deepEqual(i18n.finding(sample, "ar"), {
    message: "engine message",
    suggestion: "engine suggestion"
  });
});

test("fix descriptions render in Arabic", () => {
  const fixes = [
    { i18n: { key: "wrap-bdi", params: { token: "1–9" } }, description: "wrap 1–9 in <bdi dir=\"ltr\">" },
    { i18n: { key: "isolate-attr", params: { token: "x.com" } }, description: "isolate x.com with U+2066/U+2069" },
    { i18n: { key: "close-control", params: { control: "LRI" } }, description: "close LRI at the end of the text" },
    { i18n: { key: "remove-control", params: { control: "PDI" } }, description: "remove stray PDI" },
    { i18n: { key: "add-dir", params: { tag: "p" } }, description: "add dir=\"rtl\" to <p>" },
    { i18n: { key: "remove-empty-dir" }, description: "remove the empty dir attribute" },
    { i18n: { key: "remove-invalid-dir", params: { value: "sideways" } }, description: "remove invalid dir=\"sideways\"" },
    { i18n: { key: "css-replace", params: { from: "margin-left", to: "margin-inline-end" } }, description: "replace `margin-left` with `margin-inline-end`" }
  ];

  for (const fix of fixes) {
    assert.equal(i18n.fix(fix, "en"), fix.description);
    const ar = i18n.fix(fix, "ar");
    assert.match(ar, AR, fix.i18n.key);
    assert.equal(/\{\w+\}/.test(ar), false, `${fix.i18n.key} has no leftover placeholder`);
  }
  assert.match(i18n.fix(fixes[0], "ar"), /1–9/);
  assert.match(i18n.fix(fixes[4], "ar"), /<p>/);
  assert.match(i18n.fix(fixes[7], "ar"), /margin-inline-end/);
});

test("UI and CLI strings exist in both languages", () => {
  const keys = [
    "scan", "scanning", "checkingTab", "thisTab", "emptyInitial", "clean", "scanFailed",
    "copy", "copied", "fixButton", "fixWarningsButton", "fixErrorsButton", "fixing", "fixDone", "fixRemaining", "fixCompare",
    "fixViewBefore", "fixViewFailed", "fixNone", "fixFailed", "before", "after", "compareLabel",
    "siteLabel", "siteModeLabel", "modeOff", "modeAuto", "modeRtl",
    "autoDefaultLabel", "autoDefaultTitle", "autoOnHint", "autoOffHint", "rtlOnHint",
    "autoDefaultOnHint", "autoDefaultOffHint", "autoDenied",
    "autoFailed", "hintInitial", "hintFindings", "clickToScroll", "fixPrefix",
    "sev.error", "sev.warning", "langSwitch", "helpLabel", "helpTooltip",
    "err.offLimits", "err.noTab", "err.clipboard",
    "cli.fixLabel", "cli.atLabel", "cli.headingFixesApplied", "cli.headingFixesAvailable",
    "cli.headingFindings", "cli.clean", "cli.cleanFixed", "cli.cleanAvailable",
    "cli.scanned", "cli.inFiles", "cli.extraFixed", "cli.extraAvailable",
    "vscode.fixAll", "vscode.fixed", "vscode.noFixes", "vscode.configError", "vscode.workspaceScanned",
    "vscode.statusClean", "vscode.statusCount", "vscode.statusTooltip",
    "vscode.helpLabel", "vscode.helpTooltip"
  ];
  const params = {
    n: 1, fixed: "1 issue", remaining: "1 finding", files: "1 file", findings: "2 findings",
    file: "bidi-lens.config.json", message: "bad JSON"
  };
  for (const key of keys) {
    const en = i18n.t("en", key, params);
    const ar = i18n.t("ar", key, { ...params, files: "ملف واحد" });
    assert.notEqual(en, key, `en ${key}`);
    assert.notEqual(ar, key, `ar ${key}`);
    assert.match(ar, AR, `ar ${key} is Arabic`);
    assert.equal(/\{\w+\}/.test(ar), false, `ar ${key} has no leftover placeholder`);
    assert.equal(/\{\w+\}/.test(en), false, `en ${key} has no leftover placeholder`);
  }
});
