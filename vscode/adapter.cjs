/* Bidi Lens ? VS Code adapter helpers.
 *
 * Pure functions (no `vscode` require) that turn core findings into plain
 * diagnostic and quick-fix data. extension.cjs converts those into VS Code
 * objects. Keeping this file free of the VS Code API makes it unit-testable
 * under `node --test` without launching an editor.
 */
"use strict";

const EXT_BY_SUFFIX = new Map([
  [".html", ".html"],
  [".htm", ".html"],
  [".xhtml", ".html"],
  [".vue", ".vue"],
  [".svelte", ".svelte"],
  [".css", ".css"],
  [".md", ".md"],
  [".mdx", ".md"],
  [".jsx", ".jsx"],
  [".tsx", ".jsx"]
]);

function extname(fileName) {
  const base = String(fileName || "").replace(/\\/g, "/").split("/").pop() || "";
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

// Returns the core linter to use (".html" or ".css"), or null when the
// document is not one we lint. File extension wins so a .html file keeps
// working even if the language mode was switched; languageId covers untitled
// buffers and files without a recognized suffix.
function extensionForDocument(fileName, languageId) {
  const suffix = extname(fileName);
  if (EXT_BY_SUFFIX.has(suffix)) return EXT_BY_SUFFIX.get(suffix);
  if (languageId === "html") return ".html";
  if (languageId === "css") return ".css";
  if (languageId === "markdown") return ".md";
  if (languageId === "vue") return ".vue";
  if (languageId === "svelte") return ".svelte";
  if (languageId === "javascriptreact" || languageId === "typescriptreact") return ".jsx";
  return null;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// Offsets are UTF-16 code units, matching both JS strings and VS Code.
function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 10) {
      starts.push(i + 1);
    } else if (ch === 13) {
      if (text.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    }
  }
  return starts;
}

function positionAtText(text, offset) {
  const off = clamp(offset, 0, text.length);
  const starts = lineStarts(text);
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= off) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo, character: off - starts[lo] };
}

function lineBounds(text, line) {
  const starts = lineStarts(text);
  const idx = clamp(line, 0, starts.length - 1);
  const start = starts[idx];
  const end = idx + 1 < starts.length ? starts[idx + 1] : text.length;
  let contentEnd = end;
  if (contentEnd > start && text[contentEnd - 1] === "\n") contentEnd--;
  if (contentEnd > start && text[contentEnd - 1] === "\r") contentEnd--;
  return { start, end, contentEnd };
}

function positionAt(doc, text, offset) {
  const off = clamp(offset, 0, text.length);
  if (doc && typeof doc.positionAt === "function") {
    const pos = doc.positionAt(off);
    return { line: pos.line, character: pos.character };
  }
  return positionAtText(text, off);
}

function rangeFromOffsets(doc, text, start, end) {
  const s = clamp(start, 0, text.length);
  const e = clamp(end, s, text.length);
  return {
    start: positionAt(doc, text, s),
    end: positionAt(doc, text, e)
  };
}

// Widens a zero-length range to something visible in the editor: a tag name
// when the offset sits on `<html` / `<div`, otherwise the surrounding word.
function expandOffsets(text, start, end) {
  if (end > start) return { start, end };
  const pos = positionAtText(text, start);
  const bounds = lineBounds(text, pos.line);
  const lineText = text.slice(bounds.start, bounds.contentEnd);
  const rel = clamp(start - bounds.start, 0, lineText.length);

  const tag = /^<\/?[A-Za-z][\w:-]*/.exec(lineText.slice(rel));
  if (tag) {
    return { start, end: Math.min(bounds.contentEnd, start + tag[0].length) };
  }

  const isWord = (ch) => !!ch && !/[\s<>"'=;:,(){}[\]]/.test(ch);
  let s = rel;
  let e = rel;
  while (s > 0 && isWord(lineText[s - 1])) s--;
  while (e < lineText.length && isWord(lineText[e])) e++;
  if (e > s) return { start: bounds.start + s, end: bounds.start + e };

  if (lineText.length > 0) {
    const at = Math.min(rel, lineText.length - 1);
    return { start: bounds.start + at, end: bounds.start + at + 1 };
  }
  return { start, end: start };
}

// Plain {start:{line,character}, end:{line,character}} range for a finding.
// Prefers the exact source span of a safe fix (trimmed of surrounding
// whitespace); otherwise uses the finding's line/column, widened when empty.
function rangeForFinding(doc, finding) {
  const text = doc.getText();
  const fix = finding && finding._fix;
  if (fix && Number.isFinite(fix.start) && Number.isFinite(fix.end) && fix.end > fix.start) {
    let s = clamp(fix.start, 0, text.length);
    let e = clamp(fix.end, 0, text.length);
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) return rangeFromOffsets(doc, text, s, e);
  }

  const line = Math.max(0, (Number(finding && finding.line) || 1) - 1);
  const bounds = lineBounds(text, line);
  const contentLength = bounds.contentEnd - bounds.start;
  const col = clamp((Number(finding && finding.column) || 1) - 1, 0, contentLength);
  const rawEnd = Number(finding && finding.endColumn);
  const endCol = clamp(
    (Number.isFinite(rawEnd) ? rawEnd : (Number(finding && finding.column) || 1)) - 1,
    col,
    contentLength
  );
  let start = bounds.start + col;
  let end = bounds.start + endCol;
  if (end <= start) {
    const expanded = expandOffsets(text, start, end);
    start = expanded.start;
    end = expanded.end;
  }
  return rangeFromOffsets(doc, text, start, end);
}

