import { BidiLens } from "../core/browser.js";

const hasRTL = BidiLens.chars.hasRTL;

function paint(enabled, code, text) {
  return enabled ? `\u001b[${code}m${text}\u001b[0m` : text;
}

function expandTabs(text) {
  return text.replace(/\t/g, "  ");
}

function severityPaint(color, severity, text) {
  if (severity === "error") return paint(color, "31;1", text);
  return paint(color, "33", text);
}

export function formatPretty(results, options = {}) {
  const color = options.color !== false;
  const quiet = !!options.quiet;
  const version = options.version || "";
  const lines = [];
  let errors = 0;
  let warnings = 0;
  let filesWithFindings = 0;

  for (const result of results) {
    const visible = result.findings.filter((f) => !quiet || f.severity === "error");
    errors += result.findings.filter((f) => f.severity === "error").length;
    warnings += result.findings.filter((f) => f.severity === "warning").length;
    if (!visible.length) continue;
    filesWithFindings++;

    lines.push("");
    lines.push(
      paint(color, "1", result.file) +
      paint(color, "2", `  ${visible.length} finding${visible.length === 1 ? "" : "s"}`)
    );

    for (const f of visible) {
      const where = `${String(f.line).padStart(4)}:${String(f.column).padEnd(4)}`;
      const severity = f.severity === "error" ? "error  " : "warning";
      lines.push(
        `  ${paint(color, "2", where)}  ${severityPaint(color, f.severity, severity)}  ` +
        `${paint(color, "36", f.rule)}  ${f.message}`
      );
      if (f.suggestion) {
        lines.push(paint(color, "2", `              fix: ${f.suggestion}`));
      }
      if (f.selector) {
        lines.push(paint(color, "2", `              at:  ${f.selector}`));
      }

      if (f.text) {
        const gutter = `${String(f.line).padStart(4)} \u2502 `;
        lines.push(paint(color, "2", gutter) + expandTabs(f.text));
        if (f.length > 0 && !hasRTL(f.text)) {
          const before = expandTabs(f.text.slice(0, Math.max(0, f.column - 1)));
          const carets = "^".repeat(Math.max(1, f.length));
          lines.push(
            paint(color, "2", "     \u2502 ") +
            " ".repeat(before.length) +
            paint(color, f.severity === "error" ? "31" : "33", carets)
          );
        }
      }
    }
  }

  const total = errors + warnings;
  lines.push("");
  if (total === 0) {
    lines.push(paint(color, "32", `\u2714 No bidi issues found in ${results.length} file${results.length === 1 ? "" : "s"}.`));
  } else {
    const parts = [];
    if (errors) parts.push(`${errors} error${errors === 1 ? "" : "s"}`);
    if (warnings) parts.push(`${warnings} warning${warnings === 1 ? "" : "s"}`);
    const label = filesWithFindings === 1 ? "file" : "files";
    lines.push(
      paint(color, errors ? "31;1" : "33", `\u2716 ${parts.join(", ")}`) +
      paint(color, "2", ` in ${filesWithFindings} ${label} (scanned ${results.length})`)
    );
  }
  if (version) lines.push(paint(color, "2", `bidi-lens ${version}`));
  return lines.join("\n");
}
