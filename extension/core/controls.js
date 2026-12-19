/* Bidi Lens — bidi control balance.
 *
 * Unclosed isolates (LRI/RLI/FSI) and embedding controls (LRE/RLE/LRO/RLO)
 * leak their effect into the rest of the text. Overrides are also reported
 * because they can visually reorder content (the "Trojan Source" class).
 */
(function (global) {
  "use strict";

  var NS = (global.BidiLens = global.BidiLens || {});
  var chars = NS.chars;

  function checkControls(text) {
    var out = [];
    var stack = [];

    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      var name = chars.controlName(code);
      if (!name) continue;

      if (code === 0x202d || code === 0x202e) {
        out.push({ kind: "override", index: i, control: name });
      }

      if (chars.isOpenControl(code)) {
        stack.push({ code: code, index: i, name: name });
      } else if (code === 0x2069) {
        if (stack.length && chars.isIsolateOpen(stack[stack.length - 1].code)) {
          stack.pop();
        } else {
          out.push({ kind: "unmatched-close", index: i, control: name });
        }
      } else if (code === 0x202c) {
        if (stack.length && chars.isEmbedOpen(stack[stack.length - 1].code)) {
          stack.pop();
        } else {
          out.push({ kind: "unmatched-close", index: i, control: name });
        }
      }
    }

    for (var s = 0; s < stack.length; s++) {
      out.push({
        kind: "unclosed",
        index: stack[s].index,
        control: stack[s].name
      });
    }

    out.sort(function (a, b) {
      return a.index - b.index;
    });
    return out;
  }

  NS.controls = { checkControls: checkControls };
})(globalThis);
