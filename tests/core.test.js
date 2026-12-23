import test from "node:test";
import assert from "node:assert/strict";

import { BidiLens } from "../src/core/browser.js";

const { chars, tokens, controls, rules } = BidiLens;

test("isRTLScriptLang recognizes RTL languages and subtags", () => {
  for (const lang of ["ar", "ar-SA", "fa", "ur", "ps", "sd", "ckb", "yi", "dv"]) {
    assert.equal(chars.isRTLScriptLang(lang), true, lang);
  }
  for (const lang of ["en", "en-US", "fr", "tr", "ku", "de", "es", "", null, undefined]) {
    assert.equal(chars.isRTLScriptLang(lang), false, String(lang));
  }
});

test("firstStrongDir resolves dir=auto semantics", () => {
  assert.equal(chars.firstStrongDir("مرحبا Hello"), "rtl");
  assert.equal(chars.firstStrongDir("Hello مرحبا"), "ltr");
  assert.equal(chars.firstStrongDir("123 - hello مرحبا"), "ltr");
  assert.equal(chars.firstStrongDir("123 - 456"), null);
  assert.equal(chars.firstStrongDir(""), null);
});

test("counts ignores digits and punctuation", () => {
  const c = chars.counts("مرحبا 123 Hello!");
  assert.deepEqual(c, { rtl: 5, ltr: 5 });
});

test("counts counts only letters across scripts and non-BMP code points", () => {
  // Arabic-Indic digits and harakat are in the RTL blocks but are not letters.
  assert.deepEqual(chars.counts("مَرْحَبًا ١٢٣ 12"), { rtl: 5, ltr: 0 });
  // Latin extended, Greek and Cyrillic letters count as LTR letters.
  assert.deepEqual(chars.counts("café Ελληνικά Привет"), { rtl: 0, ltr: 18 });
  // Adlam is a supplementary-plane RTL script: surrogate pairs count once.
  assert.deepEqual(chars.counts("\u{1E900}\u{1E901}\u{1E922} 123"), { rtl: 3, ltr: 0 });
  assert.deepEqual(chars.counts("שלום world"), { rtl: 4, ltr: 5 });
});

test("evaluateBlock accepts precomputed counts", () => {
  const text = "هذه فقرة عربية كاملة";
  const counts = chars.counts(text);
  assert.deepEqual(
    rules.evaluateBlock({ text, dir: "ltr", counts }).map((f) => f.rule),
    ["rtl-block-ltr"]
  );
  assert.deepEqual(
    rules.evaluateBlock({ text, dir: "ltr", counts: { rtl: 0, ltr: 10 } }),
    [],
    "an LTR-majority precomputed count suppresses the finding"
  );
});

test("findTokens detects emails, URLs, domains, ranges, phones, groups", () => {
  const types = (text) => tokens.findTokens(text).map((t) => [t.type, t.value]);

  assert.deepEqual(types("user@example.com"), [["email", "user@example.com"]]);
  assert.deepEqual(types("https://example.org/pricing"), [["url", "https://example.org/pricing"]]);
  assert.deepEqual(types("www.example.org/path"), [["url", "www.example.org/path"]]);
  assert.deepEqual(types("example.org"), [["domain", "example.org"]]);
  assert.deepEqual(types("(example.org)."), [["domain", "example.org"]]);

  // File names must not be mistaken for domains.
  assert.deepEqual(types("styles.css main.js index.html app.py"), []);

  assert.deepEqual(types("1–9"), [["range", "1–9"]]);
  assert.deepEqual(types("10 — 20"), [["range", "10 — 20"]]);
  assert.deepEqual(types("3 - 5"), [["range", "3 - 5"]]);
  assert.deepEqual(types("1…9"), [["range", "1…9"]]);
  assert.deepEqual(types("1-9"), [], "an ASCII hyphen joins the digits and does not flip");

  assert.deepEqual(types("+90 555 123 4567"), [["phone", "+90 555 123 4567"]]);
  assert.deepEqual(types("123 456 789"), [["number", "123 456 789"]]);
  assert.deepEqual(types("555 123 4567"), [["number", "555 123 4567"]]);
  // Too few digits to be a suspicious group.
  assert.deepEqual(types("12 34"), []);
  // A space inside a date/time expression is not a phone-like group.
  assert.deepEqual(types("05/03/2011 02:03GMT"), []);
  assert.deepEqual(types("نشر في 05/03/2011 02:03GMT"), []);
  assert.deepEqual(types("2011 02:03"), []);
  assert.deepEqual(types("2011 02-03"), []);
});

