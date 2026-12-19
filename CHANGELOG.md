# Changelog

## 0.1.0

First packaged release.

### CLI (`bidi-lens`)

- Scans HTML and CSS files or directories for content-level bidi bugs.
- Rules: `page-direction`, `rtl-block-ltr`, `unisolated-token`, `flipped-range`, `flipped-number`, `bidi-controls`, `bidi-override`, `invalid-dir`, `physical-css`.
- `--fix` applies safe fixes (Unicode isolates / `<bdi>`, `dir="rtl"`, logical CSS, control cleanup) in multiple passes; `--fix-dry-run` previews.
- Pretty output with code frames, `--json`, `--quiet`, `--max-warnings`, `--ignore`, `--config`.
- English and Arabic output (`--lang ar`, config `language`), with Arabic plural rules.
- Config validation, exit codes 0/1/2, accurate raw offsets after HTML entities.

### Browser extension (Manifest V3, Chromium 105+)

- Scans the live DOM of the active tab; adds `rtl-text-align` (computed style).
- Findings list, click-to-scroll, in-page highlights, Copy JSON.
- **Fix page**: applies safe fixes to the live DOM of the current tab.
- **Before / After** switch: flips the tab between the original DOM and the fixed DOM without reloading; the recorded diff survives closing and reopening the popup until the page reloads.
- **Per-site mode**: Off / Auto-fix / Force RTL selector in the popup, stored in `chrome.storage.sync`, with narrow optional host permission per origin.
- **Auto-fix**: scoped mutation observer for added nodes and in-place text changes (250 ms debounce), applied on load and on mode change.
- **Force RTL**: sets inline `direction: rtl !important` on `<html>`/`<body>` via a `document_start` content script (CSSOM, CSP-safe) without rewriting text; switching Off restores the previous inline values.
- **Auto-fix by default**: optional global mode for all new http(s) sites; asks for the broad optional host permission only when ticked, removed when unticked, with per-site Off / Force RTL overrides.
- Popup site bar shows the per-site mode and the global default; counts row keeps the Before / After switch.
- English / Arabic popup with RTL layout, remembered choice, browser-language default.
- Popup follows the portfolio design system (dark default, light via `prefers-color-scheme`, reduced-motion support).
- Custom icons (16/32 simplified toolbar variant; 48/64/128 full artwork).

### Packaging

- `npm run pack:extension` builds and validates `release/bidi-lens-extension-<version>.zip`.
- `npm run release` builds the extension zip and the npm tarball.
- `STORE_LISTING.md`, `PRIVACY.md`.
