# Privacy Policy — Bidi Lens

Bidi Lens does not collect, store, transmit, or sell personal data. There is no
analytics, no telemetry, and no network request to any third-party server.

## CLI

The command-line tool reads the HTML and CSS files you point it at and writes
fixed files only when you pass `--fix`. It makes no network requests.

## Browser extension

- Scanning, **Fix page**, and **Auto-fix on this site** run entirely in your
  browser. Page content, URLs, and findings are never sent anywhere.
- **Auto-fix on this site** requests access to one site at a time, only when
  you tick the checkbox, and removes that access when you untick it. Nothing is
  granted at install beyond `activeTab`, `scripting`, and `storage`.
- The only data the extension stores is your own settings: the popup language
  (`localStorage`) and the list of sites where you enabled auto-fix
  (`chrome.storage.sync`, which your browser may sync between your own
  profiles if you use browser sync). Unticking a site removes it; uninstalling
  the extension removes all of its stored data.
- The only output that leaves the browser is what you explicitly copy with
  **Copy JSON**.

## Contact

Questions about this policy: Hani Al-Shalal, hani12122001@gmail.com
