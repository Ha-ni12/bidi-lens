/* Bidi Lens — JSX / TSX text scanner.
 *
 * Conservative by design: strings, template literals and comments are masked
 * out first, so Arabic inside JS strings or comments is never reported. What
 * remains with RTL characters is JSX text (or a rare RTL identifier), and
 * tokens next to it are flagged. Fixes wrap tokens in <bdi dir="ltr">…</bdi>,
 * which is valid JSX.
 */
import { BidiLens } from "./browser.js";
import { applySuppressions } from "./suppressions.js";
import { decodeEntitiesWithMap } from "./html.js";

const chars = BidiLens.chars;
const rules = BidiLens.rules;

// JSX attributes whose string values are rendered as text. aria-label is
// excluded for the same reason as static HTML: it is spoken, not laid out.
const TEXT_ATTRS = new Set(["placeholder", "title", "alt"]);

function maskSource(source) {
  const out = source.split("");
  const mask = (from, to) => {
    for (let i = from; i < to && i < out.length; i++) {
      if (out[i] !== "\n" && out[i] !== "\r") out[i] = " ";
    }
  };
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    // "https://..." inside JSX text is a URL, not a line comment.
    if (ch === "/" && next === "/" && source[i - 1] !== ":") {
      let j = i + 2;
      while (j < source.length && source[j] !== "\n") j++;
      mask(i, j);
      i = j;
      continue;
    }
    if (ch === "/" && next === "*") {
      let j = i + 2;
      while (j < source.length && !(source[j] === "*" && source[j + 1] === "/")) j++;
      j = Math.min(source.length, j + 2);
      mask(i, j);
      i = j;
      continue;
    }
    // An apostrophe between letters in JSX text ("don't") is prose, not a
    // JS string delimiter.
    if (ch === "'" && /[A-Za-z]/.test(source[i - 1] || "") && /[A-Za-z]/.test(next || "")) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      let closed = false;
      while (j < source.length) {
        if (source[j] === "\\") {
          j += 2;
          continue;
        }
        if (source[j] === ch) {
          j++;
          closed = true;
          break;
        }
        if (source[j] === "\n") break;
        j++;
      }
      if (closed) {
        mask(i, j);
        i = j;
        continue;
      }
      // No closing quote on this line: likely prose (JSX text) or a
      // multi-line JSX attribute string, which the attribute pass masks.
      // Leaving it visible here avoids treating its closing quote as a new
      // string opener on a later line.
      i++;
      continue;
    }
    if (ch === "`") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === "\\") {
          j += 2;
          continue;
        }
        if (source[j] === "`") {
          j++;
          break;
        }
        j++;
      }
      mask(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return out.join("");
}

function splitLines(source) {
  const lines = [];
  let pos = 0;
  for (const rawLine of source.split("\n")) {
    const text = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    lines.push({ text, start: pos });
    pos += rawLine.length + 1;
  }
  return lines;
}

/* ------------------------------------------------------- JSX attributes
 *
 * Attribute strings are JSX text surfaces too: placeholder/title/alt values
 * render in the page and can contain an unisolated email or a flipped phone
 * number. They cannot hold <bdi> markup, so fixes use U+2066 / U+2069 just
 * like static HTML attributes. Only literal string values (`attr="..."`,
 * `attr='...'`, or `attr={"..."}`) are scanned; dynamic expressions and
 * template literals are left alone.
 */

function findQuoteEnd(source, start, quote) {
  let j = start + 1;
  while (j < source.length) {
    if (source[j] === "\\") {
      j += 2;
      continue;
    }
    if (source[j] === quote) return j;
    j++;
  }
  return -1;
}

function findMatchingBrace(masked, open, limit) {
  let depth = 0;
  for (let p = open; p < limit; p++) {
    if (masked[p] === "{") depth++;
    else if (masked[p] === "}") {
      depth--;
      if (depth === 0) return p;
    }
  }
  return -1;
}

function findTagEnd(source, masked, start) {
  let p = start;
  while (p < source.length) {
    const ch = source[p];
    const m = masked[p];
    if (ch === '"' || ch === "'") {
      const end = findQuoteEnd(source, p, ch);
      if (end < 0) return -1;
      p = end + 1;
      continue;
    }
    if (m === "{") {
      const end = findMatchingBrace(masked, p, masked.length);
      if (end < 0) return -1;
      p = end + 1;
      continue;
    }
    if (m === ">") return p;
    if (m === "<") return -1;
    p++;
  }
  return -1;
}

function directStringInBraces(source, open, close) {
  let p = open + 1;
  while (p < close && /\s/.test(source[p])) p++;
  const quote = source[p];
  if (quote !== '"' && quote !== "'") return null;
  const end = findQuoteEnd(source, p, quote);
  if (end < 0 || end >= close) return null;
  let after = end + 1;
  while (after < close && /\s/.test(source[after])) after++;
  if (after !== close) return null;
  return { start: p + 1, end };
}

