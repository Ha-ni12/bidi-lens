/* Bidi Lens — per-site mode content script.
 *
 * Runs only where the user (or the "Auto-fix by default" option) enabled it:
 *  - mode "auto": fix the page once, then watch for added nodes and in-place
 *    text changes (SPAs, infinite scroll) and fix those subtrees.
 *  - mode "rtl": force the page direction right-to-left with one style rule.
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
  var STYLE_ID = "bidi-lens-force-rtl";
  var DEBOUNCE_MS = 250;

  var state = {
    observer: null,
    timer: null,
    pending: [],
    mode: null,
    manual: false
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
    try {
      chrome.storage.sync.get([key, SETTINGS_KEY], function (data) {
        if (chrome.runtime.lastError) {
          callback("off");
          return;
        }
        var stored = modeFromConfig(data && data[key]);
        if (stored) {
          callback(stored);
          return;
        }
        var settings = data && data[SETTINGS_KEY];
        callback(settings && settings.autoDefault ? "auto" : "off");
      });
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
          }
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

  function startObserver() {
    if (state.observer) return;
    state.observer = new MutationObserver(onMutations);
    state.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function stopObserver() {
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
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

  function applyForceRtl() {
    if (document.getElementById(STYLE_ID)) return true;
    var root = document.head || document.documentElement;
    if (!root) return false;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = "html, body { direction: rtl !important; }";
    root.appendChild(style);
    return true;
  }

  function removeForceRtl() {
    var style = document.getElementById(STYLE_ID);
    if (style && style.parentNode) style.parentNode.removeChild(style);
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
      if (!applyForceRtl()) {
        // Very early document: apply once the root exists.
        document.addEventListener("DOMContentLoaded", function () {
          if (state.mode === "rtl") applyForceRtl();
        }, { once: true });
      }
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
