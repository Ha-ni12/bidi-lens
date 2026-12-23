# Changelog

## 0.5.5

### Problems found and fixed

- **Hero/footer/menu text stayed left-aligned or shifted on LTR-built Arabic pages.** The Ankara Bilim page has `<html lang="ar">` but no `dir`, so the browser resolves LTR and Bootstrap sets `body { text-align: left }`. The original `rtl-text-align` rule treated inherited left as an override and injected `text-align: start !important` on every block it gave `dir="rtl"`, which shifted hero headings; suppressing inherited left everywhere then left RTL pages' footer headings, mega-menu columns and hero text left-aligned. Now inherited left is preserved while the page is LTR, and once the page is RTL (native `dir="rtl"` or the explicit page-direction flip / Fix all) inherited `text-align: left` on RTL blocks is repaired to `start`. Hidden RTL content (mega menus closed with `hidden`) is included in that alignment repair, so it opens correctly.
- **Hidden carousel marked the whole hero column RTL.** Owl CSS hides `.owl-carousel` with `display: none` until `.owl-loaded`. `blockText()` counted hidden text and `isTextBlock()` treated a `display: none` child as inline, so the parent `.col-12.text-white` looked like a leaf text block. `blockText()` now skips `display: none` / `visibility: hidden` subtrees and `isTextBlock()` ignores `display: none` children.
- **Explicit page-direction flip could clip the active slide and flood containers with alignment overrides.** Sliders position wide stages with LTR pixel offsets; RTL reverses Bootstrap rows/columns. The layout guard now records the active slide alongside the stage and pins the clipping ancestor to `direction: ltr` + `dir="ltr"` when either loses overlap. Header/nav mirroring is the site's own LTR-only physical CSS; pinning the whole header would stop the page being RTL, so it is left as the site's bug. Inherited alignment on RTL pages is repaired (footer headings, menus, hero) as described above.
- **Fix page skipped container warnings that per-element Fix repaired.** `scanPage` / `fixFinding` used `leafOnly = false` while Fix page used `textOnlyBlocks` (`leafOnly = true`), so non-leaf `rtl-text-align` warnings were listed as fixable, skipped by Fix page, and then hidden by its post-fix scan. `leafOnly` now restricts only `dir="rtl"` block fixes; non-leaf `rtl-text-align` overrides are fixed by Fix page too.
- **Fix page button appeared to do nothing on repeated clicks.** The default text-only Fix page never flips `<html>`, so a remaining `page-direction` finding stayed fixable while the button stayed enabled. The popup now has **Fix warnings**, **Fix errors** and **Fix all** (and `fixPage({ severity: "warning" | "error" | "all" })`): warnings-only never flips the root; errors-only repairs `bidi-controls` and the explicit page-direction flip with its layout guard; Fix all does both.
- **Plus-separated groups and date ranges were ignored.** `7+1` / `3+1` and multi-digit hyphen ranges/dates (`2026-2027`, `2026-12-24`) were not in the token rules (leading-`+` phone needs 6–15 digits; ASCII hyphen ranges were treated as safe). They are now `flipped-number` findings and isolated with LRI/PDI or `<bdi dir="ltr">`. Short ASCII ranges like `1-9` stay untouched.

### Why some things are intentionally left alone

- **Duplicated card text (`التدريب العمليالتدريب العملي`)** is duplicated in the site DOM itself; it is not a bidi issue, and rewriting duplicates would corrupt content.
- **`2026-` / `2027!` splitting across lines** is CSS line wrapping at the hyphen; bidi isolation keeps the range as one LTR run but does not forbid a line break, and forcing `nowrap` risks overflow.
- **Mirrored header/nav** on LTR-authored sites comes from their physical `left`/`right` CSS, not from a missed bidi fix.
- **Hidden/closed shadow roots and unpermitted frames** are skipped by design.

- **Tests and version alignment.** Added LTR-layout fixtures (inherited alignment, hidden carousel, flex nav button, active-slide guard), a warnings/errors fixture, severity-scoped DOM and popup tests, and aligned the version at 0.5.5 across the CLI, browser extension and VS Code extension.

## 0.5.4

