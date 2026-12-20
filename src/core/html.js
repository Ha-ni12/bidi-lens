/* Bidi Lens — static HTML analysis.
 *
 * A tolerant tokenizer and tree builder, not a spec-complete HTML parser. It
 * only needs to know where text lives, which direction it inherits, and where
 * a finding sits in the source. The live DOM path (extension) is the accurate
 * mode; this is the one that runs in CI.
 */
import { BidiLens } from "./browser.js";
import { lintCss, lintInlineStyle } from "./css.js";
import { applySuppressions } from "./suppressions.js";

const chars = BidiLens.chars;
const rules = BidiLens.rules;

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr"
]);

const RAW_TAGS = new Set([
  "script", "style", "textarea", "title", "xmp", "iframe", "noembed",
  "noframes", "plaintext"
]);

const SKIP_TEXT_TAGS = new Set([
  "head", "script", "style", "noscript", "template", "title", "textarea"
]);

const CODE_TAGS = new Set(["pre", "code", "kbd", "samp"]);

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "body", "caption", "dd",
  "details", "dialog", "div", "dl", "dt", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup",
  "hr", "html", "legend", "li", "main", "nav", "ol", "p", "pre", "section",
  "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul"
]);

// Starting one of these while a <p> is open implicitly closes the <p>.
const P_CLOSERS = new Set([
  "address", "article", "aside", "blockquote", "details", "div", "dl",
  "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3",
  "h4", "h5", "h6", "header", "hgroup", "hr", "main", "menu", "nav", "ol",
  "p", "pre", "section", "table", "ul"
]);

// Visual text surfaces. aria-label is deliberately excluded: it is spoken,
// not rendered, so bidi reordering does not apply to it.
const TEXT_ATTRS = ["placeholder", "title", "alt"];

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
  copy: "\u00a9", hellip: "\u2026", mdash: "\u2014", ndash: "\u2013",
  lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
  times: "\u00d7", middot: "\u00b7", lrm: "\u200e", rlm: "\u200f"
};

function isNameChar(ch) {
  return /[A-Za-z0-9:-]/.test(ch);
}

function isNameStart(ch) {
  return /[A-Za-z]/.test(ch);
}

// Decodes character references and keeps a map from every decoded code unit
// back to its raw offset. Findings and fixes use the raw offsets, so a token
// next to entities like &ndash; still points at the exact source characters.
function decodeEntitiesWithMap(raw) {
  const map = [];
  let out = "";
  let last = 0;
  const re = /&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g;
  let match;

  function appendRaw(text, rawStart) {
    for (let k = 0; k < text.length; k++) map.push(rawStart + k);
    out += text;
  }

  while ((match = re.exec(raw))) {
    appendRaw(raw.slice(last, match.index), last);

    const body = match[1];
    let replacement = null;
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        try {
          replacement = String.fromCodePoint(code);
        } catch {
          replacement = null;
        }
      }
    } else if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body)) {
      replacement = NAMED_ENTITIES[body];
    }

    if (replacement === null) {
      appendRaw(match[0], match.index);
    } else {
      for (let k = 0; k < replacement.length; k++) map.push(match.index);
      out += replacement;
    }
    last = match.index + match[0].length;
  }

  appendRaw(raw.slice(last), last);
  map.push(raw.length);
  return { text: out, map };
}

function decodeEntities(text) {
  return decodeEntitiesWithMap(text).text;
}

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

function getAttr(el, name) {
  if (!el || el.type !== "element") return null;
  for (let i = 0; i < el.attrs.length; i++) {
    if (el.attrs[i].name === name) return el.attrs[i];
  }
  return null;
}

function attrValue(el, name) {
  const attr = getAttr(el, name);
  return attr ? attr.value : null;
}

function hasAttr(el, name) {
  return !!getAttr(el, name);
}

function findRawClose(lowerSource, tag, from) {
  const needle = "</" + tag;
  let index = lowerSource.indexOf(needle, from);
  while (index !== -1) {
    const after = lowerSource[index + needle.length];
    if (after === undefined || after === ">" || /\s/.test(after)) return index;
    index = lowerSource.indexOf(needle, index + 2);
  }
  return -1;
}

