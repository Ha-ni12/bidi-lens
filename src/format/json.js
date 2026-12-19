export function formatJson(results, options = {}) {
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
        description: fix.description
      })),
      findings: r.findings
    }))
  }, null, 2);
}