- **Browser extension: Fix page is text-first.** `Fix page` and Auto-fix no longer flip `<html>` to RTL by default. They repair text in place: tokens and digit groups are isolated, bidi controls are balanced, and RTL text blocks get `dir="rtl"` (leaf text blocks only — headings, paragraphs, buttons — never layout containers), so the site's layout direction, navbar, carousels and pagination stay exactly as designed. On an LTR-built Arabic site the only finding left after Fix page is the page-direction finding itself.
- **Page-direction flip is explicit and guarded.** The `page-direction` finding keeps its own **Fix** button (and `fixPage({ flipPageDirection: true })` is available programmatically). The layout guard now also snapshots visible clickable controls before the flip; if one ends up covered or off-screen (for example slider pagination dots landing under a slide photo), its ancestor is pinned back to `direction: ltr` + `dir="ltr"`; split pills whose halves hard-code physical corner radii get those radii mirrored onto the new outer ends. Both are logged so Before / After round-trips them.
- Version alignment across the CLI, browser extension and VS Code extension.

## 0.5.3

- **Page-direction layout guard (browser extension).** When Fix page or Auto-fix adds `dir="rtl"` to an LTR-built page, sliders that position a wide stage with LTR pixel offsets inside an overflow-clipped viewport (for example Owl Carousel, Slick or Swiper) are no longer pushed out of view. The fixer records visible transformed stages before the flip, and if one becomes fully clipped it pins the clipping ancestor to `direction: ltr` and marks it `dir="ltr"` so later block-direction fixes leave the widget's internal layout alone. The pin is recorded in the Before / After history and is removed when you switch back to Before. Text-level fixes (isolated tokens, phones, ranges) still apply inside the widget.
- **Rules: standalone number groups in RTL blocks.** Space-separated digit groups, phones with a leading `+` and neutral-dash ranges are now reported and fixed (ranges stay report-only) in RTL surfaces even when the block contains no RTL characters, such as a phone-only paragraph on an Arabic page. Lone emails, URLs and domains still require RTL context; `flipped-range` remains report-only and an explicit `dir="ltr"` is never changed.
- **Docs and README.** Rebuilt the static documentation site, added an Arabic README (`README.ar.md`) with a language switcher, and fixed its GitHub rendering (LTR code blocks, RTL lists and isolated inline ranges).
- Version alignment across the CLI, browser extension and VS Code extension.

## 0.5.2

- **Browser extension Help link.** The popup footer now has a small **Help** link (Arabic: **مساعدة**) that opens the usage guide and documentation in the popup's current language in a new tab. It is RTL-aware, keyboard focusable, and gives first-time users a direct path to the rules and setup notes.
- Version alignment across the browser extension, VS Code extension and CLI. No rule or fixer changes.

## 0.5.1

- **VS Code Marketplace listing.** Bidi Lens is published on the Visual Studio Marketplace as `ha-ni12.bidi-lens` under the **Hani Lab** publisher. The VS Code README now leads with Marketplace install steps and includes the real Problems-panel screenshot, so the Marketplace overview shows the extension in action. No rule or engine changes; version alignment across the CLI, browser extension and VS Code extension.
- **VS Code Docs button.** A small **Docs** button in the status bar (and the **Bidi Lens: Open documentation** command) opens the usage guide in English or Arabic. Localized in both languages.

## 0.5.0

- **Browser extension: iframes and open shadow DOM.** The popup scans the top frame and every reachable subframe and merges the findings. Click-to-scroll, per-finding **Fix**, **Fix page** and **Before / After** are routed to the frame that owns each finding. Same-origin and permitted cross-origin frames are fixed and compared per frame; frames the extension cannot access are skipped. Scanning, highlights, outlines, fixes and the Before / After history now descend into open shadow roots, including nested ones, and auto-fix attaches a `MutationObserver` to each open shadow root (including roots of elements added later) so content added inside custom elements and in-place shadow text changes are fixed too. Closed shadow roots stay unreachable by design.
- **JSX/TSX attribute strings.** Literal `placeholder`, `title` and `alt` values (`attr="..."`, `attr='...'`, `attr={"..."}`) are scanned as rendered text in JSX/TSX, with entity offsets mapped back to source. Fixes isolate tokens and digit groups with U+2066 / U+2069 inside the value (`isolate-attr`) and close or remove bidi controls there. Dynamic expressions and template literals are skipped. Shared by the CLI, the language server and the VS Code extension.
- **VS Code screenshot.** A real capture of the installed VSIX in VS Code (Problems panel, diagnostics and editor squiggles) is stored under `release/screenshots/` and on the website.
- **Accessibility / RTL audit.** The browser e2e accessibility check now also runs on the Arabic popup: `lang="ar"`, `dir="rtl"`, accessible names for every button, labels for visible inputs, `alt` on images, zero letter-spacing on Arabic text, no horizontal overflow, and `<bdi dir="ltr">` around Latin fragments. The English and Arabic website pages were audited at desktop and mobile widths with zero issues.

