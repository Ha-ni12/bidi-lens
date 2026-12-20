/* Bidi Lens ? shared config parsing (bidi-lens.config.json).
 *
 * Used by the CLI and the VS Code extension so both read the same file the
 * same way. Throws plain Errors with user-facing messages; callers add their
 * own file/prefix context.
 */
import { BidiLens } from "./browser.js";

export function normalizeRuleValue(value) {
  const v = String(value).toLowerCase();
  if (v === "off" || v === "0" || v === "false") return "off";
  if (v === "warning" || v === "warn" || v === "1") return "warning";
  if (v === "error" || v === "2") return "error";
  return null;
}

export function parseConfig(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("must be a JSON object");
  }

  const ignores = Array.isArray(data.ignore) ? data.ignore.map(String) : [];
  const rules = {};
  if (data.rules && typeof data.rules === "object" && !Array.isArray(data.rules)) {
    for (const [rule, value] of Object.entries(data.rules)) {
      const normalized = normalizeRuleValue(value);
      if (!normalized) {
        throw new Error(`Unknown severity for rule "${rule}": ${value}`);
      }
      if (!Object.prototype.hasOwnProperty.call(BidiLens.rules.RULE_META, rule)) {
        throw new Error(
          `Unknown rule "${rule}". Valid rules: ${Object.keys(BidiLens.rules.RULE_META).join(", ")}`
        );
      }
      rules[rule] = normalized;
    }
  }

  let language = null;
  if (data.language != null) {
    if (data.language !== "en" && data.language !== "ar") {
      throw new Error(`language must be "en" or "ar", got "${data.language}"`);
    }
    language = data.language;
  }

  let maxWarnings = -1;
  if (data.maxWarnings != null) {
    const n = Number(data.maxWarnings);
    if (!Number.isFinite(n) || n < -1) {
      throw new Error("maxWarnings must be -1 or a non-negative number");
    }
    maxWarnings = n;
  }

  let fixRanges = false;
  if (data.fixRanges != null) {
    if (typeof data.fixRanges !== "boolean") {
      throw new Error("fixRanges must be true or false");
    }
    fixRanges = data.fixRanges;
  }

  let baseline = null;
  if (data.baseline != null) {
    if (typeof data.baseline !== "string" || !data.baseline.trim()) {
      throw new Error("baseline must be a file path");
    }
    baseline = data.baseline;
  }

  return { ignores, rules, maxWarnings, language, fixRanges, baseline };
}

export function parseConfigText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`invalid JSON: ${err.message}`);
  }
  return parseConfig(data);
}