test("findTokens does not report the same span twice", () => {
  const found = tokens.findTokens("زيارة https://example.org/pricing الآن");
  assert.deepEqual(found.map((t) => t.type), ["url"]);
  const email = tokens.findTokens("mail me at user@example.com");
  assert.equal(email.filter((t) => t.start === email[0].start).length, 1);
});

test("findIsolatedRanges marks paired LRI/PDI and LRE/PDF spans", () => {
  const text = "a\u2066user@example.com\u2069 b \u20671–9\u2069";
  const ranges = tokens.findIsolatedRanges(text);
  assert.equal(ranges.length, 2);
  const found = tokens.findTokens(text);
  for (const t of found) {
    assert.equal(tokens.isIsolated(t, ranges), true, t.value);
  }
});

test("unclosed isolate leaves the token outside an isolated range", () => {
  const text = "\u2066user@example.com";
  assert.deepEqual(tokens.findIsolatedRanges(text), []);
});

test("checkControls reports unclosed, unmatched and overrides", () => {
  const unclosed = controls.checkControls("\u2066text");
  assert.deepEqual(unclosed.map((c) => [c.kind, c.control]), [["unclosed", "LRI"]]);

  const unmatched = controls.checkControls("text\u2069");
  assert.deepEqual(unmatched.map((c) => [c.kind, c.control]), [["unmatched-close", "PDI"]]);

  const override = controls.checkControls("\u202Etext\u202C");
  assert.deepEqual(override.map((c) => [c.kind, c.control]), [["override", "RLO"]]);

  const balanced = controls.checkControls("\u2066ok\u2069 \u202Bok\u202C");
  assert.deepEqual(balanced, []);
});

test("evaluateTextSurface finds tokens only against RTL text", () => {
  const rtl = (text, extra = {}) =>
    rules.evaluateTextSurface({ text, dir: "rtl", ...extra }).map((f) => f.rule);

  assert.deepEqual(rtl("راسلنا user@example.com"), ["unisolated-token"]);
  assert.deepEqual(rtl("المدة 1–9 دقائق"), ["flipped-range"]);
  assert.deepEqual(rtl("الهاتف +90 555 123 4567"), ["flipped-number"]);

  // A token alone has nothing to reorder against.
  assert.deepEqual(rtl("user@example.com"), []);
  assert.deepEqual(rtl("user@example.com", { blockHasRTL: true }), ["unisolated-token"]);

  // LTR direction: no token or range findings.
  const ltr = rules.evaluateTextSurface({ text: "user@example.com 1–9", dir: "ltr" });
  assert.deepEqual(ltr, []);

  // Isolated with LRI/PDI.
  assert.deepEqual(rtl("راسلنا \u2066user@example.com\u2069 الآن"), []);
});