function parseTagAttributes(source, masked, start, end, out) {
  let p = start;
  while (p < end) {
    while (p < end && /\s/.test(source[p])) p++;
    if (p >= end) break;
    if (masked[p] === "/") {
      p++;
      continue;
    }
    if (masked[p] === "{") {
      const close = findMatchingBrace(masked, p, end);
      if (close < 0) break;
      p = close + 1;
      continue;
    }
    if (!/[A-Za-z_:]/.test(masked[p])) {
      p++;
      continue;
    }

    const nameStart = p;
    p++;
    while (p < end && /[A-Za-z0-9_:.-]/.test(masked[p])) p++;
    const name = masked.slice(nameStart, p);

    while (p < end && /\s/.test(source[p])) p++;
    if (masked[p] !== "=") continue;
    p++;
    while (p < end && /\s/.test(source[p])) p++;

    if (p >= end) break;
    const ch = source[p];
    if (ch === '"' || ch === "'") {
      const close = findQuoteEnd(source, p, ch);
      if (close < 0 || close >= end) break;
      if (TEXT_ATTRS.has(name)) {
        out.push({
          name,
          maskStart: p,
          maskEnd: close + 1,
          contentStart: p + 1,
          contentEnd: close
        });
      }
      p = close + 1;
      continue;
    }
    if (ch === "{") {
      const close = findMatchingBrace(masked, p, end);
      if (close < 0) break;
      const literal = directStringInBraces(source, p, close);
      if (literal && TEXT_ATTRS.has(name)) {
        out.push({
          name,
          maskStart: p,
          maskEnd: close + 1,
          contentStart: literal.start,
          contentEnd: literal.end
        });
      }
      p = close + 1;
      continue;
    }
    // Unquoted JSX attribute values are invalid; skip the token safely.
    while (p < end && !/\s/.test(source[p])) p++;
  }
}

function findJsxAttributeSurfaces(source, masked) {
  const out = [];
  let i = 0;
  while (i < masked.length) {
    if (masked[i] !== "<") {
      i++;
      continue;
    }
    let j = i + 1;
    if (!/[A-Za-z]/.test(masked[j] || "")) {
      i++;
      continue;
    }
    while (j < masked.length && /[A-Za-z0-9_$:.-]/.test(masked[j])) j++;
    const after = masked[j] || "";
    if (!(after === ">" || after === "/" || /\s/.test(after))) {
      i++;
      continue;
    }
    const close = findTagEnd(source, masked, j);
    if (close < 0) {
      i++;
      continue;
    }
    parseTagAttributes(source, masked, j, close, out);
    i = close + 1;
  }
  return out;
}

function maskAttributeSurfaces(masked, surfaces) {
  if (!surfaces.length) return masked;
  const out = masked.split("");
  for (const surface of surfaces) {
    for (let i = surface.maskStart; i < surface.maskEnd && i < out.length; i++) {
      if (out[i] !== "\n" && out[i] !== "\r") out[i] = " ";
    }
  }
  return out.join("");
}

function positionAt(lineStarts, index) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: index - lineStarts[lo] + 1 };
}

function closeControlFor(control) {
  return control === "LRE" || control === "RLE" || control === "LRO" || control === "RLO"
    ? "\u202c"
    : "\u2069";
}

function makeFinding(f, line, lineNo, lineStart, source, options, masked) {
  const rawStart = lineStart + f.index;
  const rawEnd = lineStart + f.index + (f.length || 0);
  const finding = {
    rule: f.rule,
    severity: f.severity,
    message: f.message,
    suggestion: f.suggestion,
    line: lineNo,
    column: f.index + 1,
    endColumn: f.index + 1 + (f.length || 0),
    text: line,
    token: f.token || null
  };
  if (f.control) {
    finding.control = f.control;
    finding.controlKind = f.controlKind;
  }

  let fix = null;
  if (f.rule === "bidi-controls") {
    if (f.controlKind === "unclosed") {
      // Close before any trailing masked string/comment, so the closer is
      // visible to the next lint pass (JSX line comments, Markdown code).
      const endOfText = masked ? masked.replace(/\s+$/, "").length : line.length;
      fix = {
        start: lineStart + endOfText,
        end: lineStart + endOfText,
        replacement: closeControlFor(f.control),
        description: `close ${f.control} at the end of the line`,
        i18n: { key: "close-control", params: { control: f.control } }
      };
    } else if (f.controlKind === "unmatched-close") {
      fix = {
        start: rawStart,
        end: rawEnd,
        replacement: "",
        description: `remove stray ${f.control}`,
        i18n: { key: "remove-control", params: { control: f.control } }
      };
    }
  } else if (f.rule === "unisolated-token" || f.rule === "flipped-number" ||
      (f.rule === "flipped-range" && options && options.fixRanges)) {
    const raw = source.slice(rawStart, rawEnd);
    fix = {
      start: rawStart,
      end: rawEnd,
      replacement: `<bdi dir="ltr">${raw}</bdi>`,
      description: `wrap ${raw} in <bdi dir="ltr">`,
      i18n: { key: "wrap-bdi", params: { token: raw } }
    };
  }
  if (fix) Object.defineProperty(finding, "_fix", { value: fix, enumerable: false });
  return finding;
}