function parse(source) {
  const lowerSource = source.toLowerCase();
  const root = {
    type: "root",
    tag: null,
    attrs: [],
    children: [],
    parent: null,
    start: 0,
    end: source.length
  };
  const stack = [root];
  let i = 0;

  const top = () => stack[stack.length - 1];

  function addText(text, start) {
    if (!text) return;
    const parent = top();
    parent.children.push({
      type: "text",
      text,
      raw: text,
      start,
      end: start + text.length,
      parent
    });
  }

  function autoClose(name) {
    const current = top();
    if (current.type !== "element") return;
    if (current.tag === "p" && P_CLOSERS.has(name)) {
      stack.pop();
    } else if (current.tag === "li" && name === "li") {
      stack.pop();
    } else if ((current.tag === "td" || current.tag === "th") &&
               (name === "td" || name === "th" || name === "tr")) {
      stack.pop();
    } else if (current.tag === "tr" &&
               (name === "tr" || name === "tbody" || name === "thead" || name === "tfoot")) {
      stack.pop();
    } else if (current.tag === "option" && (name === "option" || name === "optgroup")) {
      stack.pop();
    }
  }

  function closeTag(name) {
    for (let k = stack.length - 1; k >= 1; k--) {
      if (stack[k].tag === name) {
        stack.length = k;
        return;
      }
    }
  }

  while (i < source.length) {
    if (source[i] !== "<") {
      let j = source.indexOf("<", i);
      if (j === -1) j = source.length;
      addText(source.slice(i, j), i);
      i = j;
      continue;
    }

    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }

    if (source.startsWith("<![CDATA[", i)) {
      const end = source.indexOf("]]>", i + 9);
      i = end === -1 ? source.length : end + 3;
      continue;
    }

    if (source[i + 1] === "!" || source[i + 1] === "?") {
      const end = source.indexOf(">", i + 2);
      i = end === -1 ? source.length : end + 1;
      continue;
    }

    if (source[i + 1] === "/") {
      let j = i + 2;
      while (j < source.length && isNameChar(source[j])) j++;
      const name = source.slice(i + 2, j).toLowerCase();
      const end = source.indexOf(">", j);
      i = end === -1 ? source.length : end + 1;
      closeTag(name);
      continue;
    }

    if (isNameStart(source[i + 1])) {
      const tagStart = i;
      let j = i + 1;
      while (j < source.length && isNameChar(source[j])) j++;
      const name = source.slice(i + 1, j).toLowerCase();
      const attrs = [];
      let selfClose = false;

      while (j < source.length) {
        while (j < source.length && /\s/.test(source[j])) j++;
        if (j >= source.length) break;
        if (source[j] === ">") {
          j++;
          break;
        }
        if (source[j] === "/" && source[j + 1] === ">") {
          selfClose = true;
          j += 2;
          break;
        }
        if (source[j] === "/") {
          j++;
          continue;
        }

        const attrStart = j;
        let attrName = "";
        while (j < source.length && !/[\s=/>]/.test(source[j])) {
          attrName += source[j];
          j++;
        }
        if (!attrName) {
          j++;
          continue;
        }

        while (j < source.length && /\s/.test(source[j])) j++;

        let value = null;
        let valueStart = -1;
        if (source[j] === "=") {
          j++;
          while (j < source.length && /\s/.test(source[j])) j++;
          const quote = source[j];
          if (quote === '"' || quote === "'") {
            j++;
            valueStart = j;
            const valueFrom = j;
            while (j < source.length && source[j] !== quote) j++;
            value = source.slice(valueFrom, j);
            if (j < source.length) j++;
          } else {
            valueStart = j;
            const valueFrom = j;
            while (j < source.length && !/[\s>]/.test(source[j])) j++;
            value = source.slice(valueFrom, j);
          }
        }

        attrs.push({
          name: attrName.toLowerCase(),
          value,
          valueStart,
          start: attrStart,
          end: j
        });
      }

      const node = {
        type: "element",
        tag: name,
        attrs,
        children: [],
        parent: null,
        start: tagStart,
        end: j,
        selfClose
      };

      autoClose(name);
      const parent = top();
      node.parent = parent;
      parent.children.push(node);

      if (!VOID_TAGS.has(name) && !selfClose) stack.push(node);
      i = j;

      if (RAW_TAGS.has(name)) {
        const close = findRawClose(lowerSource, name, i);
        const contentEnd = close === -1 ? source.length : close;
        if (contentEnd > i) {
          node.children.push({
            type: "text",
            text: source.slice(i, contentEnd),
            raw: source.slice(i, contentEnd),
            start: i,
            end: contentEnd,
            parent: node,
            rawText: true
          });
        }
        i = close === -1 ? source.length : close;
      }
      continue;
    }

    // A stray "<" is text.
    addText("<", i);
    i++;
  }

  return { root };
}

