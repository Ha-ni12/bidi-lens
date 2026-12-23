/* Bidi Lens — per-site mode content script.
 *
 * Runs only where the user (or the "Auto-fix by default" option) enabled it:
 *  - mode "auto": fix the page once, then watch for added nodes and in-place
 *    text changes (SPAs, infinite scroll) and fix those subtrees.
 *  - mode "rtl": force the page direction right-to-left with inline CSSOM
 *    direction on <html>/<body> (not blocked by style-src CSP).
 *  - mode "off": do nothing.
 *
 * The per-site mode lives in chrome.storage.sync:
 *   bidi-lens:site:<protocol>//<hostname> = { mode: "off" | "auto" | "rtl" }
 *   bidi-lens:settings = { autoDefault: boolean }
 * A stored site mode wins; otherwise a site uses "auto" when autoDefault is on.
 * Nothing is sent anywhere and reloading the page always restores the original
 * markup.
 */
(function (global) {
  "use strict";

  var NS = global.BidiLens;
  if (!NS || !NS.dom) return;
  if (NS.autofix && NS.autofix.initialized) return;

  var STORAGE_PREFIX = "bidi-lens:site:";
  var SETTINGS_KEY = "bidi-lens:settings";
  var DEBOUNCE_MS = 250;

  var state = {
    observers: [],
    observedRoots: new WeakSet(),
    timer: null,
    pending: [],
    mode: null,
    manual: false,
    rtlSaved: null
  };

  function siteBase() {
    return global.location.protocol + "//" + global.location.hostname;
  }

  function modeFromConfig(cfg) {
    if (!cfg) return null;
    if (cfg.mode === "off" || cfg.mode === "auto" || cfg.mode === "rtl") return cfg.mode;
    if (cfg.auto) return "auto";
    return null;
  }

  function readMode(callback) {
    var key = STORAGE_PREFIX + siteBase();
    function handle(data) {
      var stored = modeFromConfig(data && data[key]);
      if (stored) {
        callback(stored);
        return;
      }
      var settings = data && data[SETTINGS_KEY];
      callback(settings && settings.autoDefault ? "auto" : "off");
    }
    try {
      // Chrome MV3 and Firefox's browser namespace return a Promise when no
      // callback is passed; older callback-only implementations fall back.
      var pending = chrome.storage.sync.get([key, SETTINGS_KEY]);
      if (pending && typeof pending.then === "function") {
        pending.then(handle, function () { callback("off"); });
      } else {
        chrome.storage.sync.get([key, SETTINGS_KEY], function (data) {
          if (chrome.runtime && chrome.runtime.lastError) {
            callback("off");
            return;
          }
          handle(data);
        });
      }
    } catch (err) {
      callback("off");
    }
  }

  /* ----------------------------------------------------------- auto mode */

  function onMutations(records) {
    var relevant = false;

    for (var i = 0; i < records.length; i++) {
      var mutation = records[i];
      if (mutation.type === "characterData") {
        if (mutation.target && mutation.target.nodeType === 3) {
          state.pending.push(mutation.target);
          relevant = true;
        }
      } else if (mutation.type === "childList") {
        for (var j = 0; j < mutation.addedNodes.length; j++) {
          var node = mutation.addedNodes[j];
          if (node.nodeType === 1 || node.nodeType === 3) {
            state.pending.push(node);
            relevant = true;
            if (node.nodeType === 1) observeShadowTree(node);
          }
        }
      } else if (mutation.type === "attributes") {
        // A placeholder/title/alt update, a dir flip, or an element revealed
        // by removing hidden can expose fixable content in place.
        if (mutation.target && mutation.target.nodeType === 1) {
          state.pending.push(mutation.target);
          relevant = true;
        }
      }
    }

    if (relevant) schedule();
  }

  function schedule() {
    if (state.timer !== null) return;
    state.timer = global.setTimeout(flush, DEBOUNCE_MS);
  }

  function flush() {
    state.timer = null;
    if (!state.pending.length) return;

    var nodes = state.pending;
    state.pending = [];

    try {
      NS.dom.fixNodes(nodes);
    } catch (err) {
      // A failed batch must not stop future batches.
    }
    NS.dom.clearHighlights();
  }

  // Shadow roots need their own observer: a MutationObserver on the document
  // does not see changes inside a shadow tree. Walk open shadow roots so auto
  // mode also fixes content that custom elements render.
  function observeRoot(root) {
    if (!root || state.observedRoots.has(root)) return;
    var observer = new MutationObserver(onMutations);
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title", "alt", "dir", "hidden"]
    });
    state.observedRoots.add(root);
    state.observers.push(observer);
  }

  function observeShadowTree(node) {
    if (!node) return;
    if (node.nodeType === 1) {
      if (node.shadowRoot) {
        observeRoot(node.shadowRoot);
        var shadowChildren = node.shadowRoot.children;
        for (var s = 0; s < shadowChildren.length; s++) observeShadowTree(shadowChildren[s]);
      }
      var children = node.children;
      for (var c = 0; c < children.length; c++) observeShadowTree(children[c]);
    } else if (node.nodeType === 11) {
      var light = node.children;
      for (var k = 0; k < light.length; k++) observeShadowTree(light[k]);
    }
  }

  function startObserver() {
    if (state.observers.length) return;
    state.observedRoots = new WeakSet();
    observeRoot(document.documentElement);
    observeShadowTree(document.documentElement);
  }

  function stopObserver() {
    for (var i = 0; i < state.observers.length; i++) state.observers[i].disconnect();
    state.observers = [];
    state.observedRoots = new WeakSet();
    if (state.timer !== null) {
      global.clearTimeout(state.timer);
      state.timer = null;
    }
    state.pending = [];
  }

  function startAuto() {
    // Initial pass over the whole page. Highlights are cleared right away:
    // auto mode should leave the page looking normal, not annotated. The
    // pass is not recorded: auto-fix keeps running, so a manual Before view
    // would be re-fixed by the observer.
    try {
      if (NS.dom.clearFixHistory) NS.dom.clearFixHistory();
      NS.dom.fixPage({ record: false });
    } catch (err) {
      // Never let a page-specific failure break the host page.
    }
    NS.dom.clearHighlights();
    startObserver();
  }

  /* ------------------------------------------------------------ rtl mode */

  // Force RTL uses inline CSSOM styles on <html> and <body> instead of a
  // <style> element, so it is not blocked by a page's style-src CSP and can
  // be removed cleanly by restoring the previous inline values.
  function rememberDirection(el) {
    return {
      value: el.style.getPropertyValue("direction"),
      priority: el.style.getPropertyPriority("direction")
    };
  }

  function restoreDirection(el, saved) {
    if (saved && saved.value) el.style.setProperty("direction", saved.value, saved.priority);
    else el.style.removeProperty("direction");
  }

  function applyForceRtl() {
    var html = document.documentElement;
    if (!html) return;
    if (!state.rtlSaved) {
      state.rtlSaved = { html: rememberDirection(html), body: null };
    }
    html.style.setProperty("direction", "rtl", "important");

    if (document.body) {
      if (!state.rtlSaved.body) state.rtlSaved.body = rememberDirection(document.body);
      document.body.style.setProperty("direction", "rtl", "important");
      return;
    }
    // Very early document: apply to <body> as soon as it exists.
    document.addEventListener("DOMContentLoaded", function () {
      if (state.mode === "rtl") applyForceRtl();
    }, { once: true });
  }

  function removeForceRtl() {
    var saved = state.rtlSaved;
    if (!saved) return;
    if (document.documentElement) restoreDirection(document.documentElement, saved.html);
    if (document.body && saved.body) restoreDirection(document.body, saved.body);
    state.rtlSaved = null;
  }

  /* ----------------------------------------------------------- mode switch */

  function setMode(mode) {
    var next = mode === "auto" || mode === "rtl" ? mode : "off";
    state.manual = true;
    if (state.mode === next) return state.mode;

    var prev = state.mode;
    state.mode = next;

    if (prev === "auto") stopObserver();
    if (prev === "rtl") removeForceRtl();

    if (next === "auto") {
      startAuto();
    } else if (next === "rtl") {
      applyForceRtl();
    }

    NS.autofix.started = next === "auto";
    NS.autofix.activeMode = next;
    return state.mode;
  }

  function stop() {
    stopObserver();
    removeForceRtl();
    state.mode = "off";
    state.manual = true;
    NS.autofix.started = false;
    NS.autofix.activeMode = "off";
  }

  NS.autofix = {
    started: false,
    activeMode: null,
    initialized: true,
    start: function () { return setMode("auto"); },
    stop: stop,
    setMode: setMode,
    flush: flush
  };

  readMode(function (mode) {
    // A popup-driven setMode() may have run while storage was loading.
    if (state.manual) return;
    setMode(mode);
  });

  // Keep open tabs in sync when the mode or the default changes elsewhere.
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== "sync") return;
      var key = STORAGE_PREFIX + siteBase();
      if (!(key in changes) && !(SETTINGS_KEY in changes)) return;
      readMode(function (mode) {
        setMode(mode);
      });
    });
  }
})(globalThis);