function makeAttributeFinding(f, surface, source, lines, lineStarts, options) {
  const raw = source.slice(surface.contentStart, surface.contentEnd);
  const decoded = decodeEntitiesWithMap(raw);
  const startIndex = Math.min(f.index, decoded.map.length - 1);
  const endIndex = Math.min(f.index + (f.length || 0), decoded.map.length - 1);
  const rawStart = surface.contentStart + decoded.map[startIndex];
  const rawEnd = surface.contentStart + decoded.map[endIndex];
  const pos = positionAt(lineStarts, rawStart);
  const lineText = lines[pos.line - 1] ? lines[pos.line - 1].text : "";
  const finding = {
    rule: f.rule,
    severity: f.severity,
    message: f.message,
    suggestion: f.suggestion,
    line: pos.line,
    column: pos.column,
    endColumn: pos.column + (rawEnd - rawStart),
    text: lineText,
    token: f.token || null,
    attribute: surface.name
  };
  if (f.control) {
    finding.control = f.control;
    finding.controlKind = f.controlKind;
  }

  let fix = null;
  if (f.rule === "bidi-controls") {
    if (f.controlKind === "unclosed") {
      fix = {
        start: surface.contentEnd,
        end: surface.contentEnd,
        replacement: closeControlFor(f.control),
        description: `close ${f.control} at the end of the attribute value`,
        i18n: { key: "close-control", params: { control: f.control } }
      };
    } else if (f.controlKind === "unmatched-close") {
      fix = {
        start: rawStart,
        end: rawEnd,
        replacement: "",
        description: `remove stray ${f.control}`,
        i18n: { key: "remove-control", params: { control: f.control } }
      };
    }
  } else if (f.rule === "unisolated-token" || f.rule === "flipped-number" ||
      (f.rule === "flipped-range" && options && options.fixRanges)) {
    const token = source.slice(rawStart, rawEnd);
    fix = {
      start: rawStart,
      end: rawEnd,
      replacement: "\u2066" + token + "\u2069",
      description: `isolate ${token} with U+2066/U+2069 in the attribute`,
      i18n: { key: "isolate-attr", params: { token } }
    };
  }
  if (fix) Object.defineProperty(finding, "_fix", { value: fix, enumerable: false });
  return finding;
}

function maskIsolated(text) {
  const out = text.split("");
  const re = /<bdi\b[^>]*>[\s\S]*?<\/bdi>/gi;
  let match;
  while ((match = re.exec(text)) !== null) {
    for (let i = match.index; i < match.index + match[0].length; i++) {
      if (out[i] !== "\n" && out[i] !== "\r") out[i] = " ";
    }
  }
  return out.join("");
}

function lintJsx(source, options = {}) {
  const baseMasked = maskSource(source);
  const attributeSurfaces = findJsxAttributeSurfaces(source, baseMasked);
  const maskedSource = maskIsolated(baseMasked);
  const maskedWithAttrs = maskAttributeSurfaces(maskedSource, attributeSurfaces);
  const maskedLines = splitLines(maskedWithAttrs);
  const rawLines = splitLines(source);
  const lineStarts = rawLines.map((line) => line.start);
  const findings = [];

  for (let i = 0; i < rawLines.length; i++) {
    const masked = maskedLines[i].text;
    if (!chars.hasRTL(masked)) continue;
    const rawLine = rawLines[i].text;
    const result = rules.evaluateTextSurface({
      text: masked,
      dir: "rtl",
      kind: "inline",
      blockHasRTL: true
    });
    for (const f of result) {
      findings.push(makeFinding(f, rawLine, i + 1, rawLines[i].start, source, options, masked));
    }
  }

  for (const surface of attributeSurfaces) {
    const raw = source.slice(surface.contentStart, surface.contentEnd);
    const decoded = decodeEntitiesWithMap(raw);
    if (!decoded.text) continue;
    const result = rules.evaluateTextSurface({
      text: decoded.text,
      dir: "rtl",
      kind: "attr"
    });
    for (const f of result) {
      findings.push(makeAttributeFinding(f, surface, source, rawLines, lineStarts, options));
    }
  }

  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return applySuppressions(findings, source, "jsx");
}

export { lintJsx };
