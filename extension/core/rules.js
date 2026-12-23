/* Bidi Lens — rule engine.
 *
 * Pure functions over "surfaces": a piece of text, the direction it is
 * rendered in, and a little context. The CLI feeds text nodes from its HTML
 * parser; the extension feeds text nodes from the live DOM. Both get the same
 * findings, so a rule only has to be written once.
 */
(function (global) {
  "use strict";

  var NS = (global.BidiLens = global.BidiLens || {});
  var tokens = NS.tokens;
  var controls = NS.controls;
  var chars = NS.chars;

  var RULE_META = {
    "page-direction": { severity: "error", label: "Page direction" },
    "rtl-block-ltr": { severity: "warning", label: "RTL block in LTR context" },
    "unisolated-token": { severity: "warning", label: "Unisolated LTR token" },
    "flipped-range": { severity: "warning", label: "Range follows paragraph direction" },
    "flipped-number": { severity: "warning", label: "Number sequence can flip" },
    "bidi-controls": { severity: "error", label: "Unbalanced bidi controls" },
    "bidi-override": { severity: "warning", label: "Bidi override control" },
    "invalid-dir": { severity: "warning", label: "Invalid dir value" },
    "physical-css": { severity: "warning", label: "Physical property in RTL scope" },
    "rtl-text-align": { severity: "warning", label: "Left-aligned RTL text" }
  };

  function make(rule, index, length, message, suggestion, tokenValue, extra) {
    var meta = RULE_META[rule] || { severity: "warning", label: rule };
    var finding = {
      rule: rule,
      severity: meta.severity,
      message: message,
      suggestion: suggestion,
      index: index,
      length: length,
      token: tokenValue || null
    };
    if (extra) {
      for (var key in extra) finding[key] = extra[key];
    }
    return finding;
  }

  function closeFor(control) {
    return control === "LRE" || control === "RLE" || control === "LRO" || control === "RLO"
      ? "PDF (U+202C)"
      : "PDI (U+2069)";
  }

  // UAX #9 rule W7: digits that follow Latin text in the same surface join
  // that LTR run, so ranges, phone numbers and digit groups there already
  // render left-to-right. Verified in Chromium inside an RTL paragraph:
  // "Tel. +90 555 123 4567" and "pp. 96–103" do not flip; the Arabic-led
  // versions do. Returns false when there is no earlier strong character,
  // because then the paragraph direction applies and the token can flip.
  function priorStrongIsLTR(text, index) {
    var before = Array.from(text.slice(0, index));
    for (var i = before.length - 1; i >= 0; i--) {
      var ch = before[i];
      if (!chars.LETTER_RE.test(ch)) continue;
      return !chars.hasRTL(ch);
    }
    return false;
  }

  function evaluateTextSurface(surface) {
    var text = surface.text || "";
    if (!text) return [];
    var out = [];

    // Bidi controls are checked everywhere: hidden reordering is a security
    // issue as much as a layout issue.
    var controlIssues = controls.checkControls(text);
    for (var c = 0; c < controlIssues.length; c++) {
      var issue = controlIssues[c];
      if (issue.kind === "override") {
        out.push(make(
          "bidi-override",
          issue.index,
          1,
          "A " + issue.control + " override can visually reorder text without changing the characters.",
          "Remove the override unless it is required. Use <bdi> or dir=\"rtl\" / dir=\"ltr\" instead.",
          null,
          { control: issue.control, controlKind: "override" }
        ));
      } else if (issue.kind === "unclosed") {
        out.push(make(
          "bidi-controls",
          issue.index,
          1,
          "Unclosed " + issue.control + ": the control never ends, so text after it can be reordered.",
          "Close it with " + closeFor(issue.control) + ".",
          null,
          { control: issue.control, controlKind: "unclosed" }
        ));
      } else {
        out.push(make(
          "bidi-controls",
          issue.index,
          1,
          issue.control + " without a matching opening control.",
          "Remove it, or add the matching opener before the intended span.",
          null,
          { control: issue.control, controlKind: "unmatched-close" }
        ));
      }
    }

    // Tokens only matter when they run against RTL text. A token in a block
    // with Arabic siblings does, even when the token is its own text node.
    // Number groups and neutral-dash ranges are ordered by the paragraph
    // direction on their own, so a phone-only block inside an RTL page still
    // flips ("444 22 28" -> "28 22 444") without any RTL character next to
    // it. Lone email/URL/domain tokens are a single LTR run and stay skipped
    // without RTL context.
    var hasRtlContext = chars.hasRTL(text) || surface.blockHasRTL;
    if (surface.dir === "rtl") {
      var isolated = tokens.findIsolatedRanges(text);
      var found = tokens.findTokens(text);
      for (var i = 0; i < found.length; i++) {
        var t = found[i];
        if (!hasRtlContext && (t.type === "email" || t.type === "url" || t.type === "domain")) {
          continue;
        }
        if (tokens.isIsolated(t, isolated)) continue;
        if ((t.type === "range" || t.type === "number" || t.type === "phone") &&
            priorStrongIsLTR(text, t.start)) {
          continue;
        }

        if (t.type === "range") {
          out.push(make(
            "flipped-range",
            t.start,
            t.value.length,
            "The range \u201c" + t.value + "\u201d uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.",
            "If you want left-to-right order, wrap it in <bdi dir=\"ltr\">" + t.value + "</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.",
            t.value
          ));
        } else if (t.type === "email" || t.type === "url" || t.type === "domain") {
          out.push(make(
            "unisolated-token",
            t.start,
            t.value.length,
            "\u201c" + t.value + "\u201d is an LTR token inside RTL text; punctuation and line breaks can reorder it.",
            "Wrap it in <bdi dir=\"ltr\">" + t.value + "</bdi>, or put U+2066 before it and U+2069 after it.",
            t.value
          ));
        } else {
          out.push(make(
            "flipped-number",
            t.start,
            t.value.length,
            "\u201c" + t.value + "\u201d can display with its groups or leading + reversed in RTL text.",
            "Wrap it in <bdi dir=\"ltr\">" + t.value + "</bdi>, or put U+2066 before it and U+2069 after it.",
            t.value
          ));
        }
      }
    }

    return out;
  }

  // A block is a run of text that a reader sees as one paragraph-ish unit.
  // Only missing direction is reported here: an explicit dir="ltr" is the
  // author's decision (code blocks, terminals, quoted English).
  function evaluateBlock(surface) {
    if (!surface || surface.kind === "code") return [];
    var text = (surface.text || "").trim();
    if (text.length < 4) return [];
    if (surface.explicitAncestor) return [];

    var c = surface.counts || chars.counts(text);
    var total = c.rtl + c.ltr;
    if (c.rtl < 4 || !total || c.rtl / total < 0.5) return [];
    if (surface.dir !== "ltr") return [];

    // A block rule is about prose, not a lone label like a language switcher.
    // Require at least two RTL words, or one long RTL run.
    if (c.rtl < 12) {
      var parts = text.split(/\s+/);
      var rtlWords = 0;
      for (var p = 0; p < parts.length; p++) {
        if (chars.counts(parts[p]).rtl >= 2) {
          rtlWords++;
          if (rtlWords >= 2) break;
        }
      }
      if (rtlWords < 2) return [];
    }

    return [make(
      "rtl-block-ltr",
      0,
      0,
      "This block is mostly right-to-left but inherits left-to-right direction.",
      "Add dir=\"rtl\" for fixed content, or dir=\"auto\" for user-generated text."
    )];
  }

  NS.rules = {
    RULE_META: RULE_META,
    evaluateTextSurface: evaluateTextSurface,
    evaluateBlock: evaluateBlock
  };
})(globalThis);
