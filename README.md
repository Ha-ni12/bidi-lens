# Bidi Lens

A content-level bidirectional text linter for Arabic, Persian, Urdu and other RTL scripts.

**Website:** [ha-ni12.github.io/bidi-lens](https://ha-ni12.github.io/bidi-lens/) · [العربية](https://ha-ni12.github.io/bidi-lens/ar/) — the problem, how it works, the rules, how it compares, and install steps.

Most RTL tooling checks whether your **layout** mirrors. Bidi Lens checks whether your **text still reads correctly** after it does: emails and URLs whose punctuation gets stolen by the paragraph, phone numbers that lose their leading `+` or digit-group order, unbalanced bidi controls, RTL blocks left inheriting LTR direction, and digit ranges whose direction depends on the dash (see the note under the rules table).

It ships as two front ends over one shared rule engine:

- **CLI**: scans HTML and CSS files, **fixes what it finds** with `--fix` (or previews with `--fix-dry-run`), prints code frames, emits JSON, sets CI exit codes.
- **Browser extension (Manifest V3)**: scans the live rendered DOM of the tab you are on, highlights findings in place, **fixes the page for that tab** with one click (even on sites you don't own), can **auto-fix chosen sites** on every visit, copies a JSON report.

No runtime dependencies. No build step. Node 20+ for the CLI; Chromium 105+ for the extension.

```text
tests/fixtures/rtl-tokens.html  6 findings
     5:12    warning  flipped-range  The range "1–9" can display reversed in RTL text (the dash is neutral, so the numbers order right to left).
              fix: Wrap it in <bdi dir="ltr">1–9</bdi>, or put U+2066 before it and U+2069 after it.
   5 │   <p>المدة 1–9 دقائق، والسعر 10–20 دولاراً. راسلنا على user@example.com أو +90 555 123 4567.</p>
     5:56    warning  unisolated-token  "user@example.com" is an LTR token inside RTL text; punctuation and line breaks can reorder it.
              fix: Wrap it in <bdi dir="ltr">user@example.com</bdi>, or put U+2066 before it and U+2069 after it.
   5 │   <p>المدة 1–9 دقائق، والسعر 10–20 دولاراً. راسلنا على user@example.com أو +90 555 123 4567.</p>

✖ 6 warnings in 1 file (scanned 1)
```

## Rules

| Rule | Severity | Where | What it catches | Fix | Auto-fixed |
|---|---|---|---|---|---|
| `page-direction` | error | CLI + DOM | `<html lang="ar">` (or `fa`, `ur`, ...) without `dir="rtl"` or `dir="auto"` | `dir="rtl"` on `<html>` | Both, when `dir` is missing (an explicit `dir="ltr"` is left alone) |
| `rtl-block-ltr` | warning | CLI + DOM | A prose block that is majority RTL but inherits LTR | `dir="rtl"`, or `dir="auto"` for user content | Both, adds `dir="rtl"` |
| `unisolated-token` | warning | CLI + DOM | Email, URL or bare domain inside RTL text with no isolate | `<bdi dir="ltr">` or LRI/PDI | Both |
| `flipped-range` | warning | CLI + DOM | `1–9`, `10 — 20`, `3 - 5`, `1…9`: digits split by a neutral dash, so the range follows paragraph direction | `<bdi dir="ltr">1–9</bdi>` or LRI/PDI to pin LTR | Both, when LTR is the intended convention (see note below) |
| `flipped-number` | warning | CLI + DOM | `+90 555 123 4567` (leading `+`), space-separated digit groups | `<bdi dir="ltr">` or LRI/PDI | Both |
| `bidi-controls` | error | CLI + DOM | Unclosed LRI/RLI/FSI/LRE/RLE/LRO/RLO, or a stray PDI/PDF | Close or remove the control | Both (close unclosed controls at the end of the text, remove stray closers) |
| `bidi-override` | warning | CLI + DOM | LRO/RLO in text (the Trojan Source class of visual reordering) | Remove it; use `<bdi>` or `dir` | No, manual review |
| `invalid-dir` | warning | CLI + DOM | `dir="sideways"`, `dir=""` | `ltr`, `rtl` or `auto` | Both, removes the attribute (browsers ignore it anyway) |
| `physical-css` | warning | CLI (CSS) | Physical `left`/`right` properties in an explicit RTL scope (`[dir="rtl"]`, `:dir(rtl)`, `[lang="ar"]`, ...) | Logical equivalents, e.g. `margin-inline-end` | CLI `--fix` only (the extension scans the DOM, not CSS files) |
| `rtl-text-align` | warning | DOM only | Computed `text-align: left` on an RTL-majority block | `text-align: start` | Extension "Fix page" (inline `text-align: start`); CLI cannot see it |

`rtl-text-align` needs computed style, so it only exists in the extension. Everything else is shared between both front ends.

**A note on ranges.** With a neutral dash, `1–9` follows the paragraph direction, so in Arabic RTL text it reads right-to-left — start on the right, matching `من 1 إلى 9`. Many Arabic readers expect exactly that, and Arabic Wikipedia renders date and year ranges this way. Isolating the range pins it to LTR (`1–9` visually left-to-right), matching how `1-9` with an ASCII hyphen renders. `flipped-range` therefore flags a convention choice rather than an unconditional bug: leave the range alone for RTL flow, or use the isolate when LTR is the intended convention (the auto-fix applies the LTR convention).

## What counts as a bug (and what does not)

The rules are deliberately narrow so that a clean report means something:

- **`1-9` with an ASCII hyphen is safe** and is not reported. The hyphen is class ES, joins the digits into one number run, and does not flip. `1–9` (en dash), `1 — 9` (em dash), `3 - 5` (spaced hyphen), `1…9` and `1...9` are neutral between two numbers, so the runs order right-to-left. In Arabic reading that RTL flow is often what is intended; the rule flags it so the author can choose between RTL flow and an LTR isolate (see the note under the rules table).
- **A token alone is not reported.** `user@example.com` on its own line in an RTL block has nothing to reorder against. A token is reported when the surface (or its block, across sibling text nodes) contains RTL text. DOM mode applies the same rule, so a link that is just a domain is not flagged.
- **Digits led by Latin text in the same run are left alone.** By rule W7 of the Unicode bidi algorithm, digits that follow Latin letters join that LTR run: in an RTL paragraph, `Tel. +90 555 123 4567` and `Bateson, 2003, pp. 96–103` already render left-to-right and are not flagged. The Arabic-led versions (`اتصل +90 555 123 4567`, `صفحات 96–103 هنا`) are. A range with no earlier strong character takes the paragraph direction and is flagged.
- **A space inside a date/time is not a digit group.** `05/03/2011 02:03GMT` does not produce a bogus `2011 02` group; digit groups touching `/`, `:` or `-` are ignored.
- **A lone label is not prose.** The block rule wants at least two RTL words (or 12+ RTL letters). A one-word language switcher is not nagged as a paragraph.
- **Isolation is respected.** Tokens inside paired LRI/PDI or LRE/PDF, and anything inside `<bdi dir="ltr">`, `dir="ltr"` spans, code blocks (`pre`, `code`, `kbd`, `samp`), `contenteditable`, or a block whose `dir` is explicit (including a terminal with `dir="ltr"`) is left alone.
- **Descendants with their own `dir` do not taint their container.** A row of buttons where the Arabic button has `dir="rtl"` is judged by its own text and that button is judged separately.
- **`dir="auto"` resolves from the first strong character**, in both CLI and DOM mode.
- **Only what renders is scanned.** CLI skips `script`, `style`, `noscript`, `template`, `title`, `textarea`, `hidden`; DOM skips what is not visible (`display: none`, `visibility: hidden`, `hidden`). `aria-label` is spoken, not rendered, so it is excluded; visible attributes `placeholder`, `title` and `alt` are scanned.
- **One root cause at a time.** If `page-direction` fires, block-direction noise on that page is suppressed in both modes.
- **The CSS rule stays in its lane.** It only inspects rules the author explicitly scoped to RTL. General physical-property migration is already covered by [`rtl-lint`](https://www.npmjs.com/package/rtl-lint) and [`bidi-guard`](https://www.npmjs.com/package/bidi-guard); Bidi Lens complements them rather than duplicating them.

## CLI

Once published:

```sh
npm install -g bidi-lens     # global CLI
npx bidi-lens .              # or run without installing
```

From a checkout, run `node bin/bidi-lens.js [paths...] [options]` (or `npm link` to get the `bidi-lens` binary).

```sh
node bin/bidi-lens.js [paths...] [options]
```

Paths can be files or directories. Directories are walked recursively for `.html`, `.htm`, `.xhtml` and `.css`, skipping hidden directories and common build/dependency directories (`node_modules`, `.git`, `dist`, `build`, `.next`, `out`, `coverage`, `vendor`, ...).

| Option | Effect |
|---|---|
| `--fix` | Rewrite files in place with every safe fix, then re-scan and report what is left |
| `--fix-dry-run` | Show the fixes that `--fix` would apply, without writing anything |
| `--json` | Machine-readable report (see below) |
| `--lang <en\|ar>` | Output language: English (default) or Arabic |
| `--quiet` | List only errors; counts still include warnings |
| `--max-warnings <n>` | Exit 1 when warnings exceed `n` (`-1` disables) |
| `--ignore <name>` | Skip a directory name, relative path, or `*` glob. Repeatable |
| `--config <file>` | Config file (default `bidi-lens.config.json` in cwd) |
| `--no-color` / `--color` | Force plain output or force ANSI colors (also honors `NO_COLOR` and TTY detection) |
| `-h`, `--help` / `-v`, `--version` | Help / version |

Exit codes are based on the findings that **remain** after fixing: `0` clean (or within the warning budget), `1` lint failure, `2` usage, config or I/O error.

### Autofix

`--fix` repairs the source instead of only describing the problem:

```sh
bidi-lens ar/ --fix              # rewrite files
bidi-lens ar/ --fix-dry-run      # preview: "would fix ..."
bidi-lens ar/ --fix --max-warnings 0   # fix, then fail if warnings remain
```

What each fix does:

- **Tokens and ranges in text** are wrapped in `<bdi dir="ltr">…</bdi>`.
- **Tokens and ranges inside attribute values** (`placeholder`, `title`, `alt`) cannot hold tags, so they are wrapped with U+2066 / U+2069 (LRI / PDI).
- **Unclosed controls** get their matching closer appended at the end of the text node (or attribute value); **stray closers** (PDI/PDF without an opener) are removed. Overrides (RLO/LRO) are never silently rewritten: a balanced override stays as a manual warning.
- **`page-direction`** gets `dir="rtl"` on `<html>` when `dir` is missing. An explicit `dir="ltr"` on an Arabic page is left for a human, because a bilingual page can be deliberate.
- **`rtl-block-ltr`** gets `dir="rtl"` on the block.
- **`invalid-dir`** removes the attribute; browsers ignore invalid `dir` values, so nothing visual changes.
- **`physical-css`** replaces the property or value with its logical equivalent (`margin-left` → `margin-inline-end`, `text-align: left` → `text-align: end`, `float: right` → `float: inline-start`, `left` → `inset-inline-end`, ...).

Fixes run in passes until nothing fixable remains (at most 5), because one fix can uncover the next: adding `dir="rtl"` to a block reveals the unisolated tokens inside it, and removing an invalid `dir` can turn a div into an RTL block that needs a direction. Files are only written when their content actually changes, and fixing an already-fixed file is a no-op.

```text
tests/fixtures/rtl-tokens.html  6 fixes applied
  fixed      flipped-range  wrap 1–9 in <bdi dir="ltr">
  fixed      flipped-range  wrap 10–20 in <bdi dir="ltr">
  fixed      unisolated-token  wrap user@example.com in <bdi dir="ltr">
  fixed      flipped-number  wrap +90 555 123 4567 in <bdi dir="ltr">
  fixed      unisolated-token  wrap https://example.org/pricing in <bdi dir="ltr">
  fixed      unisolated-token  wrap example.org in <bdi dir="ltr">

✔ 6 issues fixed. No bidi issues found in 1 file.
```

Before and after for one line (the paragraph inherits `dir="rtl"` from an Arabic page; on an LTR page the fixer first adds `dir="rtl"` to the `<p>`):

```html
<!-- page is <html lang="ar" dir="rtl"> -->
<!-- before: renders as "9–1" -->
<p>المدة 1–9 دقائق. راسلنا على user@example.com</p>

<!-- after: renders as "1–9" -->
<p>المدة <bdi dir="ltr">1–9</bdi> دقائق. راسلنا على <bdi dir="ltr">user@example.com</bdi></p>
```

The range wrapper is what fixes the visible flip (`<bdi>` isolates, unlike a plain `<span dir="ltr">`, and `dir="ltr"` overrides `bdi`'s default `auto` because `1–9` has no strong character). The email wrapper is defensive: `user@example.com` already renders left-to-right in this sentence, but addresses that start or end with digits (or sit against punctuation and line breaks) can reorder without isolation, so the fixer wraps the whole class consistently.

Rules disabled in config (`"off"`) are not applied, and rules with a severity override keep that severity in the remaining report. `--fix-dry-run` prints the same list as `would fix` and never writes. Review the diff like any other codemod before committing.

### Configuration

`bidi-lens.config.json`:

```json
{
  "ignore": ["legacy", "vendor/**"],
  "rules": {
    "physical-css": "off",
    "unisolated-token": "error"
  },
  "maxWarnings": 0,
  "language": "ar"
}
```

Rule values: `"off"`, `"warning"`, `"error"` (also `"warn"` and the numeric ESLint-style `0`/`1`/`2`). Unknown rule names and unknown severities are reported as usage errors so typos do not silently do nothing. `language` is `"en"` or `"ar"`. CLI flags override config values.

### Languages (English / Arabic)

The report, fix descriptions, JSON messages and the extension popup are available in English and Arabic.

- **CLI**: `bidi-lens ar/ --lang ar`, or set `"language": "ar"` in the config. The default is English. `--lang` overrides the config. Rule names, severities, JSON keys and option names stay in English so machine-readable output and CI scripts remain stable; only the human-readable `message`, `suggestion` and fix `description` are translated.
- **Extension**: the popup has a language button (`ع` / `EN`) in the header. On first run it follows the browser language (Arabic browsers get Arabic), then remembers your choice in `localStorage`. Switching to Arabic flips the popup to RTL and translates the UI, the findings, the fix suggestions and the copied JSON.

Arabic counts follow Arabic plural rules (`خطأ واحد`, `خطآن`, `3 أخطاء`, `11 خطأً`), not a generic `n + s`.

### JSON output

```json
{
  "tool": "bidi-lens",
  "version": "0.1.0",
  "summary": { "files": 1, "errors": 0, "warnings": 6, "total": 6, "fixed": 0 },
  "results": [
    {
      "file": "tests/fixtures/rtl-tokens.html",
      "fixes": [],
      "findings": [
        {
          "rule": "flipped-range",
          "severity": "warning",
          "message": "The range “1–9” can display reversed in RTL text (the dash is neutral, so the numbers order right to left).",
          "suggestion": "Wrap it in <bdi dir=\"ltr\">1–9</bdi>, or put U+2066 before it and U+2069 after it.",
          "line": 5, "column": 12, "endColumn": 15,
          "text": "  <p>المدة 1–9 دقائق، ...",
          "token": "1–9"
        }
      ]
    }
  ]
}
```

CSS findings add a `selector` field naming the RTL-scoped selector. Control findings add `control` and `controlKind` (`unclosed`, `unmatched-close`, `override`). With `--fix` or `--fix-dry-run`, `summary.fixed` counts applied (or available) fixes and each result has a `fixes` array of `{ rule, description }`; `findings` then holds what remains. With `--lang ar`, only `message`, `suggestion` and fix `description` are Arabic; rule names, severities, JSON keys and `token` values stay stable.

## Browser extension

### Install (unpacked, local)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. **Load unpacked** and select the `extension/` directory of this repository.
4. Open any page and click the Bidi Lens toolbar icon. The popup scans immediately.

### What it does

- Injects the shared core files with `chrome.scripting` into the active tab, then runs the DOM scanner.
- Lists findings in the popup with severity, rule, message and fix. Clicking a finding scrolls the page to it.
- **Fix page** repairs the page in the current tab, for sites you don't own: tokens and ranges get U+2066 / U+2069 (LRI / PDI) around them in text and attributes, RTL blocks and pages get `dir="rtl"`, left-aligned RTL blocks get inline `text-align: start`, unclosed controls are closed and stray ones removed. The popup then re-scans and lists whatever needs a human (for example overrides). Nothing is persisted: reloading the tab restores the original page.
- **Before / After** switch: once Fix page has recorded changes, a segmented control appears in the counts row. **Before** restores the original text, attributes and inline styles in place (no reload) and lists the original findings again; **After** re-applies the same fixes. The history lives in the tab's content-script world, so it survives closing and reopening the popup until the page reloads or auto-fix takes over. Auto-fix passes are not recorded, since the observer would immediately re-fix a reverted page.
- **Site mode** (per site): a segmented control in the popup sets what Bidi Lens does on the current origin — **Off**, **Auto-fix**, or **Force RTL**. Choosing Auto-fix or Force RTL asks Chrome for access to that site only (optional host permission), stores `{ mode }` in `chrome.storage.sync` and registers a small content script for that origin:
  - **Auto-fix** fixes the open page immediately. On later visits the page is fixed as it loads, and a mutation observer keeps fixing added nodes and in-place text changes (SPAs, infinite scroll) with a 250 ms debounce, scanning only the changed subtrees. Its pass is not recorded in the Before / After history because the observer would immediately re-fix a reverted page.
  - **Force RTL** sets `direction: rtl !important` inline on `<html>` and `<body>` through the CSSOM (so a page's `style-src` CSP cannot block it) without rewriting any text, and its content script runs at `document_start` so the page does not flash left-to-right. Elements with their own explicit `dir` (code blocks, embedded widgets) keep it. Switching Off restores the previous inline values.
  - **Off** stops the observer or removes the forced direction on the open tab, removes the stored mode, unregisters the script and drops the narrow site permission. Fixes already applied to the open tab stay until you reload.
- **Auto-fix by default** (global, off by default): a checkbox in the popup turns automatic fixing on for every new http(s) site. Enabling it asks for the broad optional host permission (`http://*/*`, `https://*/*`) and registers one content script for all http(s) sites; sites without a stored mode then use Auto-fix, while a per-site **Off** or **Force RTL** overrides the default. Turning it off removes the broad grant and the global script; explicit per-site modes keep working when their narrow origins survive, otherwise Chrome is asked for those origins in the same click and any that are still denied are cleaned up. If you revoke the broad access in Chrome's extension settings, the next popup open turns the setting back off.
- Language button in the header: switches the popup between English and Arabic (RTL layout), persists the choice, and follows the browser language on first run. In Arabic, code fragments inside messages and fix suggestions are isolated with `<bdi dir="ltr">` so tags and ranges keep their order.
- The popup follows the portfolio design system on a near-black canvas with hairline borders, monospace metadata, system fonts only, light theme via `prefers-color-scheme`, reduced-motion support, and a palette drawn from the logo (blue `#0052cc` / light blue `#5aa9ff`, green `#00c853` / `#00e676`). Rounded corners come from a transparent viewport with a rounded `.app` surface.
- Highlights findings in the page: text-level findings use the CSS Custom Highlight API (amber for warnings, red for errors), element-level findings get an outline.
- **Copy JSON** puts `{ page: { title, url }, findings }` on the clipboard.
- Restricted pages (`chrome://`, the Web Store, extension pages) produce a plain error message instead of a crash.
- Rescans on demand with **Scan page**.

### Permissions and privacy

- `activeTab` and `scripting`: inject the core when you open the popup and click Scan or Fix page, and apply a site mode to the open tab.
- `storage`: remember the per-site modes and the "Auto-fix by default" setting (and nothing else).
- **Optional host permissions** (`http://*/*`, `https://*/*`): nothing is granted at install. A narrow per-site origin is requested only when you pick Auto-fix or Force RTL for that site and removed when you pick Off. The broad http(s) origins are requested only when you tick "Auto-fix by default", and removed when you untick it (explicit sites keep their narrow origins where Chrome retains them). There is no `<all_urls>` content script in the manifest.
- No background worker, no network requests. Everything happens locally in the tab; the only output is what you copy to the clipboard.

### Why a DOM scanner if there is a CLI?

Server-rendered source and the rendered DOM disagree more often than they should: `dir="auto"` has to be resolved, styles can set `direction` without a `dir` attribute, computed `text-align` is invisible to a static scan, and SPAs assemble text at runtime. The DOM mode reads what the browser actually resolved. The trade-off is that its findings carry a CSS selector and a snippet instead of a source line, which is why the CLI still exists for CI.

## Limitations

- **`dir` is only read from markup.** CSS `direction` / `unicode-bidi` that changes a block's direction without a `dir` attribute is visible only to the extension.
- **The HTML parser is tolerant, not spec-complete.** It handles comments, raw-text elements (`script`, `style`, `textarea`, ...), void elements, implicit closing of `p`/`li`/table cells, and named/numeric entities. Malformed nesting may shift a reported line or miss a construct. The DOM mode is the accurate mode.
- **Autofix is mechanical and scoped.** `--fix` repairs the rules listed in the table and nothing else. Overrides, an explicit `dir="ltr"` on `<html>`, computed `text-align`, and anything generated by JavaScript are left for a human. Review the diff like any codemod before committing.
- **"Fix page" is per-tab and temporary.** It changes the live DOM of the current tab only; other visitors and the site's source are untouched, reloading restores the original page, and a framework that re-renders text can undo it (click Fix page again, or turn on Auto-fix for the site). The Before / After switch replays the recorded fix session; it does not undo edits the page itself made after fixing. It cannot change external CSS files; it fixes alignment by setting inline `text-align: start`.
- **Auto-fix and Force RTL cover the top frame only.** Registered content scripts run in the main frame; text inside iframes and shadow DOM is not scanned. Auto-fix cannot edit external CSS files, and switching a site to Off or Force RTL does not undo fixes already applied to the open tab until you reload.
- **Force RTL is a blunt direction switch, not a bidi fix.** It sets `direction: rtl` on `html` and `body`; blocks that pin their own `direction`/`dir`, and token-level issues (ranges, unisolated emails, controls), are unaffected. Use Auto-fix or Fix page for those. "Auto-fix by default" grants access to all http(s) sites until you turn it off or revoke it in Chrome's settings; per-site modes keep the narrow grant model.
- **No JSX/TSX/Vue/Svelte/MDX parsing.** HTML and CSS files only. Rendered component libraries are covered by the extension.
- **The CSS rule is intentionally narrow.** Only explicitly RTL-scoped selectors are checked. Common at-rules (`@media`, `@supports`, `@layer`, ...) are traversed; `@keyframes` is skipped, and rules nested inside a selector are not resolved against their parent selector.
- **Heuristic token detection.** Bare domains require a known TLD list. Email, URL, international phone and digit-group patterns are intentionally conservative, but unusual copy can still slip through or be flagged. Use config to silence a rule that does not suit your content.

## Packaging & release

```sh
npm run pack:extension   # validate extension/ and build release/bidi-lens-extension-<version>.zip
npm run release          # extension zip + npm tarball (release/bidi-lens-<version>.tgz)
```

- The extension zip is the Chrome Web Store upload (or unzip / Load unpacked for a local install). It contains only runtime files; the icon SVG sources are left out.
- The packager fails if the manifest version differs from `package.json`, the manifest description exceeds 132 characters, or the manifest / popup references a missing file.
- Store listing copy and permission justifications live in `STORE_LISTING.md`; the privacy policy is `PRIVACY.md`; history is in `CHANGELOG.md`.
- Nothing is published automatically: `npm publish` and the Chrome Web Store upload are manual steps. `release/` is git-ignored.

## Development

```sh
npm test          # unit + CLI tests (node:test, no dependencies)
npm run self      # dogfood: lint the extension's own HTML
npm run e2e       # real-browser check (see below)
```

Zero runtime dependencies; `node:test` is the only test framework.

### Layout

```text
bin/bidi-lens.js        CLI entry point
src/cli.js              argument parsing, discovery, config, exit codes
src/core/browser.js     loads the shared classic scripts for Node
src/core/html.js        tolerant HTML tokenizer/tree, direction resolution, raw offsets, HTML fixes
src/core/css.js         RTL-scoped CSS physical-property scanner and fixes
src/core/fix.js         edit application, multi-pass fixing, rule config filtering
src/format/pretty.js    terminal output with code frames and fix lists
src/format/json.js      JSON report
extension/core/*.js     shared rule engine (classic scripts, no build step)
  chars.js              script detection, direction helpers, control names
  i18n.js               English / Arabic catalog for findings, fixes, popup and CLI
  tokens.js             token extraction, isolated ranges
  controls.js           bidi control balance
  rules.js              rule metadata + text surface / block rules
  dom.js                live DOM scanner, scoped fixer, highlights, focus (extension only)
extension/autofix.js    per-site mode content script (auto-fix observer + scoped fixes, Force RTL style, storage sync)
extension/popup.*       popup UI
extension/icons/        icon sources (icon.svg, icon-small.svg) and PNG exports
                        16/32 = simplified toolbar variant, 48/64/128 = full artwork
extension/manifest.json MV3 manifest
tests/                  node:test suites and fixtures
scripts/e2e-browser.mjs browser end-to-end check
scripts/pack-extension.mjs  validates extension/ and builds the release zip (zero deps)
docs/                   static project website (English + Arabic), served by GitHub Pages from /docs
release/                generated artifacts (git-ignored)
```

The rule engine is plain classic scripts attached to `globalThis.BidiLens`, so the same files are injected into pages by the extension and imported by Node without a bundler.

### End-to-end check

`npm run e2e` launches a real browser over the DevTools protocol (using Node's built-in `fetch` and `WebSocket`, no Playwright package) and checks:

1. **DOM scanner** against live pages: the fixture set, a page with DOM-only rules (`rtl-text-align`, visibility, `dir="auto"`), and an Arabic portfolio page that must come back clean.
2. **DOM fixer** on a live page: text and attribute tokens isolated, unclosed control closed, stray control removed, override left alone, and a second pass is a no-op.
3. **The actual extension popup**: opens the action popup, verifies findings render, element-level highlights land in the page, the click-to-focus handler runs, **Copy JSON** gives feedback, the English/Arabic toggle flips the popup to RTL and back, **Fix page** repairs the live DOM and re-scans clean, the **Before / After** switch restores and re-applies the exact DOM (and survives reopening the popup), reloading clears the history and restores the original findings, a clean page reports clean, and `chrome://version/` shows the restricted-page error.
4. **Site modes and auto-fix**: switches a site Off → Auto-fix, checks the registered content script and stored config, verifies the open page is fixed, adds a node and changes text in place (both fixed by the observer), fixes an attribute on a new element, reloads to confirm auto-fix runs on page load; switches to Force RTL and checks the `document_start` registration, inline direction on `html`/`body` and that the observer stopped; switches Off and verifies the registration/config are gone and reload restores the text; enables **Auto-fix by default**, checks the global registration and on-load fixing without a per-site config, verifies a per-site Off overrides the default and an explicit Auto survives turning the default off, then cleans up. A separate block checks Force RTL on an LTR page (computed `direction` flips on `html`/`body`, survives reload, Off restores it).

The test uses a temporary copy of `extension/` with test-only additions: a tiny service worker (so the script can call `chrome.action.openPopup()`) and host permissions for the local test server and http(s) origins (standing in for the optional permissions a real user grants through Chrome's prompt: `activeTab` on a toolbar click, per-site access, and the broad grant behind "Auto-fix by default"). The shipped extension is unchanged.

Browsers: the script looks for Playwright's Chromium, system Chromium, or Chrome for Testing (`CHROME_PATH` overrides). Branded Chrome 137+ ignores `--load-extension` on the command line, so it cannot run the extension phase; manual unpacked loading in `chrome://extensions` still works.

## Prior art

- [`BiDi`](https://chromewebstore.google.com/detail/bidi/maeehdhikmgcanijjfbfpmjboekddcdm) ([ekrako/bidi](https://github.com/ekrako/bidi), MIT): per-site direction switcher (`None` / `Auto` / `Full RTL`) that sets direction on RTL-majority elements. Bidi Lens covers the overlapping per-site Auto-fix / Force RTL modes but is a linter and conservative autofixer first: findings and reports, token-level bidi fixes (isolates, ranges, controls, overrides), a Before / After diff, Arabic UI, and a CLI for CI.
- [`rtl-lint`](https://www.npmjs.com/package/rtl-lint): CSS/Tailwind physical properties, `dir`, icons.
- [`bidi-guard`](https://www.npmjs.com/package/bidi-guard): CSS/structure rules for React, Next, Vue, Svelte, Tailwind, with autofix.
- `rtlcheck`: Playwright-based layout/overflow audit.

Bidi Lens is the content-level counterpart: reading order, neutral-separated ranges, unisolated tokens, control balance, and the narrow slice of CSS where an explicit RTL scope makes a physical property a bug.

## License

MIT
