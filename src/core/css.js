/* Bidi Lens — CSS rules for explicit RTL scopes.
 *
 * This is deliberately narrow: it only looks at rules the author scoped to
 * RTL (:dir(rtl), [dir="rtl"], [lang="ar"], ...). General physical-property
 * migration is already covered well by rtl-lint and bidi-guard.
 */
import { BidiLens } from "./browser.js";
import { applySuppressions } from "./suppressions.js";

const rules = BidiLens.rules;

// In an RTL scope, physical left is the inline-END side and physical right is
// the inline-START side. The suggestions follow that mapping.
const PHYSICAL_PROPS = {
  "margin-left": "margin-inline-end",
  "margin-right": "margin-inline-start",
  "padding-left": "padding-inline-end",
  "padding-right": "padding-inline-start",
  "border-left": "border-inline-end",
  "border-right": "border-inline-start",
  "border-left-width": "border-inline-end-width",
  "border-right-width": "border-inline-start-width",
  "border-left-style": "border-inline-end-style",
  "border-right-style": "border-inline-start-style",
  "border-left-color": "border-inline-end-color",
  "border-right-color": "border-inline-start-color",
  "border-top-left-radius": "border-start-end-radius",
  "border-top-right-radius": "border-start-start-radius",
  "border-bottom-left-radius": "border-end-end-radius",
  "border-bottom-right-radius": "border-end-start-radius",
  left: "inset-inline-end",
  right: "inset-inline-start",
  "scroll-margin-left": "scroll-margin-inline-end",
  "scroll-margin-right": "scroll-margin-inline-start",
  "scroll-padding-left": "scroll-padding-inline-end",
  "scroll-padding-right": "scroll-padding-inline-start"
};

const PHYSICAL_VALUES = {
  "text-align": { left: "end", right: "start" },
  float: { left: "inline-end", right: "inline-start" },
  clear: { left: "inline-end", right: "inline-start" }
};

const RTL_SELECTOR_RE = new RegExp(
  ":dir\\(\\s*rtl\\s*\\)" +
  "|\\[\\s*dir\\s*=\\s*[\"']?rtl[\"']?(?:\\s+[is])?\\s*\\]" +
  "|:lang\\(\\s*(?:ar|he|fa|ur|ps|sd|yi)\\b" +
  "|\\[\\s*lang\\s*[|^$*~]?=\\s*[\"']?(?:ar|he|fa|ur|ps|sd|yi)\\b",
  "i"
);

function computeLineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function positionAt(lineStarts, index) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: index - lineStarts[lo] + 1 };
}

function lineAt(source, lineStarts, line) {
  const start = lineStarts[line - 1];
  const end = line < lineStarts.length ? lineStarts[line] - 1 : source.length;
  return source.slice(start, end).replace(/\r$/, "");
}

function skipComment(source, i) {
  const end = source.indexOf("*/", i + 2);
  return end === -1 ? source.length : end + 2;
}

function skipString(source, i) {
  const quote = source[i];
  let j = i + 1;
  while (j < source.length) {
    if (source[j] === "\\") {
      j += 2;
      continue;
    }
    if (source[j] === quote) return j + 1;
    j++;
  }
  return source.length;
}

