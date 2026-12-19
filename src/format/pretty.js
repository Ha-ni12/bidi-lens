import { BidiLens } from "../core/browser.js";

const hasRTL = BidiLens.chars.hasRTL;
const i18n = BidiLens.i18n;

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

function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function formatPretty(results, options = {}) {
  const color = options.color !== false;
  const quiet = !!options.quiet;
  const dryRun = !!options.dryRun;
  const locale = options.locale === "ar" ? "ar" : "en";
  const ar = locale === "ar";
  const version = options.version || "";
  const lines = [];
  let errors = 0;
  let warnings = 0;
  let fixed = 0;
  let filesWithFindings = 0;

  for (const result of results) {
    const visible = result.findings.filter((f) => !quiet || f.severity === "error");
    const fixes = result.fixes || [];
    errors += result.findings.filter((f) => f.severity === "error").length;
    warnings += result.findings.filter((f) => f.severity === "warning").length;
    fixed += fixes.length;
    if (visible.length) filesWithFindings++;
    if (!visible.length && !fixes.length) continue;

    lines.push("");
    const headingParts = [];
    if (fixes.length) {
      headingParts.push(ar
        ? i18n.t(locale, dryRun ? "cli.headingFixesAvailable" : "cli.headingFixesApplied", { n: fixes.length })
        : `${plural(fixes.length, "fix", "fixes")} ${dryRun ? "available" : "applied"}`);
    }
    if (visible.length) {
      headingParts.push(ar
        ? i18n.t(locale, "cli.headingFindings", { n: visible.length })
        : plural(visible.length, "finding", "findings"));
    }
    lines.push(
      paint(color, "1", result.file) +
      paint(color, "2", `  ${headingParts.join(ar ? "، " : ", ")}`)
    );

    for (const fix of fixes) {
      const status = ar
        ? (dryRun ? "متاح" : "مطبّق")
        : (dryRun ? "would fix" : "fixed");
      lines.push(
        `  ${paint(color, "32", status.padEnd(9))}  ` +
        `${paint(color, "36", fix.rule)}  ${i18n.fix(fix, locale)}`
      );
    }

    for (const f of visible) {
      const localized = i18n.finding(f, locale);
      const where = `${String(f.line).padStart(4)}:${String(f.column).padEnd(4)}`;
      const severity = ar
        ? (f.severity === "error" ? i18n.t(locale, "sev.error") : i18n.t(locale, "sev.warning")).padEnd(7)
        : (f.severity === "error" ? "error  " : "warning");
      lines.push(
        `  ${paint(color, "2", where)}  ${severityPaint(color, f.severity, severity)}  ` +
        `${paint(color, "36", f.rule)}  ${localized.message}`
      );
      if (localized.suggestion) {
        lines.push(paint(color, "2", `              ${i18n.t(locale, "cli.fixLabel")}${localized.suggestion}`));
      }
      if (f.selector) {
        lines.push(paint(color, "2", `              ${i18n.t(locale, "cli.atLabel")}${f.selector}`));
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
    if (ar) {
      const files = i18n.count(locale, "file", results.length);
      const prefix = fixed > 0
        ? i18n.t(locale, dryRun ? "cli.cleanAvailable" : "cli.cleanFixed", { n: fixed })
        : "";
      lines.push(paint(color, "32", `\u2714 ${prefix}${i18n.t(locale, "cli.clean", { files })}`));
    } else if (fixed > 0) {
      const what = dryRun
        ? `${plural(fixed, "fix", "fixes")} available`
        : `${plural(fixed, "issue", "issues")} fixed`;
      lines.push(
        paint(color, "32", `\u2714 ${what}.`) +
        paint(color, "2", ` No bidi issues found in ${plural(results.length, "file", "files")}.`)
      );
    } else {
      lines.push(paint(color, "32", `\u2714 No bidi issues found in ${plural(results.length, "file", "files")}.`));
    }
  } else if (ar) {
    const parts = [];
    if (errors) parts.push(i18n.count(locale, "error", errors));
    if (warnings) parts.push(i18n.count(locale, "warning", warnings));
    const files = i18n.count(locale, "file", filesWithFindings);
    const extra = fixed
      ? i18n.t(locale, dryRun ? "cli.extraAvailable" : "cli.extraFixed", { n: fixed })
      : "";
    const scanned = i18n.t(locale, "cli.scanned", { n: results.length });
    lines.push(
      paint(color, errors ? "31;1" : "33", `\u2716 ${parts.join("، ")}`) +
      paint(color, "2", ` ${i18n.t(locale, "cli.inFiles", { files })} (${scanned}${extra})`)
    );
  } else {
    const parts = [];
    if (errors) parts.push(plural(errors, "error", "errors"));
    if (warnings) parts.push(plural(warnings, "warning", "warnings"));
    const label = filesWithFindings === 1 ? "file" : "files";
    const extra = fixed
      ? `, ${fixed} ${dryRun ? "fixable" : "fixed"}`
      : "";
    lines.push(
      paint(color, errors ? "31;1" : "33", `\u2716 ${parts.join(", ")}`) +
      paint(color, "2", ` in ${filesWithFindings} ${label} (scanned ${results.length}${extra})`)
    );
  }
  if (version) lines.push(paint(color, "2", `bidi-lens ${version}`));
  return lines.join("\n");
}