function textContent(node, cache) {
  if (node.type === "text") return node.rawText ? "" : node.text;
  if (node.type !== "element" && node.type !== "root") return "";
  if (cache && cache.has(node)) return cache.get(node);
  if (node.type === "element") {
    if (SKIP_TEXT_TAGS.has(node.tag)) return "";
    if (hasAttr(node, "hidden")) return "";
  }
  let out = "";
  for (let i = 0; i < node.children.length; i++) {
    out += textContent(node.children[i], cache);
  }
  if (cache) cache.set(node, out);
  return out;
}

function resolveDirs(node, inheritedDir, inheritedExplicit, cache) {
  if (node.type === "element") {
    const dirAttr = getAttr(node, "dir");
    let dir = inheritedDir;
    let explicit = null;

    if (dirAttr) {
      const value = String(dirAttr.value || "").toLowerCase();
      if (value === "ltr" || value === "rtl") {
        dir = value;
        explicit = value;
      } else if (value === "auto") {
        dir = chars.firstStrongDir(textContent(node, cache)) || inheritedDir;
        explicit = "auto";
      } else {
        explicit = value;
      }
    }

    // Setting dir on <html> is a page-wide default, not a decision about a
    // specific block, so it does not count as an explicit direction.
    node._dir = dir;
    node._explicitDir = explicit;
    node._explicitAncestor = inheritedExplicit || (!!dirAttr && node.tag !== "html");
  }

  if (node.children) {
    const childDir = node.type === "element" ? node._dir : inheritedDir;
    const childExplicit = node.type === "element" ? node._explicitAncestor : inheritedExplicit;
    for (let i = 0; i < node.children.length; i++) {
      resolveDirs(node.children[i], childDir, childExplicit, cache);
    }
  }
}

function findFirstElement(node, tag) {
  if (node.type === "element" && node.tag === tag) return node;
  if (!node.children) return null;
  for (let i = 0; i < node.children.length; i++) {
    const found = findFirstElement(node.children[i], tag);
    if (found) return found;
  }
  return null;
}

function hasAncestorTag(node, tags) {
  for (let n = node; n && n.type === "element"; n = n.parent) {
    if (tags.has(n.tag)) return true;
  }
  return false;
}

function hasHiddenAncestor(node) {
  for (let n = node; n && n.type === "element"; n = n.parent) {
    if (hasAttr(n, "hidden")) return true;
  }
  return false;
}

function isCodeLike(node) {
  for (let n = node; n && n.type === "element"; n = n.parent) {
    if (CODE_TAGS.has(n.tag)) return true;
    if (hasAttr(n, "contenteditable")) return true;
  }
  return false;
}

function hasDirBelow(node, block) {
  for (let n = node; n && n !== block; n = n.parent) {
    if (n.type === "element" && getAttr(n, "dir")) return true;
  }
  return false;
}

function nearestBlock(node) {
  for (let n = node; n && n.type === "element"; n = n.parent) {
    if (BLOCK_TAGS.has(n.tag)) return n;
  }
  return null;
}

