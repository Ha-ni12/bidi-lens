/* Bidi Lens — opt-in per-site auto-fix content script.
 *
 * Registered only for origins the user explicitly enabled (optional host
 * permission + chrome.scripting.registerContentScripts), so it runs on page
 * load only where the user asked for it. It reads the per-site switch from
 * chrome.storage.sync, fixes the page once, then watches for added nodes and
 * in-place text changes (SPAs, infinite scroll) and fixes those subtrees.
 *
 * Text edits use invisible isolates, so the site's DOM structure is untouched.
 * Nothing is sent anywhere and reloading the page always restores the original
 * markup.
 */
(function (global) {
  "use strict";

  var NS = global.BidiLens;
  if (!NS || !NS.dom) return;
  if (NS.autofix && NS.autofix.started) return;

  var STORAGE_PREFIX = "bidi-lens:site:";
  var DEBOUNCE_MS = 250;

  var state = {
    observer: null,
    timer: null,
    pending: []
  };

  function siteBase() {
    return global.location.protocol + "//" + global.location.hostname;
  }

  function readEnabled(callback) {
    var key = STORAGE_PREFIX + siteBase();
    try {
      chrome.storage.sync.get(key, function (data) {
        if (chrome.runtime.lastError) {
          callback(false);
          return;
        }
        var cfg = data && data[key];
        callback(!!(cfg && cfg.auto));
      });
    } catch (err) {
      callback(false);
    }
  }

  function start() {
    if (state.observer) return;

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

    state.observer = new MutationObserver(onMutations);
    state.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
    NS.autofix.started = true;
  }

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

  function stop() {
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    if (state.timer !== null) {
      global.clearTimeout(state.timer);
      state.timer = null;
    }
    state.pending = [];
    NS.autofix.started = false;
  }

  NS.autofix = {
    started: false,
    start: start,
    stop: stop,
    flush: flush
  };

  readEnabled(function (enabled) {
    if (enabled) start();
  });
})(globalThis);
