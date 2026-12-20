/* Bidi Lens — safe source fixes.
 *
 * The lint functions attach a non-enumerable `_fix` to findings they can
 * repair mechanically. This module applies those edits to the source text,
 * re-lints, and repeats until nothing fixable is left (a fix can expose the
 * next problem, e.g. adding dir="rtl" to a block reveals tokens inside it).
 *
 * Only fixes that cannot change the author's intent are attached:
 *   - wrap tokens/ranges in <bdi dir="ltr"> (text) or LRI/PDI (attributes)
 *   - close unclosed controls, remove stray closers
 *   - add dir="rtl" to an RTL page/block that inherits LTR
 *   - remove invalid dir attributes (browsers ignore them anyway)
 *   - replace physical CSS properties/values with logical equivalents
 *
 * Overrides, explicit dir="ltr" on <html>, and computed text-align are left
 * for a human to decide.
 */
import { lintHtml } from "./html.js";
import { lintCss } from "./css.js";
import { lintMarkdown } from "./markdown.js";
import { lintJsx } from "./jsx.js";

const MAX_PASSES = 5;

export function applyRuleConfig(findings, ruleConfig = {}) {
  const out = [];
  for (const finding of findings) {
    const override = ruleConfig[finding.rule];
    if (override === "off") continue;
    const copy = { ...finding };
    if (override) copy.severity = override;
    if (finding._fix) {
      Object.defineProperty(copy, "_fix", { value: finding._fix, enumerable: false });
    }
    out.push(copy);
  }
  return out;
}

export function lintByExt(source, ext, ruleConfig = {}, options = {}) {
  let findings;
  const opts = ext === ".vue" || ext === ".svelte"
    ? { ...options, sfc: true }
    : options;
  if (ext === ".css") findings = lintCss(source, opts);
  else if (ext === ".md" || ext === ".mdx") findings = lintMarkdown(source, opts);
  else if (ext === ".jsx" || ext === ".tsx") findings = lintJsx(source, opts);
  else findings = lintHtml(source, opts);
  return applyRuleConfig(findings, ruleConfig);
}

// Applies edits to the source without letting them overlap. Edits are applied
// from the end of the file backwards so earlier offsets stay valid. For
// zero-length inserts at the same position, original order is kept: closing
// nested controls applies the outer closer first, which puts the inner closer
// first in the output.
export function applyEdits(source, edits) {
  const ordered = edits
    .map((edit, order) => ({ edit, order }))
    .sort((a, b) => (b.edit.start - a.edit.start) ||
      (b.edit.end - a.edit.end) ||
      (a.order - b.order));

  const appliedDesc = [];
  let limit = Infinity;
  for (const { edit } of ordered) {
    if (edit.end > limit) continue;
    limit = edit.start;
    appliedDesc.push(edit);
  }

  // appliedDesc is in descending offset order; walk it backwards and build
  // the result in one pass (linear in source + replacement size) instead of
  // slicing the whole string once per edit, which is quadratic on large files.
  const applied = appliedDesc.slice().reverse();
  let out = "";
  let cursor = 0;
  for (const edit of applied) {
    out += source.slice(cursor, edit.start) + edit.replacement;
    cursor = Math.max(cursor, edit.end);
  }
  out += source.slice(cursor);
  return { text: out, applied: applied };
}

export function fixSource(source, ext, ruleConfig = {}, options = {}) {
  let current = source;
  const applied = [];

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const findings = lintByExt(current, ext, ruleConfig, options);
    const edits = [];
    for (const finding of findings) {
      if (!finding._fix) continue;
      edits.push({ ...finding._fix, rule: finding.rule });
    }
    if (!edits.length) break;

    const result = applyEdits(current, edits);
    if (result.text === current) break;
    applied.push(...result.applied);
    current = result.text;
  }

  return {
    source: current,
    applied,
    remaining: lintByExt(current, ext, ruleConfig, options)
  };
}