function severityFor(finding) {
  return finding && finding.severity === "error" ? "error" : "warning";
}

// Plain diagnostic data. Localizes the message and suggestion through the
// shared i18n catalog; English returns the engine strings unchanged.
function diagnosticFor(doc, finding, options) {
  const opts = options || {};
  const locale = opts.locale || "en";
  const i18n = opts.i18n;
  let localized = { message: finding.message, suggestion: finding.suggestion };
  if (i18n && typeof i18n.finding === "function") {
    const rendered = i18n.finding(finding, locale);
    if (rendered && rendered.message) localized = rendered;
  }
  const message = localized.suggestion
    ? localized.message + "\n" + localized.suggestion
    : localized.message;
  return {
    range: rangeForFinding(doc, finding),
    severity: severityFor(finding),
    message,
    code: finding.rule,
    source: "Bidi Lens",
    fixable: !!finding._fix
  };
}

// Quick-fix data for a finding with a safe fix, or null. The edit range is
// the exact (untrimmed) fix span so insertions and replacements apply
// cleanly; `range` is only for tests/tools that want to display it.
function quickFixFor(doc, finding, options) {
  const fix = finding && finding._fix;
  if (!fix) return null;
  const text = doc.getText();
  const start = clamp(fix.start, 0, text.length);
  const end = clamp(fix.end, start, text.length);
  const opts = options || {};
  const locale = opts.locale || "en";
  const i18n = opts.i18n;
  const description = i18n && typeof i18n.fix === "function"
    ? i18n.fix(fix, locale)
    : fix.description;
  return {
    title: "Bidi Lens: " + description,
    description,
    rule: finding.rule,
    fix: { start, end, replacement: fix.replacement },
    range: rangeFromOffsets(doc, text, start, end)
  };
}

const SEVERITIES = new Set(["off", "warning", "error"]);

function normalizeRules(input) {
  const out = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [rule, value] of Object.entries(input)) {
    const v = String(value).toLowerCase();
    if (SEVERITIES.has(v)) out[rule] = v;
  }
  return out;
}

// VS Code settings override bidi-lens.config.json per rule; rules not set in
// either stay at the engine defaults.
function mergeRuleConfig(fileRules, settingRules) {
  return { ...normalizeRules(fileRules), ...normalizeRules(settingRules) };
}

// "auto" follows the VS Code display language, then the config file, then
// English. An explicit setting always wins.
function resolveLocale(setting, envLanguage, fileLanguage) {
  if (setting === "ar" || setting === "en") return setting;
  if (fileLanguage === "ar" || fileLanguage === "en") return fileLanguage;
  return String(envLanguage || "").toLowerCase().startsWith("ar") ? "ar" : "en";
}

function fixAllTitle(locale, i18n) {
  return "Bidi Lens: " + i18n.t(locale, "vscode.fixAll");
}

function fixedNotice(locale, i18n, n) {
  return i18n.t(locale, "vscode.fixed", { n });
}

function noFixesNotice(locale, i18n) {
  return i18n.t(locale, "vscode.noFixes");
}

function configErrorNotice(locale, i18n, file, message) {
  return i18n.t(locale, "vscode.configError", { file: file, message: message });
}

module.exports = {
  extensionForDocument,
  lineStarts,
  positionAtText,
  lineBounds,
  rangeForFinding,
  severityFor,
  diagnosticFor,
  quickFixFor,
  mergeRuleConfig,
  resolveLocale,
  fixAllTitle,
  fixedNotice,
  noFixesNotice,
  configErrorNotice
};
