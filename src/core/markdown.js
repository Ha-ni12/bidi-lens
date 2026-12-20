/* Bidi Lens — Markdown / MDX prose scanner.
 *
 * Scans prose lines for bidi tokens, neutral-dash ranges and controls while
 * skipping fenced code, inline code, link destinations and HTML/JSX tags.
 * Safe fixes wrap tokens in <bdi dir="ltr">…</bdi>, which Markdown passes
 * through as inline HTML.
 */
import { BidiLens } from "./browser.js";
import { applySuppressions } from "./suppressions.js";

const chars = BidiLens.chars;
const rules = BidiLens.rules;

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

function maskLine(line) {
  const out = line.split("");
  const mask = (from, to) => {
    for (let i = Math.max(0, from); i < Math.min(out.length, to); i++) out[i] = " ";
  };
  let match;
  const isolatedRe = /<bdi\b[^>]*>[\s\S]*?<\/bdi>/gi;
  while ((match = isolatedRe.exec(line)) !== null) mask(match.index, match.index + match[0].length);
  const codeRe = /(`+)([\s\S]*?)\1/g;
  while ((match = codeRe.exec(line)) !== null) mask(match.index, match.index + match[0].length);
  const destRe = /\]\([^)]*\)/g;
  while ((match = destRe.exec(line)) !== null) mask(match.index + 1, match.index + match[0].length);
  const tagRe = /<[^>\n]*>/g;
  while ((match = tagRe.exec(line)) !== null) mask(match.index, match.index + match[0].length);
  const commentRe = /<!--[\s\S]*?-->/g;
  while ((match = commentRe.exec(line)) !== null) mask(match.index, match.index + match[0].length);
  return out.join("");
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

function lintMarkdown(source, options = {}) {
  const findings = [];
  let fence = null;

  const lines = splitLines(source);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const { text: line, start } = lines[lineIndex];
    const trimmed = line.trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }
    if (!trimmed || /^\s*\[[^\]]+\]:\s*\S+/.test(line)) continue;

    const masked = maskLine(line);
    if (!masked.trim()) continue;
    const dir = chars.hasRTL(masked) ? "rtl" : "ltr";
    const result = rules.evaluateTextSurface({
      text: masked,
      dir,
      kind: "inline",
      blockHasRTL: dir === "rtl"
    });
    for (const f of result) {
      findings.push(makeFinding(f, line, lineIndex + 1, start, source, options, masked));
    }
  }

  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return applySuppressions(findings, source, "html");
}

export { lintMarkdown };
