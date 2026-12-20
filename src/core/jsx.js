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

const chars = BidiLens.chars;
const rules = BidiLens.rules;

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
      while (j < source.length) {
        if (source[j] === "\\") {
          j += 2;
          continue;
        }
        if (source[j] === ch) {
          j++;
          break;
        }
        if (source[j] === "\n") break;
        j++;
      }
      mask(i, j);
      i = j;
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
  const maskedSource = maskIsolated(maskSource(source));
  const maskedLines = splitLines(maskedSource);
  const rawLines = splitLines(source);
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

  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return applySuppressions(findings, source, "jsx");
}

export { lintJsx };
