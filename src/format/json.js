import { BidiLens } from "../core/browser.js";

const i18n = BidiLens.i18n;

export function formatJson(results, options = {}) {
  const locale = options.locale === "ar" ? "ar" : "en";
  let errors = 0;
  let warnings = 0;
  let fixed = 0;
  for (const result of results) {
    for (const f of result.findings) {
      if (f.severity === "error") errors++;
      else if (f.severity === "warning") warnings++;
    }
    fixed += (result.fixes || []).length;
  }
  return JSON.stringify({
    tool: "bidi-lens",
    version: options.version || null,
    summary: {
      files: results.length,
      errors,
      warnings,
      total: errors + warnings,
      fixed
    },
    results: results.map((r) => ({
      file: r.file,
      fixes: (r.fixes || []).map((fix) => ({
        rule: fix.rule,
        description: i18n.fix(fix, locale)
      })),
      findings: r.findings.map((f) => {
        const localized = i18n.finding(f, locale);
        return {
          ...f,
          message: localized.message,
          suggestion: localized.suggestion
        };
      })
    }))
  }, null, 2);
}
