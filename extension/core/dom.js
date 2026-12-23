/* Bidi Lens — live DOM analysis (extension only).
 *
 * The static scanner in src/core/html.js guesses at direction from markup.
 * Here the browser has already resolved everything, so dir="auto", inherited
 * direction, computed text-align and actual visibility are all exact.
 *
 * Findings are plain objects with an `id`; the DOM nodes themselves are kept
 * in module state so the popup can scroll to and highlight a finding without
 * serialising elements across the extension boundary.
 */
(function (global) {
  "use strict";

  var NS = (global.BidiLens = global.BidiLens || {});
  var chars = NS.chars;
  var rules = NS.rules;

  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, TITLE: 1, TEXTAREA: 1,
    HEAD: 1, META: 1, LINK: 1
  };
  var CODE_TAGS = { PRE: 1, CODE: 1, KBD: 1, SAMP: 1 };
  var TEXT_ATTRS = ["placeholder", "title", "alt"];
  var BLOCK_DISPLAY = {
    block: 1, flex: 1, grid: 1, table: 1, "list-item": 1, "flow-root": 1,
    "table-cell": 1, "table-caption": 1
  };

  var state = {
    elements: new Map(),
    ranges: new Map(),
    targets: new Map(),
    findings: []
  };

  function viewOf(el) {
    var doc = el && el.ownerDocument;
    return (doc && doc.defaultView) || global;
  }

  function parentElementOf(node) {
    if (!node) return null;
    if (node.assignedSlot) return node.assignedSlot;
    if (node.parentElement) return node.parentElement;
    var parent = node.parentNode;
    return parent && parent.host ? parent.host : null;
  }

  function rootOf(node) {
    if (node && typeof node.getRootNode === "function") return node.getRootNode();
    return node && node.ownerDocument ? node.ownerDocument : document;
  }

  // Visits a root (document, element, text node or shadow root) in tree
  // order, descending into open shadow roots. Shadow roots are where custom
  // elements keep their rendered content, and querySelectorAll() cannot see
  // past their boundary.
  // Like Node.contains(), but crosses shadow boundaries: a host contains the
  // nodes its open shadow root renders. Node.contains() stops at the shadow
  // root, which would keep both a host and its shadow text in the root list.
  function containsScoped(ancestor, node) {
    for (var n = node; n;) {
      if (n === ancestor) return true;
      if (n.nodeType === 3) n = n.parentNode;
      else if (n.nodeType === 11) n = n.host || null;
      else if (n.parentNode) n = n.parentNode;
      else n = n.host || null;
    }
    return false;
  }

  function collectScoped(root, texts, elements) {
    function walkChildren(parent) {
      for (var child = parent.firstChild; child; child = child.nextSibling) walk(child);
    }
    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        if (texts) texts.push(node);
        return;
      }
      if (node.nodeType === 1) {
        if (elements) elements.push(node);
        if (node.shadowRoot) walkChildren(node.shadowRoot);
        walkChildren(node);
        return;
      }
      if (node.nodeType === 9 || node.nodeType === 11) walkChildren(node);
    }
    walk(root);
  }

  function allElements() {
    var elements = [];
    if (document.documentElement) collectScoped(document.documentElement, null, elements);
    return elements;
  }

  function styleOf(el, cache) {
    var style = cache.get(el);
    if (!style) {
      style = viewOf(el).getComputedStyle(el);
      cache.set(el, style);
    }
    return style;
  }

  function isVisible(el, cache) {
    if (!el || el.nodeType !== 1) return false;
    var style = styleOf(el, cache);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (typeof el.checkVisibility === "function") {
      return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    }
    return el.getClientRects().length > 0;
  }

  function isSkippedTag(el) {
    for (var n = el; n && n.nodeType === 1; n = parentElementOf(n)) {
      if (SKIP_TAGS[n.tagName]) return true;
    }
    return false;
  }

  function isSkipped(el) {
    for (var n = el; n && n.nodeType === 1; n = parentElementOf(n)) {
      if (SKIP_TAGS[n.tagName]) return true;
      if (n.hasAttribute("hidden")) return true;
      if (n.getAttribute("aria-hidden") === "true") return true;
    }
    return false;
  }

  function isCodeLike(el) {
    for (var n = el; n && n.nodeType === 1; n = parentElementOf(n)) {
      if (CODE_TAGS[n.tagName]) return true;
      if (n.isContentEditable) return true;
    }
    return false;
  }

  function nearestBlock(el, cache) {
    for (var n = el; n && n.nodeType === 1; n = parentElementOf(n)) {
      var display = styleOf(n, cache).display;
      if (BLOCK_DISPLAY[display]) return n;
    }
    return null;
  }

  function hasExplicitDir(el) {
    var html = document.documentElement;
    for (var n = el; n && n.nodeType === 1 && n !== html; n = parentElementOf(n)) {
      if (n.hasAttribute("dir")) return true;
    }
    return false;
  }

  function dirOf(el, cache) {
    return styleOf(el, cache).direction === "rtl" ? "rtl" : "ltr";
  }

  function ruleMeta(rule) {
    return rules.RULE_META[rule] || { severity: "warning" };
  }

  function pushFinding(list, rule, el, message, suggestion, extra) {
    var meta = ruleMeta(rule);
    var id = "bidi-" + list.length + "-" + rule;
    var finding = {
      id: id,
      rule: rule,
      severity: meta.severity,
      message: message,
      suggestion: suggestion,
      token: (extra && extra.token) || null,
      text: (extra && extra.text) || "",
      tag: el && el.tagName ? el.tagName.toLowerCase() : null,
      selector: (extra && extra.selector) || null
    };
    if (extra) {
      if (extra.control) {
        finding.control = extra.control;
        finding.controlKind = extra.controlKind;
      }
      if (extra.lang) {
        finding.lang = extra.lang;
        finding.dirDetail = extra.dirDetail || "missing";
      }
      if ("dirValue" in extra) finding.dirValue = extra.dirValue;
    }
    list.push(finding);
    if (el) state.elements.set(id, el);
    if (extra && extra.range) state.ranges.set(id, extra.range);
    if (extra && extra.fix) state.targets.set(id, extra.fix);
    return finding;
  }

  function describe(el) {
    if (!el || !el.tagName) return null;
    var out = el.tagName.toLowerCase();
    if (el.id) out += "#" + el.id;
    if (el.classList && el.classList.length) {
      out += "." + Array.prototype.slice.call(el.classList, 0, 2).join(".");
    }
    return out;
  }

  function tokenRange(node, start, length) {
    if (!length) return null;
    try {
      var range = node.ownerDocument.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + length);
      return range;
    } catch (err) {
      return null;
    }
  }

  function scanTextNode(node, list, cache) {
    var parent = parentElementOf(node);
    if (!parent) return;
    var text = node.nodeValue;
    if (!text || !text.trim()) return;

    var block = nearestBlock(parent, cache);
    var blockRTL = block ? chars.hasRTL(block.textContent || "") : false;
    var result = rules.evaluateTextSurface({
      text: text,
      dir: dirOf(parent, cache),
      kind: isCodeLike(parent) ? "code" : "inline",
      blockHasRTL: blockRTL
    });

    for (var i = 0; i < result.length; i++) {
      var f = result[i];
      var excerpt = text.slice(Math.max(0, f.index - 20), f.index + f.length + 20).trim();
      var fix = null;
      // flipped-range is report-only: RTL flow is a valid reading order.
      if (f.rule === "unisolated-token" || f.rule === "flipped-number") {
        fix = { kind: "text", node: node, start: f.index, end: f.index + f.length, action: "isolate" };
      } else if (f.rule === "bidi-controls") {
        fix = {
          kind: "text",
          node: node,
          start: f.index,
          end: f.index + 1,
          action: f.controlKind === "unclosed" ? "close" : "remove",
          control: f.control,
          controlKind: f.controlKind
        };
      }
      pushFinding(list, f.rule, parent, f.message, f.suggestion, {
        token: f.token,
        control: f.control,
        controlKind: f.controlKind,
        text: excerpt,
        selector: describe(parent),
        range: tokenRange(node, f.index, f.length),
        fix: fix
      });
    }
  }

  function eachMatching(elements, selector, fn) {
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      var match = false;
      try {
        match = el.matches(selector);
      } catch (err) {
        match = false;
      }
      if (match) fn(el);
    }
  }

  function scanAttributes(elements, list, cache) {
    eachMatching(elements, "[placeholder], [title], [alt]", function (el) {
      if (isSkipped(el) || !isVisible(el, cache)) return;
      for (var a = 0; a < TEXT_ATTRS.length; a++) {
        var name = TEXT_ATTRS[a];
        if (!el.hasAttribute(name)) continue;
        var text = el.getAttribute(name);
        if (!text) continue;
        var result = rules.evaluateTextSurface({
          text: text,
          dir: dirOf(el, cache),
          kind: "attr"
        });
        for (var r = 0; r < result.length; r++) {
          var f = result[r];
          var fix = null;
          if (f.rule === "unisolated-token" || f.rule === "flipped-number") {
            fix = { kind: "attr", el: el, attr: name, start: f.index, end: f.index + f.length, action: "isolate" };
          } else if (f.rule === "bidi-controls") {
            fix = {
              kind: "attr",
              el: el,
              attr: name,
              start: f.index,
              end: f.index + 1,
              action: f.controlKind === "unclosed" ? "close" : "remove",
              control: f.control,
              controlKind: f.controlKind
            };
          }
          pushFinding(list, f.rule, el, f.message, f.suggestion, {
            token: f.token,
            control: f.control,
            controlKind: f.controlKind,
            text: text,
            selector: describe(el),
            fix: fix
          });
        }
      }
    });
  }

  // The block's own text, ignoring subtrees that set their own direction and
  // subtrees that are not rendered. Counting hidden slides (for example an
  // Owl Carousel before it initializes) would judge the layout container by
  // text nobody can see.
  function blockText(el, cache) {
    function collectChildren(parent) {
      var out = "";
      for (var c = parent.firstChild; c; c = c.nextSibling) out += collect(c);
      return out;
    }
    function collect(node) {
      if (node.nodeType === 3) return node.nodeValue || "";
      if (node.nodeType === 11) return collectChildren(node);
      if (node.nodeType !== 1) return "";
      if (node !== el) {
        if (node.hasAttribute("dir") || SKIP_TAGS[node.tagName]) return "";
        if (node.hasAttribute("hidden")) return "";
        var style = styleOf(node, cache);
        if (style.display === "none" || style.visibility === "hidden") return "";
      }
      var out = node.shadowRoot ? collectChildren(node.shadowRoot) : "";
      out += collectChildren(node);
      return out;
    }
    return collect(el);
  }

  // A leaf text block: a block-level element whose element children are all
  // inline. The text-only page fix uses this so dir="rtl" lands on headings,
  // paragraphs and buttons, never on layout containers (flex/grid sections).
  function isTextBlock(el, cache) {
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
      var display = styleOf(c, cache).display;
      if (display === "none") continue;
      if (BLOCK_DISPLAY[display]) return false;
    }
    return true;
  }

  // A left-aligned RTL block is a bug when the alignment is an override on
  // the block itself, or when the page itself is RTL and the block inherits
  // an LTR `text-align: left` from body/Bootstrap. While the page is still
  // LTR, inherited left is the site's layout choice and is left alone (so
  // text-only Fix page does not shift LTR-built layouts).
  function hasExplicitLeftAlign(el, cache) {
    if (styleOf(el, cache).textAlign !== "left") return false;
    if (el.style && el.style.textAlign === "left") return true;
    var parent = parentElementOf(el);
    if (!parent || parent.nodeType !== 1) return true;
    if (styleOf(parent, cache).textAlign !== "left") return true;
    return dirOf(document.documentElement, cache) === "rtl";
  }

  function scanBlocks(elements, list, cache, skipBlockDirection, leafOnly) {
    eachMatching(elements, "*", function (el) {
      // <body>/<html> are the page container, not a content block: flagging
      // them would turn a single Arabic paragraph on an English page into a
      // page-level finding.
      if (el === document.body || el === document.documentElement) return;
      if (isSkippedTag(el) || isCodeLike(el)) return;
      var visible = isVisible(el, cache);
      if (visible && isSkipped(el)) return;

      var display = styleOf(el, cache).display;
      if (!BLOCK_DISPLAY[display]) return;

      // Leaf-only restricts adding dir="rtl" (which changes a layout
      // container's direction). A left-alignment repair is safe on any block
      // and must not be dropped when Fix page scans a container warning.
      var leaf = !leafOnly || isTextBlock(el, cache);
      var dir = dirOf(el, cache);
      var needAlign = dir === "rtl" && hasExplicitLeftAlign(el, cache);
      // Hidden RTL blocks (for example a mega menu closed with hidden) still
      // need inherited left alignment repaired so they open correctly.
      if (!visible && !needAlign) return;
      if (!leaf && !needAlign) return;

      var text = blockText(el, cache).trim();
      if (text.length < 4) return;

      var c = chars.counts(text);
      var total = c.rtl + c.ltr;
      if (!total || c.rtl < 4) return;
      var ratio = c.rtl / total;

      if (leaf) {
        var blockFindings = skipBlockDirection ? [] : rules.evaluateBlock({
          text: text,
          dir: dir,
          kind: "block",
          explicitAncestor: hasExplicitDir(el)
        });
        for (var b = 0; b < blockFindings.length; b++) {
          var bf = blockFindings[b];
          pushFinding(list, bf.rule, el, bf.message, bf.suggestion, {
            selector: describe(el),
            fix: { kind: "dir", el: el }
          });
        }
      }

      if (needAlign && ratio >= 0.5) {
        pushFinding(list, "rtl-text-align", el,
          "This right-to-left block is explicitly left-aligned, so its text starts on the wrong side.",
          "Use `text-align: start`, or remove the override so it follows the direction.",
          { selector: describe(el), fix: { kind: "text-align", el: el } });
      }
    });
  }

  function scanDirections(elements, list) {
    eachMatching(elements, "[dir]", function (el) {
      var value = String(el.getAttribute("dir") || "").toLowerCase();
      if (value !== "ltr" && value !== "rtl" && value !== "auto") {
        pushFinding(list, "invalid-dir", el,
          value ? "dir=\"" + value + "\" is not a valid direction." : "The dir attribute has no value.",
          "Use dir=\"ltr\", dir=\"rtl\", or dir=\"auto\".",
          { selector: describe(el), dirValue: el.getAttribute("dir"), fix: { kind: "remove-dir", el: el } });
      }
    });
  }

  function scanPageDirection(list, cache) {
    var html = document.documentElement;
    var lang = html.getAttribute("lang");
    if (!lang || !chars.isRTLScriptLang(lang)) return false;
    if (dirOf(html, cache) === "rtl") return false;
    pushFinding(list, "page-direction", html,
      "The page language is \"" + lang + "\", but the page renders left-to-right.",
      "Set dir=\"rtl\" on <html> (this flips the page layout).",
      {
        selector: "html",
        lang: lang,
        dirDetail: html.hasAttribute("dir") ? "ltr" : "missing",
        // An explicit dir="ltr" on an Arabic page may be deliberate; only
        // the missing-dir case is auto-fixed.
        fix: html.hasAttribute("dir") ? null : { kind: "dir", el: html }
      });
    return true;
  }

  var OUTLINE_CSS =
    "[data-bidi-lens='error']{outline:2px solid #ff5a5a!important;outline-offset:2px!important}" +
    "[data-bidi-lens='warning']{outline:2px solid #f0a33c!important;outline-offset:2px!important}";

  // Removes marks and outline styles from the document and every open shadow
  // root. Document-level querySelectorAll cannot see into shadow trees, so
  // cleanup walks the same scoped tree the scanner uses.
  function clearMarks() {
    var elements = allElements();
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (el.hasAttribute("data-bidi-lens")) el.removeAttribute("data-bidi-lens");
      if (el.tagName === "STYLE" && el.hasAttribute("data-bidi-lens-style") && el.parentNode) {
        el.parentNode.removeChild(el);
      }
    }
    var legacy = document.getElementById("bidi-lens-style");
    if (legacy && legacy.parentNode) legacy.parentNode.removeChild(legacy);
  }

  function applyHighlights() {
    var doc = document;
    if (!doc || !doc.documentElement) return;

    // Text findings use the CSS Custom Highlight API; element findings need
    // an outline stylesheet. That stylesheet has to live in each root that
    // contains an outlined element, because document styles do not cross
    // shadow boundaries. Keep the DOM clean otherwise.
    clearMarks();

    if (global.CSS && global.CSS.highlights && typeof global.Highlight === "function") {
      global.CSS.highlights.delete("bidi-lens-error");
      global.CSS.highlights.delete("bidi-lens-warning");
      var errorHighlight = new global.Highlight();
      var warningHighlight = new global.Highlight();
      state.findings.forEach(function (finding) {
        var range = state.ranges.get(finding.id);
        if (!range) return;
        if (finding.severity === "error") errorHighlight.add(range);
        else warningHighlight.add(range);
      });
      if (errorHighlight.size) global.CSS.highlights.set("bidi-lens-error", errorHighlight);
      if (warningHighlight.size) global.CSS.highlights.set("bidi-lens-warning", warningHighlight);
    }

    var outlineRoots = [];
    state.findings.forEach(function (finding) {
      if (state.ranges.has(finding.id)) return;
      var el = state.elements.get(finding.id);
      if (!el) return;
      if (!el.hasAttribute("data-bidi-lens")) {
        el.setAttribute("data-bidi-lens", finding.severity);
      }
      var root = rootOf(el);
      if (root && outlineRoots.indexOf(root) === -1) outlineRoots.push(root);
    });

    for (var r = 0; r < outlineRoots.length; r++) {
      var root = outlineRoots[r];
      var style = doc.createElement("style");
      style.setAttribute("data-bidi-lens-style", "");
      style.textContent = OUTLINE_CSS;
      if (root.nodeType === 9) {
        (doc.head || doc.documentElement).appendChild(style);
      } else if (root.nodeType === 11) {
        root.appendChild(style);
      }
    }
  }

  function clearHighlights() {
    clearMarks();
    if (global.CSS && global.CSS.highlights) {
      global.CSS.highlights.delete("bidi-lens-error");
      global.CSS.highlights.delete("bidi-lens-warning");
    }
  }

  function focusFinding(id) {
    var el = state.elements.get(id);
    var range = state.ranges.get(id);
    if (range && el) {
      var rect = range.getBoundingClientRect();
      if (rect && (rect.top < 0 || rect.bottom > global.innerHeight)) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      return true;
    }
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------- live fixes
   *
   * Applies the safe fixes straight to the rendered DOM, for the current tab
   * only. Text and attribute tokens are wrapped with U+2066 / U+2069 (LRI /
   * PDI), which isolates them without touching the element tree; blocks and
   * pages get dir="rtl"; left-aligned RTL blocks get inline text-align:
   * start; stray controls are removed and unclosed ones are closed at the end
   * of their text. Nothing is persisted; reloading restores the original DOM.
   */

  // Manual "Fix page" changes are recorded so the popup can switch between
  // the original page and the fixed one without reloading. The history lives
  // on the shared namespace rather than in this closure: re-injecting the
  // core scripts (for example when the popup is reopened) must not lose it.
  var history = NS.fixHistory || (NS.fixHistory = {
    entries: [],
    view: null,
    applied: 0,
    remaining: 0
  });

  function clearFixHistory() {
    history.entries = [];
    history.view = null;
    history.applied = 0;
    history.remaining = 0;
  }

  function closeControlFor(control) {
    return control === "LRE" || control === "RLE" || control === "LRO" || control === "RLO"
      ? "\u202c"
      : "\u2069";
  }

  // Applies non-overlapping string edits to one text surface. Zero-length
  // inserts at the same position are emitted in reverse finding order so
  // nested unclosed controls close inner-first (the outer opener is found
  // first, so its closer must come last).
  function applyStringEdits(data, edits) {
    var sorted = edits.slice().sort(function (a, b) {
      return (a.start - b.start) || (a.end - b.end) || (a.order - b.order);
    });
    var out = "";
    var pos = 0;
    var i = 0;

    while (i < sorted.length) {
      var e = sorted[i];
      if (e.start === e.end) {
        var group = [];
        while (i < sorted.length && sorted[i].start === e.start && sorted[i].end === e.start) {
          group.push(sorted[i]);
          i++;
        }
        if (e.start > pos) {
          out += data.slice(pos, e.start);
          pos = e.start;
        }
        for (var k = group.length - 1; k >= 0; k--) out += group[k].replacement;
        continue;
      }
      if (e.start < pos) {
        i++;
        continue;
      }
      out += data.slice(pos, e.start) + e.replacement;
      pos = e.end;
      i++;
    }

    out += data.slice(pos);
    return out;
  }

  function applyFixPass(log, onlyId, opts) {
    var textEdits = new Map();
    var attrEdits = new Map();
    var applied = 0;
    var order = 0;
    var skipPageDirection = !!(opts && opts.skipPageDirection);
    var severity = (opts && opts.severity) || null;

    function queueText(node, start, end, replacement) {
      if (!textEdits.has(node)) textEdits.set(node, []);
      textEdits.get(node).push({ start: start, end: end, replacement: replacement, order: order });
    }

    function queueAttr(el, attr, start, end, replacement) {
      if (!attrEdits.has(el)) attrEdits.set(el, new Map());
      var byAttr = attrEdits.get(el);
      if (!byAttr.has(attr)) byAttr.set(attr, []);
      byAttr.get(attr).push({ start: start, end: end, replacement: replacement, order: order });
    }

    state.findings.forEach(function (finding) {
      if (onlyId && finding.id !== onlyId) return;
      if (skipPageDirection && finding.rule === "page-direction") return;
      if (severity && finding.severity !== severity) return;
      var target = state.targets.get(finding.id);
      if (!target) return;

      if (target.kind === "text") {
        var data = target.node.data;
        if (target.action === "isolate") {
          queueText(target.node, target.start, target.end,
            "\u2066" + data.slice(target.start, target.end) + "\u2069");
        } else if (target.action === "remove") {
          queueText(target.node, target.start, target.end, "");
        } else if (target.action === "close") {
          var end = data.length;
          queueText(target.node, end, end, closeControlFor(target.control));
        }
        applied++;
      } else if (target.kind === "attr") {
        var value = target.el.getAttribute(target.attr);
        if (value == null) return;
        if (target.action === "isolate") {
          queueAttr(target.el, target.attr, target.start, target.end,
            "\u2066" + value.slice(target.start, target.end) + "\u2069");
        } else if (target.action === "remove") {
          queueAttr(target.el, target.attr, target.start, target.end, "");
        } else if (target.action === "close") {
          var len = value.length;
          queueAttr(target.el, target.attr, len, len, closeControlFor(target.control));
        }
        applied++;
      } else if (target.kind === "dir") {
        if (!target.el.hasAttribute("dir")) {
          target.el.setAttribute("dir", "rtl");
          if (log) log.push({ kind: "attr", el: target.el, attr: "dir", before: null, after: "rtl" });
        }
        applied++;
      } else if (target.kind === "remove-dir") {
        var oldDir = target.el.getAttribute("dir");
        target.el.removeAttribute("dir");
        if (log && oldDir != null) {
          log.push({ kind: "attr", el: target.el, attr: "dir", before: oldDir, after: null });
        }
        applied++;
      } else if (target.kind === "text-align") {
        var beforeValue = target.el.style.getPropertyValue("text-align");
        var beforePriority = target.el.style.getPropertyPriority("text-align");
        target.el.style.setProperty("text-align", "start", "important");
        if (log && (beforeValue !== "start" || beforePriority !== "important")) {
          log.push({
            kind: "style",
            el: target.el,
            prop: "text-align",
            beforeValue: beforeValue,
            beforePriority: beforePriority,
            afterValue: "start",
            afterPriority: "important"
          });
        }
        applied++;
      }
      order++;
    });

    textEdits.forEach(function (edits, node) {
      var before = node.data;
      var next = applyStringEdits(before, edits);
      if (next !== before) {
        node.data = next;
        if (log) log.push({ kind: "text", node: node, before: before, after: next });
      }
    });

    attrEdits.forEach(function (byAttr, el) {
      byAttr.forEach(function (edits, attr) {
        var before = el.getAttribute(attr);
        if (before == null) return;
        var next = applyStringEdits(before, edits);
        if (next !== before) {
          el.setAttribute(attr, next);
          if (log) log.push({ kind: "attr", el: el, attr: attr, before: before, after: next });
        }
      });
    });

    return applied;
  }

  function publicFindings() {
    return state.findings.map(function (finding) {
      var out = {
        id: finding.id,
        rule: finding.rule,
        severity: finding.severity,
        message: finding.message,
        suggestion: finding.suggestion,
        token: finding.token,
        text: finding.text,
        tag: finding.tag,
        selector: finding.selector,
        fixable: state.targets.has(finding.id)
      };
      if (finding.control) {
        out.control = finding.control;
        out.controlKind = finding.controlKind;
      }
      if (finding.lang) {
        out.lang = finding.lang;
        out.dirDetail = finding.dirDetail;
      }
      if ("dirValue" in finding) out.dirValue = finding.dirValue;
      return out;
    });
  }

  // Scans the given roots (document body for a full page, or added/changed
  // nodes for incremental auto-fixing). Returns the internal finding list and
  // fills state. `silent` skips highlight painting.
  function collectFindings(roots, includePage, silent, opts) {
    var textOnlyBlocks = !!(opts && opts.textOnlyBlocks);
    state.elements.clear();
    state.ranges.clear();
    state.targets.clear();
    state.findings = [];

    var cache = new Map();
    var list = [];
    var pageError = includePage ? scanPageDirection(list, cache) : false;
    var texts = [];
    var elements = [];
    var seenTexts = new Set();
    var seenElements = new Set();

    // Roots passed by the incremental auto-fixer can overlap across shadow
    // boundaries (a host and a changed text node inside its shadow root), so
    // visit every node at most once per pass.
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      if (!root || !root.isConnected) continue;
      if (root.nodeType !== 1 && root.nodeType !== 3 && root.nodeType !== 9 && root.nodeType !== 11) continue;
      var batchTexts = [];
      var batchElements = [];
      collectScoped(root, batchTexts, batchElements);
      for (var bt = 0; bt < batchTexts.length; bt++) {
        if (seenTexts.has(batchTexts[bt])) continue;
        seenTexts.add(batchTexts[bt]);
        texts.push(batchTexts[bt]);
      }
      for (var be = 0; be < batchElements.length; be++) {
        if (seenElements.has(batchElements[be])) continue;
        seenElements.add(batchElements[be]);
        elements.push(batchElements[be]);
      }
    }

    for (var t = 0; t < texts.length; t++) {
      var textNode = texts[t];
      if (!textNode.nodeValue || !textNode.nodeValue.trim()) continue;
      var parentEl = parentElementOf(textNode);
      if (!parentEl || isSkipped(parentEl) || !isVisible(parentEl, cache)) continue;
      scanTextNode(textNode, list, cache);
    }

    scanAttributes(elements, list, cache);
    scanDirections(elements, list);
    scanBlocks(elements, list, cache, pageError && !textOnlyBlocks, textOnlyBlocks);

    state.findings = list;
    if (!silent) applyHighlights();
    return list;
  }

  function scanPage() {
    collectFindings([document.body || document.documentElement], true, false);
    return publicFindings();
  }

  // Page-direction layout guard. When the page-direction fix flips <html> from
  // LTR to RTL, widgets that position a wide stage with LTR pixel offsets
  // (Owl Carousel, Slick, Swiper, ...) can be pushed outside their
  // overflow-clipped viewport. Record visible transformed stages and their
  // active slide before the flip; afterwards, if the stage or its active slide
  // is clipped, pin the clipping ancestor to direction: ltr when that restores
  // the visible area. The pin is logged like any other style fix, so Before /
  // After round-trips it.
  function layoutClipAncestor(el) {
    for (var p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      var style = viewOf(p).getComputedStyle(p);
      if (/(hidden|clip|auto|scroll)/.test(style.overflowX) || /(hidden|clip|auto|scroll)/.test(style.overflowY)) {
        return p;
      }
    }
    return null;
  }

  function layoutOverlap(el, clip) {
    var a = el.getBoundingClientRect();
    if (a.width <= 0 || a.height <= 0) return 0;
    var b = clip.getBoundingClientRect();
    var w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    var h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 1 && h > 1 ? w * h : 0;
  }

  // Asymmetric horizontal corner radii: rounded on one side only (a pill half
  // such as `999px 0 0 999px`). Returns { side, parts } or null.
  function layoutRadius(el) {
    var raw = viewOf(el).getComputedStyle(el).borderRadius;
    if (!raw || raw.indexOf("/") >= 0) return null;
    var parts = raw.trim().split(/\s+/);
    if (parts.length === 1) parts = [parts[0], parts[0], parts[0], parts[0]];
    else if (parts.length === 2) parts = [parts[0], parts[1], parts[0], parts[1]];
    else if (parts.length === 3) parts = [parts[0], parts[1], parts[2], parts[1]];
    if (parts.length !== 4) return null;
    var n = parts.map(function (v) { var x = parseFloat(v); return isNaN(x) ? 0 : x; });
    var left = n[0] > 0 && n[3] > 0;
    var right = n[1] > 0 && n[2] > 0;
    if (left === right) return null;
    return { side: left ? "left" : "right", parts: parts };
  }

  // Nearest flex/grid ancestor with more than one child (the row or pill a
  // half belongs to), looking through plain wrappers such as <details>.
  function layoutFlexParent(el) {
    for (var p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      var s = viewOf(p).getComputedStyle(p);
      if (/(flex|grid)/.test(s.display) && p.children.length >= 2) return p;
    }
    return null;
  }

  // True when the element touches the given outer edge of its flex/grid row.
  function layoutOuterSide(el, side) {
    var parent = layoutFlexParent(el);
    if (!parent) return false;
    var pcs = viewOf(parent).getComputedStyle(parent);
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    var pr = parent.getBoundingClientRect();
    var start = pr.left + (parseFloat(pcs.borderLeftWidth) || 0) + (parseFloat(pcs.paddingLeft) || 0);
    var end = pr.right - (parseFloat(pcs.borderRightWidth) || 0) - (parseFloat(pcs.paddingRight) || 0);
    return side === "left" ? Math.abs(r.left - start) <= 2 : Math.abs(r.right - end) <= 2;
  }

  function layoutHitTest(el) {
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    var x = r.left + r.width / 2;
    var y = r.top + r.height / 2;
    var view = viewOf(el);
    if (x < 0 || y < 0 || x > view.innerWidth || y > view.innerHeight) return false;
    var top = (el.ownerDocument || document).elementFromPoint(x, y);
    return !!top && (top === el || el.contains(top));
  }

  function captureLayoutGuard() {
    if (!document.body) return null;
    var stages = [];
    var candidates = document.body.querySelectorAll('[style*="transform"], [style*="translate"]');
    for (var i = 0; i < candidates.length && stages.length < 40; i++) {
      var el = candidates[i];
      if (el.namespaceURI && el.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
      var clip = layoutClipAncestor(el);
      if (!clip) continue;
      if (layoutOverlap(el, clip) > 0) {
        // A wide stage can still overlap its viewport while the active slide
        // has moved out of view, so remember the active slide as well.
        var focus = el.querySelector(".owl-item.active, .swiper-slide-active, .slick-slide.slick-active, [data-active='true']");
        if (!focus || focus === el || layoutOverlap(focus, clip) <= 0) focus = el;
        stages.push({ el: el, clip: clip, focus: focus });
      }
    }
    // Interactive controls that are visible and clickable before the flip.
    // If the flip leaves one covered (for example slider dots landing under a
    // slide photo), pin its ancestor back to LTR when that restores it.
    var controls = [];
    var interactive = document.body.querySelectorAll('a[href], button, summary, input, select, textarea, [role="button"], [onclick], [tabindex]');
    for (var c = 0; c < interactive.length && controls.length < 120; c++) {
      var ctl = interactive[c];
      if (ctl === document.body || ctl === document.documentElement) continue;
      if (layoutHitTest(ctl)) controls.push(ctl);
    }
    // Pill halves with hard-coded physical outer corners: if the flip moves a
    // half away from the edge its rounded corners were drawn for, the outer
    // corners turn square and the seam turns round. Record the ones that
    // currently sit rounded-side-out so applyLayoutGuard can mirror them.
    var corners = [];
    var all = document.body.querySelectorAll("*");
    for (var k = 0; k < all.length && corners.length < 80; k++) {
      var ce = all[k];
      if (ce.namespaceURI && ce.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
      if (!layoutFlexParent(ce)) continue;
      var rad = layoutRadius(ce);
      if (!rad) continue;
      if (layoutOuterSide(ce, rad.side)) corners.push(ce);
    }
    return (stages.length || controls.length || corners.length) ? { stages: stages, controls: controls, corners: corners } : null;
  }

  function pinAncestorForControl(ctl, log) {
    var node = ctl.parentElement;
    for (var depth = 0; node && node !== document.body && node !== document.documentElement && depth < 6; depth++, node = node.parentElement) {
      var beforeValue = node.style.getPropertyValue("direction");
      var beforePriority = node.style.getPropertyPriority("direction");
      node.style.setProperty("direction", "ltr");
      if (layoutHitTest(ctl)) {
        if (log) {
          log.push({
            kind: "style",
            el: node,
            prop: "direction",
            beforeValue: beforeValue,
            beforePriority: beforePriority,
            afterValue: "ltr",
            afterPriority: ""
          });
        }
        if (!node.hasAttribute("dir")) {
          node.setAttribute("dir", "ltr");
          if (log) log.push({ kind: "attr", el: node, attr: "dir", before: null, after: "ltr" });
        }
        return true;
      }
      if (beforeValue) node.style.setProperty("direction", beforeValue, beforePriority);
      else node.style.removeProperty("direction");
    }
    return false;
  }

  function applyLayoutGuard(guard, log) {
    if (!guard) return 0;
    var changed = 0;
    var seen = new Set();
    var stages = guard.stages || [];
    for (var i = 0; i < stages.length; i++) {
      var el = stages[i].el;
      var clip = stages[i].clip;
      if (!el.isConnected || !clip.isConnected || seen.has(clip)) continue;
      var focus = stages[i].focus;
      if (!focus || !focus.isConnected) focus = el;
      if (layoutOverlap(el, clip) > 0 && layoutOverlap(focus, clip) > 0) continue;
      seen.add(clip);
      var beforeValue = clip.style.getPropertyValue("direction");
      var beforePriority = clip.style.getPropertyPriority("direction");
      clip.style.setProperty("direction", "ltr");
      if (layoutOverlap(el, clip) > 0 && layoutOverlap(focus, clip) > 0) {
        if (log) {
          log.push({
            kind: "style",
            el: clip,
            prop: "direction",
            beforeValue: beforeValue,
            beforePriority: beforePriority,
            afterValue: "ltr",
            afterPriority: ""
          });
        }
        // Mark the widget as explicitly LTR too, so later block-direction
        // fixes leave its internal layout (flex order, floats) untouched.
        if (!clip.hasAttribute("dir")) {
          clip.setAttribute("dir", "ltr");
          if (log) log.push({ kind: "attr", el: clip, attr: "dir", before: null, after: "ltr" });
        }
        changed++;
      } else if (beforeValue) {
        clip.style.setProperty("direction", beforeValue, beforePriority);
      } else {
        clip.style.removeProperty("direction");
      }
    }
    var controls = guard.controls || [];
    for (var j = 0; j < controls.length; j++) {
      var ctl = controls[j];
      if (!ctl.isConnected) continue;
      if (layoutHitTest(ctl)) continue;
      if (pinAncestorForControl(ctl, log)) changed++;
    }
    var corners = guard.corners || [];
    for (var q = 0; q < corners.length; q++) {
      var ce = corners[q];
      if (!ce.isConnected) continue;
      var rad = layoutRadius(ce);
      if (!rad) continue;
      if (layoutOuterSide(ce, rad.side)) continue; // still rounded-side-out
      var beforeValue = ce.style.getPropertyValue("border-radius");
      var beforePriority = ce.style.getPropertyPriority("border-radius");
      var mirror = [rad.parts[1], rad.parts[0], rad.parts[3], rad.parts[2]].join(" ");
      ce.style.setProperty("border-radius", mirror, "important");
      var after = layoutRadius(ce);
      if (after && layoutOuterSide(ce, after.side)) {
        if (log) {
          log.push({
            kind: "style",
            el: ce,
            prop: "border-radius",
            beforeValue: beforeValue,
            beforePriority: beforePriority,
            afterValue: mirror,
            afterPriority: "important"
          });
        }
        changed++;
      } else {
        if (beforeValue) ce.style.setProperty("border-radius", beforeValue, beforePriority);
        else ce.style.removeProperty("border-radius");
      }
    }
    return changed;
  }

  // Applies every safe fix within the given roots, re-scanning between passes
  // because one fix can uncover the next (adding dir="rtl" to a page reveals
  // tokens inside it). With opts.textOnly the root direction is left alone and
  // dir="rtl" is added to leaf text blocks instead, so the page's layout stays
  // as designed; the root flip is an explicit action (fixFinding on the
  // page-direction finding, or fixPage({ flipPageDirection: true })).
  function fixRoots(roots, includePage, silent, log, opts) {
    var applied = 0;
    var fresh = false;
    var layoutGuard = null;
    var textOnly = !!(opts && opts.textOnly);
    var flip = !!(opts && opts.flipPageDirection) || !textOnly;
    var severity = (opts && opts.severity) || null;
    var collectOpts = textOnly ? { textOnlyBlocks: true } : null;
    var passOpts = { skipPageDirection: !flip };
    if (severity) passOpts.severity = severity;

    for (var pass = 0; pass < 5; pass++) {
      collectFindings(roots, includePage, silent, collectOpts);
      fresh = true;
      if (!state.findings.length) break;
      if (pass === 0 && includePage && flip && !layoutGuard) {
        for (var fi = 0; fi < state.findings.length; fi++) {
          if (state.findings[fi].rule === "page-direction" && state.targets.has(state.findings[fi].id)) {
            layoutGuard = captureLayoutGuard();
            break;
          }
        }
      }
      var count = applyFixPass(log, null, passOpts);
      if (!count) break;
      applied += count;
      fresh = false;
      if (layoutGuard) {
        applied += applyLayoutGuard(layoutGuard, log);
        layoutGuard = null;
      }
    }

    if (!fresh) collectFindings(roots, includePage, silent, collectOpts);
    return { applied: applied, findings: publicFindings() };
  }

  // Applies manual fixes and records each mutation so setFixView() can flip
  // the page between the original and fixed states. Auto-fix passes
  // { record: false } so it never creates or touches the compare history.
  // The root direction flip is opt-in (flipPageDirection) so the default pass
  // repairs text without changing the site's layout direction.
  function fixPage(options) {
    var record = !options || options.record !== false;
    var severity = options && (options.severity === "warning" || options.severity === "error" || options.severity === "all")
      ? options.severity
      : null;
    var flip = !!(options && options.flipPageDirection);
    var textOnly = !flip;
    var flipAllowed = flip;
    if (severity === "warning") {
      textOnly = true;
      flipAllowed = false;
    } else if (severity === "error" || severity === "all") {
      textOnly = true;
      flipAllowed = true;
    }
    var log = record ? [] : null;

    var result = fixRoots([document.body || document.documentElement], true, false, log, {
      textOnly: textOnly,
      flipPageDirection: flipAllowed,
      severity: severity === "warning" || severity === "error" ? severity : null
    });

    if (record && log && log.length) {
      if (history.view === "after" && history.entries.length) {
        // A later manual pass on the same page: keep earlier changes so
        // Before still returns to the original page.
        history.entries = history.entries.concat(log);
        history.applied += result.applied;
      } else {
        history.entries = log;
        history.applied = result.applied;
      }
      history.view = "after";
      history.remaining = result.findings.length;
    }
    return result;
  }

  // Applies the safe fix for a single finding (the popup's per-finding Fix
  // button). The mutation is recorded in the same Before / After history as
  // a full Fix page pass.
  function fixFinding(id, options) {
    var record = !options || options.record !== false;
    var log = record ? [] : null;

    collectFindings([document.body || document.documentElement], true, false);
    var targetFinding = null;
    for (var i = 0; i < state.findings.length; i++) {
      if (state.findings[i].id === id) {
        targetFinding = state.findings[i];
        break;
      }
    }
    if (!targetFinding || !state.targets.has(id)) {
      return { applied: 0, findings: publicFindings(), fix: getFixState() };
    }

    var layoutGuard = targetFinding.rule === "page-direction" ? captureLayoutGuard() : null;
    var count = applyFixPass(log, id);
    if (layoutGuard) count += applyLayoutGuard(layoutGuard, log);
    collectFindings([document.body || document.documentElement], true, false);

    if (record && log && log.length) {
      if (history.view === "after" && history.entries.length) {
        history.entries = history.entries.concat(log);
        history.applied += count;
      } else {
        history.entries = log;
        history.applied = count;
      }
      history.view = "after";
      history.remaining = state.findings.length;
    }
    return { applied: count, findings: publicFindings(), fix: getFixState() };
  }

  function getFixState() {
    if (!history.view || !history.entries.length) return null;
    return {
      view: history.view,
      applied: history.applied,
      remaining: history.view === "after" ? state.findings.length : history.remaining
    };
  }

  function applyHistoryEntry(entry, side) {
    if (entry.kind === "text") {
      if (entry.node) entry.node.data = side === "before" ? entry.before : entry.after;
    } else if (entry.kind === "attr") {
      if (!entry.el) return;
      var value = side === "before" ? entry.before : entry.after;
      if (value == null) entry.el.removeAttribute(entry.attr);
      else entry.el.setAttribute(entry.attr, value);
    } else if (entry.kind === "style") {
      if (!entry.el) return;
      var propValue = side === "before" ? entry.beforeValue : entry.afterValue;
      var priority = side === "before" ? entry.beforePriority : entry.afterPriority;
      if (propValue) entry.el.style.setProperty(entry.prop, propValue, priority);
      else entry.el.style.removeProperty(entry.prop);
    }
  }

  function setFixView(view) {
    var target = view === "before" ? "before" : "after";
    if (history.view && history.entries.length && target !== history.view) {
      var i;
      if (target === "before") {
        for (i = history.entries.length - 1; i >= 0; i--) {
          applyHistoryEntry(history.entries[i], "before");
        }
      } else {
        for (i = 0; i < history.entries.length; i++) {
          applyHistoryEntry(history.entries[i], "after");
        }
      }
      history.view = target;
    }
    collectFindings([document.body || document.documentElement], true, false);
    return { view: history.view, findings: publicFindings() };
  }

  // Scoped fix used by the auto-fix content script: only the added/changed
  // nodes are scanned, not the whole page. Highlight painting is skipped so
  // the auto-fixer's own DOM writes never feed back into its observer.
  function fixNodes(nodes) {
    var unique = [];
    var seen = new Set();
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n || !n.isConnected) continue;
      if (n.nodeType !== 1 && n.nodeType !== 3) continue;
      if (seen.has(n)) continue;
      seen.add(n);
      unique.push(n);
    }

    // Drop nodes contained by another root: scanning the parent covers them.
    var roots = [];
    for (var a = 0; a < unique.length; a++) {
      var inner = false;
      for (var b = 0; b < unique.length; b++) {
        if (a === b) continue;
        var other = unique[b];
        if (other.nodeType === 1 && containsScoped(other, unique[a])) {
          inner = true;
          break;
        }
      }
      if (!inner) roots.push(unique[a]);
    }

    if (!roots.length) return { applied: 0, findings: [] };
    return fixRoots(roots, false, true);
  }

  NS.dom = {
    scanPage: scanPage,
    fixPage: fixPage,
    fixFinding: fixFinding,
    fixNodes: fixNodes,
    getFixState: getFixState,
    setFixView: setFixView,
    clearFixHistory: clearFixHistory,
    focusFinding: focusFinding,
    clearHighlights: clearHighlights,
    state: state
  };
})(globalThis);