function findTagEnd(source, start) {
  let quote = null;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function closeControlFor(control) {
  return control === "LRE" || control === "RLE" || control === "LRO" || control === "RLO"
    ? "\u202c"
    : "\u2069";
}

function addDirFix(source, tagStart, tag) {
  const end = findTagEnd(source, tagStart);
  if (end === -1) return null;
  const at = source[end - 1] === "/" ? end - 1 : end;
  return {
    start: at,
    end: at,
    replacement: " dir=\"rtl\"",
    description: `add dir="rtl" to <${tag}>`,
    i18n: { key: "add-dir", params: { tag: tag } }
  };
}

// A fix for a finding inside a text surface (text node or attribute value).
// rawStart/rawEnd delimit the offending token or control in the source;
// surfaceEnd is where an unclosed control should be closed.
function surfaceFix(f, source, rawStart, rawEnd, surfaceEnd, inAttribute, options) {
  if (f.rule === "bidi-controls") {
    if (f.controlKind === "unclosed") {
      return {
        start: surfaceEnd,
        end: surfaceEnd,
        replacement: closeControlFor(f.control),
        description: `close ${f.control} at the end of the text`,
        i18n: { key: "close-control", params: { control: f.control } }
      };
    }
    if (f.controlKind === "unmatched-close") {
      return {
        start: rawStart,
        end: rawEnd,
        replacement: "",
        description: `remove stray ${f.control}`,
        i18n: { key: "remove-control", params: { control: f.control } }
      };
    }
    return null;
  }

  // flipped-range is reported only by default: with a neutral dash the range
  // follows the paragraph direction, which is the natural reading order in
  // RTL text. `options.fixRanges` opts into pinning it to LTR.
  if (f.rule === "unisolated-token" || f.rule === "flipped-number" ||
      (f.rule === "flipped-range" && options && options.fixRanges)) {
    const raw = source.slice(rawStart, rawEnd);
    if (inAttribute) {
      return {
        start: rawStart,
        end: rawEnd,
        replacement: "\u2066" + raw + "\u2069",
        description: `isolate ${raw} with U+2066/U+2069`,
        i18n: { key: "isolate-attr", params: { token: raw } }
      };
    }
    return {
      start: rawStart,
      end: rawEnd,
      replacement: "<bdi dir=\"ltr\">" + raw + "</bdi>",
      description: `wrap ${raw} in <bdi dir="ltr">`,
      i18n: { key: "wrap-bdi", params: { token: raw } }
    };
  }

  return null;
}

function toFinding(f, source, lineStarts, index, extra) {
  const pos = positionAt(lineStarts, Math.max(0, Math.min(index, source.length)));
  const lineText = lineAt(source, lineStarts, pos.line);
  const finding = {
    rule: f.rule,
    severity: f.severity,
    message: f.message,
    suggestion: f.suggestion,
    line: pos.line,
    column: pos.column,
    endColumn: pos.column + (f.length || 0),
    text: lineText,
    token: (extra && extra.token) || f.token || null
  };
  if (f.control) {
    finding.control = f.control;
    finding.controlKind = f.controlKind;
  }
  if (extra && extra.fields) {
    Object.assign(finding, extra.fields);
  }
  if (extra && extra.fix) {
    Object.defineProperty(finding, "_fix", { value: extra.fix, enumerable: false });
  }
  return finding;
}

function cssFields(cf) {
  const fields = { selector: cf.selector || null };
  if (cf.cssProp !== undefined) fields.cssProp = cf.cssProp;
  if (cf.cssValue !== undefined) fields.cssValue = cf.cssValue;
  if (cf.cssLogical !== undefined) fields.cssLogical = cf.cssLogical;
  return fields;
}

const SFC_SKIP_TEXT_TAGS = new Set(
  [...SKIP_TEXT_TAGS].filter((tag) => tag !== "template")
);

function lintHtml(source, options = {}) {
  const skipTextTags = options.sfc ? SFC_SKIP_TEXT_TAGS : SKIP_TEXT_TAGS;
  const lineStarts = computeLineStarts(source);
  const doc = parse(source);
  const cache = new WeakMap();
  resolveDirs(doc.root, "ltr", false, cache);

  const findings = [];

  const html = findFirstElement(doc.root, "html");
  let pageError = false;
  if (html) {
    const lang = attrValue(html, "lang");
    const dirAttr = getAttr(html, "dir");
    const dir = String(dirAttr ? dirAttr.value || "" : "").toLowerCase();
    if (lang && chars.isRTLScriptLang(lang) && dir !== "rtl" && dir !== "auto") {
      pageError = true;
      const detail = dir === "ltr"
        ? "dir=\"ltr\" is set on <html>."
        : "no dir is set on <html>.";
      // Only the missing-dir case is fixed automatically. An explicit
      // dir="ltr" on an Arabic page may be deliberate; leave it to a human.
      const fix = dirAttr ? null : addDirFix(source, html.start, "html");
      findings.push(toFinding({
        rule: "page-direction",
        severity: "error",
        message: `The page language is "${lang}", but ${detail} The page renders left-to-right.`,
        suggestion: "Set dir=\"rtl\" on <html>.",
        length: 0
      }, source, lineStarts, html.start, {
        fix,
        fields: { lang, dirDetail: dir === "ltr" ? "ltr" : "missing" }
      }));
    }
  }

  const blockTexts = new Map();
  const blockTextCache = new WeakMap();

  // Whether the surrounding block contains RTL text at all. A token alone in
  // an RTL block has nothing to reorder against; a token next to Arabic text
  // does, even when the token is its own text node.
  function blockHasRTL(block) {
    if (!block) return false;
    if (!blockTextCache.has(block)) {
      blockTextCache.set(block, chars.hasRTL(textContent(block, cache)));
    }
    return blockTextCache.get(block);
  }

  function visit(node) {
    if (node.type === "element") {
      const dirAttr = getAttr(node, "dir");
      if (dirAttr) {
        const value = String(dirAttr.value || "").toLowerCase();
        if (value !== "ltr" && value !== "rtl" && value !== "auto") {
          // Browsers ignore an invalid dir value, so removing the attribute
          // changes nothing visually; it just makes the source honest.
          let removeStart = dirAttr.start;
          while (removeStart > node.start && /\s/.test(source[removeStart - 1])) removeStart--;
          findings.push(toFinding({
            rule: "invalid-dir",
            severity: "warning",
            message: dirAttr.value == null
              ? "The dir attribute has no value."
              : `dir="${dirAttr.value}" is not a valid direction.`,
            suggestion: "Use dir=\"ltr\", dir=\"rtl\", or dir=\"auto\".",
            length: 0
          }, source, lineStarts, dirAttr.start, {
            fix: {
              start: removeStart,
              end: dirAttr.end,
              replacement: "",
              description: dirAttr.value == null
                ? "remove the empty dir attribute"
                : `remove invalid dir="${dirAttr.value}"`,
              i18n: dirAttr.value == null
                ? { key: "remove-empty-dir" }
                : { key: "remove-invalid-dir", params: { value: dirAttr.value } }
            },
            fields: { dirValue: dirAttr.value }
          }));
        }
      }

      for (let a = 0; a < TEXT_ATTRS.length; a++) {
        const attr = getAttr(node, TEXT_ATTRS[a]);
        if (!attr || !attr.value) continue;
        const decoded = decodeEntitiesWithMap(attr.value);
        const result = rules.evaluateTextSurface({
          text: decoded.text,
          dir: node._dir || "ltr",
          kind: "attr"
        });
        const base = attr.valueStart;
        const surfaceEnd = base + attr.value.length;
        for (let r = 0; r < result.length; r++) {
          const f = result[r];
          const rawStart = base + decoded.map[f.index];
          const rawEnd = base + decoded.map[f.index + (f.length || 0)];
          findings.push(toFinding(f, source, lineStarts, rawStart, {
            token: f.token,
            fix: surfaceFix(f, source, rawStart, rawEnd, surfaceEnd, true, options)
          }));
        }
      }

      // Inline style="..." on an element whose resolved direction is RTL.
      const styleAttr = getAttr(node, "style");
      if (styleAttr && styleAttr.value && !hasHiddenAncestor(node)) {
        const decodedStyle = decodeEntitiesWithMap(styleAttr.value);
        const idAttr = getAttr(node, "id");
        const selector = node.tag + (idAttr && idAttr.value ? "#" + idAttr.value : "") + "[style]";
        const cssFindings = lintInlineStyle(decodedStyle.text, {
          dir: node._dir || "ltr",
          selector
        });
        const cssStarts = computeLineStarts(decodedStyle.text);
        for (const cf of cssFindings) {
          const cssOffset = cssStarts[cf.line - 1] + cf.column - 1;
          const mapIndex = Math.min(cssOffset, decodedStyle.map.length - 1);
          const rawStart = styleAttr.valueStart + decodedStyle.map[mapIndex];
          let fix = null;
          if (cf._fix) {
            const sIdx = Math.min(cf._fix.start, decodedStyle.map.length - 1);
            const eIdx = Math.min(cf._fix.end, decodedStyle.map.length - 1);
            fix = {
              ...cf._fix,
              start: styleAttr.valueStart + decodedStyle.map[sIdx],
              end: styleAttr.valueStart + decodedStyle.map[eIdx]
            };
          }
          findings.push(toFinding(cf, source, lineStarts, rawStart, {
            fix,
            fields: cssFields(cf)
          }));
        }
      }

      // <style> blocks: RTL-scoped CSS rules inside the document.
      if (node.tag === "style" && !hasAncestorTag(node.parent, new Set(["template", "noscript"]))) {
        const rawChild = node.children && node.children.find(
          (child) => child.type === "text" && child.rawText
        );
        if (rawChild && rawChild.text) {
          const cssText = rawChild.text;
          const cssFindings = lintCss(cssText);
          const cssStarts = computeLineStarts(cssText);
          for (const cf of cssFindings) {
            const cssOffset = cssStarts[cf.line - 1] + cf.column - 1;
            const absIndex = rawChild.start + cssOffset;
            let fix = null;
            if (cf._fix) {
              fix = {
                ...cf._fix,
                start: cf._fix.start + rawChild.start,
                end: cf._fix.end + rawChild.start
              };
            }
            findings.push(toFinding(cf, source, lineStarts, absIndex, {
              fix,
              fields: cssFields(cf)
            }));
          }
        }
      }
    }

    if (node.type === "text" && node.text.trim()) {
      const parent = node.parent;
      const skipped = !parent ||
        hasAncestorTag(parent, skipTextTags) ||
        hasHiddenAncestor(parent);

      if (!skipped) {
        const decoded = decodeEntitiesWithMap(node.text);
        const text = decoded.text;
        const block = nearestBlock(parent);
        const result = rules.evaluateTextSurface({
          text,
          dir: parent._dir || "ltr",
          kind: isCodeLike(parent) ? "code" : "inline",
          blockHasRTL: blockHasRTL(block)
        });
        const surfaceEnd = node.start + node.text.length;
        for (let r = 0; r < result.length; r++) {
          const f = result[r];
          const rawStart = node.start + decoded.map[f.index];
          const rawEnd = node.start + decoded.map[f.index + (f.length || 0)];
          findings.push(toFinding(f, source, lineStarts, rawStart, {
            token: f.token,
            fix: surfaceFix(f, source, rawStart, rawEnd, surfaceEnd, false, options)
          }));
        }

        if (!pageError) {
          // Text inside a descendant that sets its own dir is already handled
          // on its own terms; counting it here would judge a container by
          // its children's independently directed text.
          if (block && !isCodeLike(block) && !hasDirBelow(parent, block)) {
            if (!blockTexts.has(block)) blockTexts.set(block, []);
            blockTexts.get(block).push(text);
          }
        }
      }
    }

    if (node.children) {
      for (let i = 0; i < node.children.length; i++) visit(node.children[i]);
    }
  }

  visit(doc.root);

  if (!pageError) {
    for (const [block, texts] of blockTexts) {
      const result = rules.evaluateBlock({
        text: texts.join(" "),
        dir: block._dir || "ltr",
        kind: isCodeLike(block) ? "code" : "block",
        explicitAncestor: !!block._explicitAncestor
      });
      for (let r = 0; r < result.length; r++) {
        findings.push(toFinding(result[r], source, lineStarts, block.start, {
          fix: addDirFix(source, block.start, block.tag)
        }));
      }
    }
  }

  findings.sort((a, b) => a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
  return applySuppressions(findings, source, "html");
}

export { lintHtml, parse, decodeEntities, decodeEntitiesWithMap };
