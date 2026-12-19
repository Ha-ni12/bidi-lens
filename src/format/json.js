export function formatJson(results, options = {}) {
  let errors = 0;
  let warnings = 0;
  for (const result of results) {
    for (const f of result.findings) {
      if (f.severity === "error") errors++;
      else if (f.severity === "warning") warnings++;
    }
  }
  return JSON.stringify({
    tool: "bidi-lens",
    version: options.version || null,
    summary: {
      files: results.length,
      errors,
      warnings,
      total: errors + warnings
    },
    results: results.map((r) => ({
      file: r.file,
      findings: r.findings
    }))
  }, null, 2);
}
