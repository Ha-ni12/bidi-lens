# Privacy Policy — Bidi Lens

Bidi Lens does not collect, store, transmit, or sell personal data. There is no
analytics, no telemetry, and no network request to any third-party server.

## CLI

The command-line tool reads the HTML and CSS files you point it at and writes
fixed files only when you pass `--fix`. It makes no network requests.

## VS Code extension

The VS Code extension lints HTML and CSS documents open in your editor and
applies fixes only when you invoke a Quick Fix, run "Fix all safe issues in this
file", or enable fix on save. It reads `bidi-lens.config.json` from your
workspace folder and stores its own settings (`bidiLens.*`) in VS Code's
settings. It makes no network requests and sends no code, diagnostics, or
telemetry anywhere.

## Browser extension

- Scanning, **Fix page**, the per-site modes (**Auto-fix**, **Force RTL**), and
  **Auto-fix by default** run entirely in your browser. Page content, URLs, and
  findings are never sent anywhere.
- Per-site modes request access to one site at a time, only when you choose
  Auto-fix or Force RTL for that site, and remove that access when you choose
  Off. **Auto-fix by default** requests access to all http(s) sites only when
  you tick that option, and removes it when you untick it. Nothing is granted
  at install beyond `activeTab`, `scripting`, and `storage`.
- The only data the extension stores is your own settings: the popup language
  (`localStorage`), the per-site mode map, and the "Auto-fix by default" flag
  (`chrome.storage.sync`, which your browser may sync between your own
  profiles if you use browser sync). Choosing Off removes a site's entry;
  uninstalling the extension removes all of its stored data.
- The only output that leaves the browser is what you explicitly copy with
  **Copy JSON**.

## Contact

Questions about this policy: Hani Al-Shalal, hani12122001@gmail.com
