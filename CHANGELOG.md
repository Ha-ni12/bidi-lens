# Changelog

## 0.1.0

First packaged release.

### CLI (`bidi-lens`)

- Scans HTML and CSS files or directories for content-level bidi bugs.
- Rules: `page-direction`, `rtl-block-ltr`, `unisolated-token`, `flipped-range`, `flipped-number`, `bidi-controls`, `bidi-override`, `invalid-dir`, `physical-css`.
- `--fix` applies safe fixes (Unicode isolates / `<bdi>`, `dir="rtl"`, logical CSS, control cleanup) in multiple passes; `--fix-dry-run` previews. `flipped-range` is reported only and never auto-fixed: with a neutral dash a range follows the paragraph direction, which is a valid RTL reading order.
- Pretty output with code frames, `--json`, `--quiet`, `--max-warnings`, `--ignore`, `--config`.
- English and Arabic output (`--lang ar`, config `language`), with Arabic plural rules.
- Config validation, exit codes 0/1/2, accurate raw offsets after HTML entities.

### VS Code extension

- Diagnostics in the Problems panel for open HTML and CSS documents, with rule codes linked to the website.
- Quick Fix for every safe fix; **Bidi Lens: Fix all safe issues in this file** command and `source.fixAll.bidiLens` code action for fix on save.
- `flipped-range` and bidi overrides are reported only and never auto-changed.
- Settings: `bidiLens.enable`, `bidiLens.language` (`auto` / `en` / `ar`), `bidiLens.useConfigFile`, `bidiLens.rules`.
- Reads and watches `bidi-lens.config.json` from the workspace folder root; VS Code rule settings override it per rule.
- English and Arabic diagnostics and quick-fix titles; no network requests, no runtime dependencies, no bundler.
- Fixes are applied through `TextEditor.edit` so VS Code's HTML auto-closing-tags hook does not mistake an inserted `<bdi>` for typed input.

### Browser extension (Manifest V3, Chromium 105+)

- Scans the live DOM of the active tab; adds `rtl-text-align` (computed style).
- Findings list, click-to-scroll, in-page highlights, Copy JSON.
- **Fix page**: applies safe fixes to the live DOM of the current tab (neutral-dash ranges are reported only).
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
- `npm run pack:vscode` stages the shared core and builds `release/bidi-lens-<version>.vsix`.
- `npm run test:vscode` runs the extension-host integration checks in a throwaway VS Code profile.
- `npm run release` builds the extension zip, the VS Code VSIX, and the npm tarball.
- `STORE_LISTING.md`, `PRIVACY.md`.
