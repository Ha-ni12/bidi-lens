import { BidiLens } from "../core/browser.js";

const i18n = BidiLens.i18n;

export function formatSarif(results, options = {}) {
  const locale = options.locale === "ar" ? "ar" : "en";
  const meta = BidiLens.rules.RULE_META;
  const rules = Object.entries(meta).map(([id, info]) => ({
    id,
    name: info.label,
    shortDescription: { text: info.label },
    defaultConfiguration: { level: info.severity === "error" ? "error" : "warning" }
  }));

  const sarifResults = [];
  for (const result of results) {
    for (const finding of result.findings) {
      const localized = i18n.finding(finding, locale);
      const endColumn = Math.max(finding.column + 1, finding.endColumn || finding.column + 1);
      sarifResults.push({
        ruleId: finding.rule,
        level: finding.severity === "error" ? "error" : "warning",
        message: {
          text: localized.message + (localized.suggestion ? "\n" + localized.suggestion : "")
        },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: String(result.file).replace(/\\/g, "/") },
            region: {
              startLine: finding.line,
              startColumn: finding.column,
              endLine: finding.line,
              endColumn: endColumn
            }
          }
        }]
      });
    }
  }

  return JSON.stringify({
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: {
        driver: {
          name: "Bidi Lens",
          informationUri: "https://ha-ni12.github.io/bidi-lens/",
          version: options.version || "0.0.0",
          rules: rules
        }
      },
      results: sarifResults
    }]
  }, null, 2);
}
