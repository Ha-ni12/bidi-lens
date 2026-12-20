/* Bidi Lens — Firefox compatibility shim.
 *
 * Firefox exposes the promise-based `browser` namespace and a callback-style
 * `chrome` alias. The popup and content scripts use `await chrome.*`, so on
 * Firefox we point `chrome` at `browser`. In Chromium `browser` is undefined
 * and this file is a no-op.
 */
(function (global) {
  "use strict";
  if (typeof global.browser !== "undefined" && global.browser && global.browser.runtime) {
    global.chrome = global.browser;
  }
})(globalThis);
