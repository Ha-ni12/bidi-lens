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
    findings: []
  };

  function styleOf(el, cache) {
    var style = cache.get(el);
    if (!style) {
      style = global.getComputedStyle(el);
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

  function isSkipped(el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (SKIP_TAGS[n.tagName]) return true;
      if (n.hasAttribute("hidden")) return true;
      if (n.getAttribute("aria-hidden") === "true") return true;
    }
    return false;
  }

  function isCodeLike(el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (CODE_TAGS[n.tagName]) return true;
      if (n.isContentEditable) return true;
    }
    return false;
  }

  function nearestBlock(el, cache) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      var display = styleOf(n, cache).display;
      if (BLOCK_DISPLAY[display]) return n;
    }
    return null;
  }

  function hasExplicitDir(el) {
    var html = document.documentElement;
    for (var n = el; n && n.nodeType === 1 && n !== html; n = n.parentElement) {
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
    var parent = node.parentElement;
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
      pushFinding(list, f.rule, parent, f.message, f.suggestion, {
        token: f.token,
        control: f.control,
        controlKind: f.controlKind,
        text: excerpt,
        selector: describe(parent),
        range: tokenRange(node, f.index, f.length)
      });
    }
  }

  function scanAttributes(root, list, cache) {
    var selector = "[placeholder], [title], [alt]";
    var nodes;
    try {
      nodes = root.querySelectorAll(selector);
    } catch (err) {
      return;
    }
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (isSkipped(el) || !isVisible(el, cache)) continue;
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
          pushFinding(list, f.rule, el, f.message, f.suggestion, {
            token: f.token,
            control: f.control,
            controlKind: f.controlKind,
            text: text,
            selector: describe(el)
          });
        }
      }
    }
  }

  // The block's own text, ignoring subtrees that set their own direction.
  // Counting those would judge a container (say, a row of buttons) by text
  // that already renders under an explicit dir of its own.
  function blockText(el) {
    function collect(node) {
      if (node.nodeType === 3) return node.nodeValue || "";
      if (node.nodeType !== 1) return "";
      if (node !== el) {
        if (node.hasAttribute("dir") || SKIP_TAGS[node.tagName]) return "";
        if (node.hasAttribute("hidden")) return "";
      }
      var out = "";
      for (var c = node.firstChild; c; c = c.nextSibling) out += collect(c);
      return out;
    }
    return collect(el);
  }

  function scanBlocks(root, list, cache, skipBlockDirection) {
    var all = root.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (isSkipped(el) || !isVisible(el, cache)) continue;
      if (isCodeLike(el)) continue;

      var display = styleOf(el, cache).display;
      if (!BLOCK_DISPLAY[display]) continue;

      var text = blockText(el).trim();
      if (text.length < 4) continue;

      var dir = dirOf(el, cache);
      var c = chars.counts(text);
      var total = c.rtl + c.ltr;
      if (!total || c.rtl < 4) continue;
      var ratio = c.rtl / total;

      var blockFindings = skipBlockDirection ? [] : rules.evaluateBlock({
        text: text,
        dir: dir,
        kind: "block",
        explicitAncestor: hasExplicitDir(el)
      });
      for (var b = 0; b < blockFindings.length; b++) {
        var bf = blockFindings[b];
        pushFinding(list, bf.rule, el, bf.message, bf.suggestion, { selector: describe(el) });
      }

      if (ratio >= 0.5 && dir === "rtl" && styleOf(el, cache).textAlign === "left") {
        pushFinding(list, "rtl-text-align", el,
          "This right-to-left block is explicitly left-aligned, so its text starts on the wrong side.",
          "Use `text-align: start`, or remove the override so it follows the direction.",
          { selector: describe(el) });
      }
    }
  }

  function scanDirections(root, list) {
    var all = root.querySelectorAll("[dir]");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var value = String(el.getAttribute("dir") || "").toLowerCase();
      if (value !== "ltr" && value !== "rtl" && value !== "auto") {
        pushFinding(list, "invalid-dir", el,
          value ? "dir=\"" + value + "\" is not a valid direction." : "The dir attribute has no value.",
          "Use dir=\"ltr\", dir=\"rtl\", or dir=\"auto\".",
          { selector: describe(el), dirValue: el.getAttribute("dir") });
      }
    }
  }

  function scanPageDirection(list, cache) {
    var html = document.documentElement;
    var lang = html.getAttribute("lang");
    if (!lang || !chars.isRTLScriptLang(lang)) return false;
    if (dirOf(html, cache) === "rtl") return false;
    pushFinding(list, "page-direction", html,
      "The page language is \"" + lang + "\", but the page renders left-to-right.",
      "Set dir=\"rtl\" on <html>.",
      {
        selector: "html",
        lang: lang,
        dirDetail: html.hasAttribute("dir") ? "ltr" : "missing"
      });
    return true;
  }

  function applyHighlights() {
    var doc = document;
    if (!doc || !doc.documentElement) return;

    var styleId = "bidi-lens-style";
    var style = doc.getElementById(styleId);
    if (!style) {
      style = doc.createElement("style");
      style.id = styleId;
      style.textContent =
        "[data-bidi-lens='error']{outline:2px solid #ff5a5a!important;outline-offset:2px!important}" +
        "[data-bidi-lens='warning']{outline:2px solid #f0a33c!important;outline-offset:2px!important}";
      (doc.head || doc.documentElement).appendChild(style);
    }

    var marked = doc.querySelectorAll("[data-bidi-lens]");
    for (var m = 0; m < marked.length; m++) marked[m].removeAttribute("data-bidi-lens");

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

    state.findings.forEach(function (finding) {
      if (state.ranges.has(finding.id)) return;
      var el = state.elements.get(finding.id);
      if (el && !el.hasAttribute("data-bidi-lens")) {
        el.setAttribute("data-bidi-lens", finding.severity);
      }
    });
  }

  function clearHighlights() {
    var doc = document;
    var marked = doc.querySelectorAll("[data-bidi-lens]");
    for (var i = 0; i < marked.length; i++) marked[i].removeAttribute("data-bidi-lens");
    if (global.CSS && global.CSS.highlights) {
      global.CSS.highlights.delete("bidi-lens-error");
      global.CSS.highlights.delete("bidi-lens-warning");
    }
    var style = doc.getElementById("bidi-lens-style");
    if (style && style.parentNode) style.parentNode.removeChild(style);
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

  function scanPage() {
    state.elements.clear();
    state.ranges.clear();
    state.findings = [];

    var cache = new Map();
    var list = [];
    var root = document.body || document.documentElement;

    var pageError = scanPageDirection(list, cache);

    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var parent = node.parentElement;
        if (!parent || isSkipped(parent)) return NodeFilter.FILTER_REJECT;
        if (!isVisible(parent, cache)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    var node;
    while ((node = walker.nextNode())) scanTextNode(node, list, cache);

    scanAttributes(root, list, cache);
    scanDirections(root, list);
    scanBlocks(root, list, cache, pageError);

    state.findings = list;
    applyHighlights();

    return list.map(function (finding) {
      var out = {
        id: finding.id,
        rule: finding.rule,
        severity: finding.severity,
        message: finding.message,
        suggestion: finding.suggestion,
        token: finding.token,
        text: finding.text,
        tag: finding.tag,
        selector: finding.selector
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

  NS.dom = {
    scanPage: scanPage,
    focusFinding: focusFinding,
    clearHighlights: clearHighlights,
    state: state
  };
})(globalThis);
