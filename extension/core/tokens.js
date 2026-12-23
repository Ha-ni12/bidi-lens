/* Bidi Lens — LTR token detection inside RTL text.
 *
 * The interesting cases are not "an English word in Arabic". Those usually
 * render fine. The cases that break are tokens made of Latin letters, digits
 * and bidi-sensitive punctuation (email, URL, phone, ranges) sitting in a
 * right-to-left paragraph without an isolate.
 */
(function (global) {
  "use strict";

  var NS = (global.BidiLens = global.BidiLens || {});
  var chars = NS.chars;

  var EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  var URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

  // Bare domains are common in Arabic copy ("example.org"). Restricting the
  // TLD list keeps filenames like styles.css or main.js out of the report.
  var DOMAIN_RE = /\b[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.(?:com|net|org|io|dev|app|ai|co|me|edu|gov|info|xyz|site|store|online|tech|design|studio|cloud|page|blog|shop|tr|sa|ae|eg|ye|sy|jo|iq|ma|dz|tn|ly|qa|kw|bh|om|ps|ir|pk|in|de|uk|us|fr|it|es|nl|se|no|fi|dk|pl|cz|ru|ua|cn|jp|kr|au|ca|br|mx)\b(?:\/[^\s<>"'`]*)?/gi;

  // Leading + is the giveaway: it is a European Separator, resolves to a
  // neutral in RTL context, and ends up on the wrong side of the number.
  var INTL_PHONE_RE = /\+\d[\d\s().-]{5,}\d/g;

  // Space-separated digit groups reorder as separate number runs in RTL.
  var DIGIT_GROUP_RE = /\b\d+(?:[ \t\u00a0]+\d+)+\b/g;

  // Plus signs between digit groups ("7+1", "3+1") and multi-digit ASCII
  // hyphen ranges ("2026-2027", "2026-12-24") are safe in isolation, but
  // adjacent punctuation and line breaks can still reorder them. Short ASCII
  // ranges like "1-9" stay untouched.
  var PLUS_GROUP_RE = /\b\d+(?:[ \t\u00a0]*\+[ \t\u00a0]*\d+)+\b/g;
  var HYPHEN_RANGE_RE = /\b\d{3,}(?:-\d{2,})+\b/g;

  // En/em dash, minus, tilde, ellipsis and spaced hyphen are neutral between
  // two numbers, so "1–9" displays as "9–1". An unspaced ASCII hyphen is
  // class ES and joins the numbers, so "1-9" is safe and is not reported.
  var RANGE_RE = /\d+(?:\s*[–—−~…]\s*|\s+-\s+|\.{2,3})\d+/g;

  function trimPunctuation(value) {
    return value.replace(/[.,;:!?)\]}"'”’]+$/g, "");
  }

  function collect(text, re, type, priority, out) {
    re.lastIndex = 0;
    var m;
    while ((m = re.exec(text))) {
      var value = m[0];
      var start = m.index;
      if (!value) {
        re.lastIndex++;
        continue;
      }
      var trimmed = trimPunctuation(value);
      if (trimmed.length) value = trimmed;
      out.push({
        type: type,
        value: value,
        start: start,
        end: start + value.length,
        priority: priority
      });
      if (re.lastIndex === m.index) re.lastIndex++;
    }
  }

  function findTokens(text) {
    var out = [];
    collect(text, EMAIL_RE, "email", 1, out);
    collect(text, URL_RE, "url", 2, out);
    collect(text, DOMAIN_RE, "domain", 3, out);
    collect(text, RANGE_RE, "range", 4, out);
    collect(text, INTL_PHONE_RE, "phone", 5, out);
    collect(text, DIGIT_GROUP_RE, "number", 6, out);
    collect(text, PLUS_GROUP_RE, "plus-group", 7, out);
    collect(text, HYPHEN_RANGE_RE, "hyphen-range", 8, out);

    out.sort(function (a, b) {
      return a.start - b.start || a.priority - b.priority;
    });

    // Keep the first match at each position; later overlaps are dropped.
    var kept = [];
    var lastEnd = -1;
    for (var i = 0; i < out.length; i++) {
      if (out[i].start >= lastEnd) {
        kept.push(out[i]);
        lastEnd = out[i].end;
      }
    }

    // A phone or digit sequence must actually look like one, and a digit
    // group must not be a slice of a larger date/time expression. Without the
    // separator guard, "05/03/2011 02:03" yields the bogus group "2011 02".
    return kept.filter(function (t) {
      if (t.type !== "phone" && t.type !== "number") return true;
      var digits = (t.value.match(/\d/g) || []).length;
      if (digits < 6 || digits > 15) return false;
      if (t.type === "number") {
        var before = text.charAt(t.start - 1);
        var after = text.charAt(t.end);
        if (/[-/:.]/.test(before) || /[-/:.]/.test(after)) return false;
      }
      return true;
    });
  }

  // Ranges covered by paired isolate/embedding controls. A token inside one
  // of these is already isolated and must not be reported.
  function findIsolatedRanges(text) {
    var stack = [];
    var ranges = [];
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (chars.isIsolateOpen(code)) {
        stack.push({ kind: "isolate", index: i });
      } else if (chars.isEmbedOpen(code)) {
        stack.push({ kind: "embed", index: i });
      } else if (code === 0x2069) {
        for (var j = stack.length - 1; j >= 0; j--) {
          if (stack[j].kind === "isolate") {
            var open = stack[j];
            stack.length = j;
            ranges.push([open.index, i + 1]);
            break;
          }
        }
      } else if (code === 0x202c) {
        for (var k = stack.length - 1; k >= 0; k--) {
          if (stack[k].kind === "embed") {
            var embed = stack[k];
            stack.length = k;
            ranges.push([embed.index, i + 1]);
            break;
          }
        }
      }
    }
    return ranges;
  }

  function isIsolated(token, ranges) {
    for (var i = 0; i < ranges.length; i++) {
      if (token.start >= ranges[i][0] && token.end <= ranges[i][1]) return true;
    }
    return false;
  }

  NS.tokens = {
    findTokens: findTokens,
    findIsolatedRanges: findIsolatedRanges,
    isIsolated: isIsolated
  };
})(globalThis);