test("evaluateTextSurface checks numbers and ranges that flip from paragraph direction alone", () => {
  const rulesOf = (text, extra = {}) =>
    rules.evaluateTextSurface({ text, dir: "rtl", ...extra }).map((f) => f.rule);

  // Measured in Chromium: with no RTL character in the text or its block,
  // an RTL paragraph still reorders space-separated digit groups, phones
  // with a leading + and neutral-dash ranges.
  assert.deepEqual(rulesOf("444 22 28"), ["flipped-number"]);
  assert.deepEqual(rulesOf("+90 555 123 4567"), ["flipped-number"]);
  assert.deepEqual(rulesOf("1–9"), ["flipped-range"]);
  assert.deepEqual(rulesOf("(2020–2024)", { blockHasRTL: false }), ["flipped-range"]);

  // An ASCII hyphen joins the digits into one LTR run, so it stays clean.
  assert.deepEqual(rulesOf("2026-2027"), []);
  // Lone LTR-script tokens are a single LTR run and still need RTL context.
  assert.deepEqual(rulesOf("user@example.com"), []);
  assert.deepEqual(rulesOf("https://example.org/pricing"), []);
  assert.deepEqual(rulesOf("user@example.com", { blockHasRTL: true }), ["unisolated-token"]);
  // An explicit LTR surface, an isolate and an explicit dir="ltr" block never report.
  assert.deepEqual(rules.evaluateTextSurface({ text: "444 22 28", dir: "ltr" }), []);
  assert.deepEqual(rulesOf("\u2066444 22 28\u2069"), []);
});

test("evaluateTextSurface skips digit tokens that follow Latin text (W7)", () => {
  // Measured in Chromium inside an RTL paragraph: these render LTR already.
  const rtl = (text) =>
    rules.evaluateTextSurface({ text, dir: "rtl" }).map((f) => f.rule);

  assert.deepEqual(rtl("Tel. +90 555 123 4567"), []);
  assert.deepEqual(rtl("Tel. 555 123 4567"), []);
  assert.deepEqual(rtl("Bateson, 2003, pp. 96–103 and more"), []);
  assert.deepEqual(rtl("The years 2020–2024 were"), []);

  // Arabic-led versions do flip and stay reported.
  assert.deepEqual(rtl("اتصل +90 555 123 4567"), ["flipped-number"]);
  assert.deepEqual(rtl("اتصل 555 123 4567"), ["flipped-number"]);
  assert.deepEqual(rtl("صفحات 96–103 هنا"), ["flipped-range"]);
  assert.deepEqual(rtl("الأعوام 2020–2024 كانت"), ["flipped-range"]);

  // A range with no earlier strong character takes the paragraph direction
  // (blockHasRTL stands in for the Arabic siblings that make it RTL text).
  assert.deepEqual(
    rules.evaluateTextSurface({ text: "(2020–2024)", dir: "rtl", blockHasRTL: true }).map((f) => f.rule),
    ["flipped-range"]
  );

  // A Latin word earlier in the sentence does not protect a token that comes
  // after RTL text again.
  assert.deepEqual(rtl("Report كلمة 96–103"), ["flipped-range"]);
});

test("evaluateTextSurface still checks controls in any direction", () => {
  const found = rules.evaluateTextSurface({ text: "\u202Eabc", dir: "ltr" });
  assert.deepEqual(found.map((f) => [f.rule, f.severity]), [
    ["bidi-override", "warning"],
    ["bidi-controls", "error"]
  ]);
});

test("evaluateBlock reports inherited LTR on RTL-majority blocks", () => {
  const block = (surface) => rules.evaluateBlock(surface).map((f) => f.rule);

  assert.deepEqual(block({ text: "هذه فقرة عربية كاملة", dir: "ltr" }), ["rtl-block-ltr"]);
  assert.deepEqual(block({ text: "هذه فقرة عربية كاملة", dir: "rtl" }), []);
  assert.deepEqual(block({ text: "هذه فقرة عربية كاملة", dir: "ltr", explicitAncestor: true }), []);
  assert.deepEqual(block({ text: "هذه فقرة عربية كاملة", dir: "ltr", kind: "code" }), []);
  assert.deepEqual(block({ text: "Hello world مرحبا", dir: "ltr" }), [], "LTR-majority is fine");
  assert.deepEqual(block({ text: "مرح", dir: "ltr" }), [], "too short to be a block");
  assert.deepEqual(block({ text: "العربية", dir: "ltr" }), [], "a lone label is not prose");
  assert.deepEqual(
    block({ text: "المستندات الرسمية", dir: "ltr" }),
    ["rtl-block-ltr"],
    "two RTL words are prose"
  );
});
