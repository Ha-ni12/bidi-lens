/* Bidi Lens — Trojan Source scan.
 *
 * Raw source scan (any file type) for invisible bidi format characters:
 * overrides, embeddings, isolates, PDF/PDI and the LRM/RLM/ALM marks. Every
 * control is reported as an error; this mode is opt-in (--trojan-source).
 */
import { BidiLens } from "./browser.js";

const chars = BidiLens.chars;

function computeLineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function positionAt(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: index - starts[lo] + 1 };
}

function lineAt(source, starts, line) {
  const start = starts[line - 1];
  const end = line < starts.length ? starts[line] - 1 : source.length;
  return source.slice(start, end).replace(/\r$/, "");
}

function lintTrojan(source) {
  const starts = computeLineStarts(source);
  const findings = [];
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    const name = chars.controlName(code);
    if (!name) continue;
    const pos = positionAt(starts, i);
    const override = code === 0x202d || code === 0x202e;
    findings.push({
      rule: override ? "bidi-override" : "bidi-controls",
      severity: "error",
      message: `Hidden ${name} control in source code can reorder how this line is displayed.`,
      suggestion: "Remove the control unless it is genuinely required.",
      line: pos.line,
      column: pos.column,
      endColumn: pos.column + 1,
      text: lineAt(source, starts, pos.line),
      token: null,
      control: name,
      controlKind: "hidden"
    });
  }
  return findings;
}

export { lintTrojan };
