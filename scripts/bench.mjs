/* Bidi Lens — small benchmark over a generated ~1 MB HTML document.
 * Run with `npm run bench`. Informational; no assertions on timing.
 */
import { performance } from "node:perf_hooks";
import { lintHtml } from "../src/core/html.js";
import { fixSource } from "../src/core/fix.js";

const row = '  <p>المدة 1–9 دقائق، والسعر 10–20 دولاراً. راسلنا على user@example.com أو +90 555 123 4567.</p>\n';
const style = "<style>\n[dir=\"rtl\"] .card { margin-left: 12px; padding-right: 4px; }\n</style>\n";
let body = "";
while (body.length < 1_000_000) body += row;
const html = `<!doctype html>\n<html lang="ar" dir="rtl">\n<head>${style}</head>\n<body>\n${body}</body>\n</html>\n`;

function time(label, fn) {
  const start = performance.now();
  const result = fn();
  const ms = performance.now() - start;
  console.log(`${label.padEnd(24)} ${ms.toFixed(1).padStart(8)} ms`);
  return result;
}

console.log(`Input: ${(html.length / 1024).toFixed(0)} KB`);
const findings = time("lintHtml", () => lintHtml(html));
console.log(`  findings: ${findings.length}`);
const fixed = time("fixSource", () => fixSource(html, ".html"));
console.log(`  fixes: ${fixed.applied.length}, remaining: ${fixed.remaining.length}`);
time("lintHtml (fixed)", () => lintHtml(fixed.source));
