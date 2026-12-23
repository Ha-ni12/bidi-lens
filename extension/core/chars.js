/* Bidi Lens — character helpers.
 *
 * Classic script on purpose: the same file is injected into a page by the
 * extension and imported by Node for the CLI. No imports, no exports, no build.
 */
(function (global) {
  "use strict";

  var NS = (global.BidiLens = global.BidiLens || {});

  // Strong right-to-left scripts. Ordered ranges, kept deliberately broad so a
  // page in an uncommon RTL script still gets a direction check.
  var RTL_RANGES = [
    [0x0590, 0x05ff], // RTL script block
    [0x0600, 0x06ff], // Arabic
    [0x0700, 0x074f], // Syriac
    [0x0750, 0x077f], // Arabic Supplement
    [0x0780, 0x07bf], // Thaana
    [0x07c0, 0x07ff], // NKo
    [0x0800, 0x083f], // Samaritan
    [0x0840, 0x085f], // Mandaic
    [0x0860, 0x08ff], // Syriac Supplement + Arabic Extended
    [0xfb1d, 0xfdff], // RTL presentation forms + Arabic presentation forms A
    [0xfe70, 0xfeff], // Arabic presentation forms B
    [0x1e900, 0x1e95f] // Adlam
  ];

  function rangeClass(from, to) {
    return "\\u{" + from.toString(16) + "}-\\u{" + to.toString(16) + "}";
  }

  var RTL_CLASS = RTL_RANGES.map(function (r) {
    return rangeClass(r[0], r[1]);
  }).join("");

  var RTL_RE = new RegExp("[" + RTL_CLASS + "]", "u");
  var RTL_RE_G = new RegExp("[" + RTL_CLASS + "]", "gu");
  var LETTER_RE = /\p{L}/u;

  // Languages that are normally written right to left. `ku` is intentionally
  // absent: Kurmanji Kurdish is usually Latin. Sorani is `ckb`.
  var RTL_LANGS = {
    ar: 1, he: 1, iw: 1, fa: 1, ur: 1, ps: 1, sd: 1, ug: 1, yi: 1, dv: 1,
    ckb: 1, prs: 1, pnb: 1, bal: 1, bgn: 1, brh: 1, glk: 1, ks: 1, lrc: 1,
    mzn: 1, nqo: 1, syr: 1, arc: 1, sam: 1, mid: 1
  };

  function isRTLChar(ch) {
    return RTL_RE.test(ch);
  }

  function isLetter(ch) {
    return LETTER_RE.test(ch);
  }

  function inRTLRange(code) {
    for (var i = 0; i < RTL_RANGES.length; i++) {
      if (code >= RTL_RANGES[i][0] && code <= RTL_RANGES[i][1]) return true;
    }
    return false;
  }

  function counts(text) {
    var rtl = 0;
    var ltr = 0;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      // Fast path for ASCII: most page text is spaces, digits, punctuation
      // and Latin letters; only the letters count.
      if (code < 0x80) {
        if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) ltr++;
        continue;
      }
      var cp = code;
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
        var low = text.charCodeAt(i + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          cp = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
          i++;
        }
      }
      var ch = String.fromCodePoint(cp);
      if (!LETTER_RE.test(ch)) continue;
      if (inRTLRange(cp)) rtl++;
      else ltr++;
    }
    return { rtl: rtl, ltr: ltr };
  }

  function rtlRatio(text) {
    var c = counts(text);
    var total = c.rtl + c.ltr;
    return total ? c.rtl / total : 0;
  }

  function hasRTL(text) {
    return RTL_RE.test(text);
  }

  // First strong character, used for dir="auto". Returns null when the text
  // has no letters at all (digits and punctuation are not strong).
  function firstStrongDir(text) {
    for (var ch of text) {
      if (!LETTER_RE.test(ch)) continue;
      return RTL_RE.test(ch) ? "rtl" : "ltr";
    }
    return null;
  }

  function isRTLScriptLang(lang) {
    if (!lang) return false;
    var primary = String(lang).toLowerCase().split("-")[0];
    return !!RTL_LANGS[primary];
  }

  // U+202A..U+202E embedding/override controls, U+2066..U+2069 isolates,
  // plus the invisible directional marks.
  var CONTROLS = {
    0x061c: "ALM",
    0x200e: "LRM",
    0x200f: "RLM",
    0x202a: "LRE",
    0x202b: "RLE",
    0x202c: "PDF",
    0x202d: "LRO",
    0x202e: "RLO",
    0x2066: "LRI",
    0x2067: "RLI",
    0x2068: "FSI",
    0x2069: "PDI"
  };

  function controlName(code) {
    return CONTROLS[code] || null;
  }

  function isIsolateOpen(code) {
    return code === 0x2066 || code === 0x2067 || code === 0x2068;
  }

  function isEmbedOpen(code) {
    return code === 0x202a || code === 0x202b || code === 0x202d || code === 0x202e;
  }

  function isOpenControl(code) {
    return isIsolateOpen(code) || isEmbedOpen(code);
  }

  function isCloseControl(code) {
    return code === 0x2069 || code === 0x202c;
  }

  NS.chars = {
    RTL_RE: RTL_RE,
    RTL_RE_G: RTL_RE_G,
    LETTER_RE: LETTER_RE,
    counts: counts,
    rtlRatio: rtlRatio,
    hasRTL: hasRTL,
    firstStrongDir: firstStrongDir,
    isRTLScriptLang: isRTLScriptLang,
    controlName: controlName,
    isIsolateOpen: isIsolateOpen,
    isEmbedOpen: isEmbedOpen,
    isOpenControl: isOpenControl,
    isCloseControl: isCloseControl
  };
})(globalThis);