## 0.4.0

- **Browser settings export / import**: the popup can export the global "Auto-fix by default" flag and per-site modes to `bidi-lens-settings.json`, and import them back. Imported site modes are registered when access is available; sites without access are skipped and reported.
- **Firefox package**: `npm run pack:firefox` builds `release/bidi-lens-firefox-<version>.zip` (Firefox 142+, MV3, Gecko id, `data_collection_permissions`). `compat.js` maps the promise-based `browser` namespace onto `chrome`; `autofix.js` reads storage with promises (callback fallback). `web-ext lint`: 0 errors, 0 warnings; loads as a temporary add-on in Firefox 162 headless.
- **Browser extension**: added `compat.js` to popup and auto-fix injection lists; Firefox keyboard shortcut still `Alt+Shift+B`.
- **CWS promo captures**: 1280×800 screenshots generated under `release/screenshots/` from the popup UI.
- **Accessibility check**: browser e2e now verifies accessible names on all popup buttons, alt attributes on images, labels on visible inputs, and `lang`/`dir`.

## 0.3.0

- **Language server (`bidi-lens-lsp`)**: zero-dependency LSP over stdio for any editor client. Full-sync diagnostics for HTML, CSS, Markdown/MDX, Vue, Svelte and JSX/TSX; Quick Fixes; explicit non-preferred range convention fix; `source.fixAll.bidiLens` source action; reads `bidi-lens.config.json` from the workspace root.
- **Browser extension per-finding Fix**: each fixable finding has its own **Fix** button; the single repair is recorded in the same Before / After history as Fix page.
- **Fix engine performance**: `applyEdits` now builds output in one pass instead of slicing the source per edit. The ~1 MB / 41k-finding benchmark dropped from ~16.6 s to ~1.0 s for `fixSource`.
- Tests: added LSP integration test and browser e2e coverage for the per-finding Fix button.

## 0.2.0

### CLI and core

- **More file types**: Markdown/MDX prose, Vue/Svelte templates (including their `<style>` blocks), and JSX/TSX text nodes. Code fences, inline code, JS strings, template literals and comments are skipped; link destinations and HTML/JSX tags are masked.
- **Inline `<style>` blocks and `style=""` attributes** on RTL elements are scanned for physical CSS and fixed to logical equivalents.
- **Inline suppressions**: `bidi-lens-disable-next-line [rules]`, `bidi-lens-disable-line`, `bidi-lens-disable` / `bidi-lens-enable` in HTML/Markdown/Vue/Svelte comments, CSS comments and JSX comments.
- **`--sarif`**: SARIF 2.1.0 output with rule metadata, localized messages and locations, for code scanning.
- **Baselines and diffs**: `--baseline <file>`, `--update-baseline <file>` (config `baseline`), `--changed-only`, `--since <ref>`.
- **`--trojan-source`**: raw scan of any file for hidden bidi controls (LRM/RLM/ALM, embeddings, overrides, isolates, PDF/PDI), reported as errors; never edits.
- **`--fix-ranges` / config `fixRanges`**: opt-in isolation of neutral-dash ranges. Default remains report-only.
- Shared config parser (`src/core/config.js`) validates `fixRanges` and `baseline`.
- Deterministic fuzz/property tests for the scanners and fixer, plus `npm run bench`.

### VS Code extension

- **Bidi Lens: Scan workspace** command lints closed HTML/CSS/Markdown/Vue/Svelte/JSX/TSX files into the Problems panel with progress.
- New file types in diagnostics, Quick Fixes and Fix all.
- **Explicit range Quick Fix** (`wrap … in <bdi dir="ltr">`) offered as a non-preferred convention action; `bidiLens.fixRanges` makes it preferred and includes ranges in Fix all.
- Status bar item with the active file's finding count; clicking opens Problems.
- Inline styles and inline suppressions come from the shared core.

### Browser extension

- Keyboard shortcut **Alt+Shift+B** opens the Bidi Lens popup (`_execute_action`).

### Automation and community

- GitHub Actions CI (Node 20/22, tests, self-check, browser e2e, VS Code integration, packaging) and tag-triggered release workflow.
- Composite GitHub Action (`action.yml`) and pre-commit hook (`.pre-commit-hooks.yaml`).
- `CONTRIBUTING.md`, `SECURITY.md`, issue/PR templates, Dependabot, CODEOWNERS.
- Rule reference pages on the website (English + Arabic) with deep links from VS Code diagnostics.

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