function stripComments(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      out += " ";
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

function findMatchingBrace(source, open, end) {
  let depth = 0;
  for (let i = open; i < end; i++) {
    if (source[i] === "/" && source[i + 1] === "*") {
      i = skipComment(source, i) - 1;
      continue;
    }
    if (source[i] === '"' || source[i] === "'") {
      i = skipString(source, i) - 1;
      continue;
    }
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return end;
}

function makeFinding(rule, message, suggestion, source, lineStarts, index, selector, fix, fields) {
  const meta = rules.RULE_META[rule] || { severity: "warning" };
  const pos = positionAt(lineStarts, index);
  const finding = {
    rule,
    severity: meta.severity,
    message,
    suggestion,
    line: pos.line,
    column: pos.column,
    endColumn: pos.column,
    text: lineAt(source, lineStarts, pos.line),
    token: null,
    selector: selector || null
  };
  if (fields) Object.assign(finding, fields);
  if (fix) Object.defineProperty(finding, "_fix", { value: fix, enumerable: false });
  return finding;
}

function handleDeclaration(text, offset, selector, source, lineStarts, findings) {
  const colon = text.indexOf(":");
  if (colon === -1) return;
  const rawProp = text.slice(0, colon).trim();
  const prop = rawProp.toLowerCase();
  const value = text.slice(colon + 1).trim();
  if (!prop || prop.startsWith("--")) return;

  const propIndex = offset + text.indexOf(rawProp);

  if (Object.prototype.hasOwnProperty.call(PHYSICAL_PROPS, prop)) {
    const logical = PHYSICAL_PROPS[prop];
    findings.push(makeFinding(
      "physical-css",
      `\`${prop}\` is pinned to a physical side. In an RTL scope, \`${logical}\` follows the reading direction.`,
      `Use \`${logical}\`.`,
      source, lineStarts, propIndex, selector,
      {
        start: propIndex,
        end: propIndex + rawProp.length,
        replacement: logical,
        description: `replace \`${prop}\` with \`${logical}\``,
        i18n: { key: "css-replace", params: { from: prop, to: logical } }
      },
      { cssProp: prop, cssValue: null, cssLogical: logical }
    ));
    return;
  }

  const values = PHYSICAL_VALUES[prop];
  if (!values) return;
  const first = value.toLowerCase().match(/^(left|right)\b/);
  if (!first) return;
  const logicalValue = values[first[1]];
  let valueAt = colon + 1;
  while (valueAt < text.length && /\s/.test(text[valueAt])) valueAt++;
  const valueIndex = offset + valueAt;
  findings.push(makeFinding(
    "physical-css",
    `\`${prop}: ${first[1]}\` is pinned to a physical side. In an RTL scope, use the logical side.`,
    `Use \`${prop}: ${logicalValue}\`.`,
    source, lineStarts, propIndex, selector,
    {
      start: valueIndex,
      end: valueIndex + first[1].length,
      replacement: logicalValue,
      description: `replace \`${prop}: ${first[1]}\` with \`${prop}: ${logicalValue}\``,
      i18n: {
        key: "css-replace",
        params: { from: `${prop}: ${first[1]}`, to: `${prop}: ${logicalValue}` }
      }
    },
    { cssProp: prop, cssValue: first[1], cssLogical: logicalValue }
  ));
}

function parseDeclarations(source, start, end, selector, lineStarts, findings) {
  let i = start;
  let declStart = start;

  while (i < end) {
    if (source[i] === "/" && source[i + 1] === "*") {
      i = skipComment(source, i);
      continue;
    }
    if (source[i] === '"' || source[i] === "'") {
      i = skipString(source, i);
      continue;
    }
    if (source[i] === ";") {
      handleDeclaration(source.slice(declStart, i), declStart, selector, source, lineStarts, findings);
      declStart = i + 1;
      i++;
      continue;
    }
    if (source[i] === "{") {
      // CSS nesting: skip the nested block, then continue with declarations.
      i = findMatchingBrace(source, i, end) + 1;
      declStart = i;
      continue;
    }
    i++;
  }

  handleDeclaration(source.slice(declStart, end), declStart, selector, source, lineStarts, findings);
}

function parseRules(source, start, end, lineStarts, findings) {
  let i = start;
  let segStart = start;

  while (i < end) {
    if (source[i] === "/" && source[i + 1] === "*") {
      i = skipComment(source, i);
      continue;
    }
    if (source[i] === '"' || source[i] === "'") {
      i = skipString(source, i);
      continue;
    }
    if (source[i] === "{") {
      const rawSelector = source.slice(segStart, i);
      const selector = stripComments(rawSelector).trim();
      const blockEnd = findMatchingBrace(source, i, end);

      if (selector.startsWith("@")) {
        if (/^@(media|supports|layer|container|document|scope|starting-style)\b/i.test(selector)) {
          parseRules(source, i + 1, blockEnd, lineStarts, findings);
        }
      } else if (selector && RTL_SELECTOR_RE.test(selector)) {
        parseDeclarations(source, i + 1, blockEnd, selector, lineStarts, findings);
      }

      i = blockEnd + 1;
      segStart = i;
      continue;
    }
    if (source[i] === "}") {
      i++;
      segStart = i;
      continue;
    }
    i++;
  }
}

function lintCss(source, options = {}) {
  const lineStarts = computeLineStarts(source);
  const findings = [];
  parseRules(source, 0, source.length, lineStarts, findings);
  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return applySuppressions(findings, source, "css");
}

// Inline style="..." declarations have no selector of their own; they are in
// an RTL scope when the element's resolved direction is rtl.
function lintInlineStyle(text, options = {}) {
  if (!text || options.dir !== "rtl") return [];
  const lineStarts = computeLineStarts(text);
  const findings = [];
  parseDeclarations(text, 0, text.length, options.selector || "style", lineStarts, findings);
  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return findings;
}

export { lintCss, lintInlineStyle };
