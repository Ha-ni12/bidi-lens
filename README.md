# Bidi Lens

**English** | [العربية](README.ar.md)

<p align="center">
  <img src="https://ha-ni12.github.io/bidi-lens/assets/icon128.png" width="96" height="96" alt="Bidi Lens logo">
</p>

A content-level bidirectional text linter for Arabic, Persian, Urdu and other RTL scripts.

[![CI](https://github.com/Ha-ni12/bidi-lens/actions/workflows/ci.yml/badge.svg)](https://github.com/Ha-ni12/bidi-lens/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/Ha-ni12/bidi-lens)](https://github.com/Ha-ni12/bidi-lens/releases) [![npm](https://img.shields.io/npm/v/bidi-lens)](https://www.npmjs.com/package/bidi-lens) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Website:** [ha-ni12.github.io/bidi-lens](https://ha-ni12.github.io/bidi-lens/) · [العربية](https://ha-ni12.github.io/bidi-lens/ar/) — the problem, how it works, the rules, how it compares, and install steps.

Most RTL tooling checks whether your **layout** mirrors. Bidi Lens checks whether your **text still reads correctly** after it does: emails and URLs whose punctuation gets stolen by the paragraph, phone numbers that lose their leading `+` or digit-group order, unbalanced bidi controls, RTL blocks left inheriting LTR direction, and digit ranges whose direction depends on the dash (see the note under the rules table).

It ships as four interfaces over one shared rule engine:

- **CLI**: scans HTML and CSS files, **fixes what it finds** with `--fix` (or previews with `--fix-dry-run`), prints code frames, emits JSON, sets CI exit codes.
- **Browser extension (Manifest V3)**: scans the live rendered DOM of the tab you are on — including reachable iframes and open shadow roots — highlights findings in place, **fixes the page for that tab** with one click (even on sites you don't own), can **auto-fix chosen sites** on every visit, copies a JSON report.
- **VS Code extension**: reports findings in the Problems panel for open HTML, CSS, Markdown, Vue, Svelte and JSX/TSX files (including literal `placeholder`/`title`/`alt` attribute strings), offers a Quick Fix for every safe fix, can scan a workspace, and can **fix all safe issues in a file** from the command palette or on save.
- **Language server (`bidi-lens-lsp`)**: speaks LSP over stdio so Neovim, Helix, Zed, Emacs, JetBrains and other clients get the same diagnostics, quick fixes and fix-all source action.

No runtime dependencies. No build step. Node 20+ for the CLI; Chromium 105+ for the browser extension; VS Code 1.85+ for the VS Code extension.

```text
tests/fixtures/rtl-tokens.html  6 findings
     5:12    warning  flipped-range  The range “1–9” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.
              fix: If you want left-to-right order, wrap it in <bdi dir="ltr">1–9</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.
   5 │   <p>المدة 1–9 دقائق، والسعر 10–20 دولاراً. راسلنا على user@example.com أو +90 555 123 4567.</p>
     5:56    warning  unisolated-token  "user@example.com" is an LTR token inside RTL text; punctuation and line breaks can reorder it.
              fix: Wrap it in <bdi dir="ltr">user@example.com</bdi>, or put U+2066 before it and U+2069 after it.
   5 │   <p>المدة 1–9 دقائق، والسعر 10–20 دولاراً. راسلنا على user@example.com أو +90 555 123 4567.</p>

✖ 6 warnings in 1 file (scanned 1)
```

## Showcase

Real captures of the extension running on a real file in VS Code and on the Bidi Lens website.

### VS Code extension

Diagnostics in the Problems panel, Quick Fixes in the editor, and Fix all:

![Bidi Lens Quick Fix menu in VS Code](https://ha-ni12.github.io/bidi-lens/assets/showcase/vscode-quickfix-en.png)

![Bidi Lens Fix all safe issues in VS Code](https://ha-ni12.github.io/bidi-lens/assets/showcase/vscode-fix-all-en.gif)

### Browser extension

Scanning the Bidi Lens website itself, fixing the page, and comparing Before / After:

![Bidi Lens popup scanning the Bidi Lens website](https://ha-ni12.github.io/bidi-lens/assets/showcase/popup-website-en.png)

![Bidi Lens popup in Arabic](https://ha-ni12.github.io/bidi-lens/assets/showcase/popup-website-ar.png)

![Bidi Lens Fix page and Before / After in the popup](https://ha-ni12.github.io/bidi-lens/assets/showcase/popup-fix-page-en.gif)

## Rules

| Rule | Severity | Where | What it catches | Fix | Auto-fixed |
|---|---|---|---|---|---|
| `page-direction` | error | CLI + DOM | `<html lang="ar">` (or `fa`, `ur`, ...) without `dir="rtl"` or `dir="auto"` | `dir="rtl"` on `<html>` | CLI and VS Code: both, when `dir` is missing. Browser: text fixes leave `<html>` alone; the finding's own **Fix** flips the root. An explicit `dir="ltr"` is left alone |
| `rtl-block-ltr` | warning | CLI + DOM | A prose block that is majority RTL but inherits LTR | `dir="rtl"`, or `dir="auto"` for user content | Both, adds `dir="rtl"` |
| `unisolated-token` | warning | CLI + DOM | Email, URL or bare domain inside RTL text with no isolate | `<bdi dir="ltr">` or LRI/PDI | Both |
| `flipped-range` | warning | CLI + DOM | `1–9`, `10 — 20`, `3 - 5`, `1…9`: digits split by a neutral dash, so the range follows paragraph direction | `<bdi dir="ltr">1–9</bdi>` or LRI/PDI to pin LTR | No, report-only; isolate manually if LTR is intended (see note below) |
| `flipped-number` | warning | CLI + DOM | `+90 555 123 4567` (leading `+`), space-separated digit groups, plus-separated groups (`7+1`), multi-digit hyphen ranges (`2026-2027`) | `<bdi dir="ltr">` or LRI/PDI | Both |
| `bidi-controls` | error | CLI + DOM | Unclosed LRI/RLI/FSI/LRE/RLE/LRO/RLO, or a stray PDI/PDF | Close or remove the control | Both (close unclosed controls at the end of the text, remove stray closers) |
| `bidi-override` | warning | CLI + DOM | LRO/RLO in text (the Trojan Source class of visual reordering) | Remove it; use `<bdi>` or `dir` | No, manual review |
| `invalid-dir` | warning | CLI + DOM | `dir="sideways"`, `dir=""` | `ltr`, `rtl` or `auto` | Both, removes the attribute (browsers ignore it anyway) |
| `physical-css` | warning | CLI + VS Code | Physical `left`/`right` properties in an explicit RTL scope (`[dir="rtl"]`, `:dir(rtl)`, `[lang="ar"]`, ...) | Logical equivalents, e.g. `margin-inline-end` | CLI `--fix` and VS Code (the browser extension scans the DOM, not CSS files) |
| `rtl-text-align` | warning | Browser extension | Computed `text-align: left` on an RTL-majority block | `text-align: start` | Browser "Fix page" (inline `text-align: start`); static scanners cannot see it |

`rtl-text-align` needs computed style, so it only exists in the browser extension. Everything else is shared across all front ends (the VS Code extension uses the static CLI rules on HTML and CSS files). In the Auto-fixed column, "Both" means the CLI and the browser extension; the VS Code extension applies the same safe fixes from the shared core.

**A note on ranges.** With a neutral dash, `1–9` follows the paragraph direction, so in Arabic RTL text it reads right-to-left — start on the right, matching `من 1 إلى 9`. Many Arabic readers expect exactly that, and Arabic Wikipedia renders date and year ranges this way. Isolating the range pins it to LTR (`1–9` visually left-to-right), matching how `1-9` with an ASCII hyphen renders. `flipped-range` therefore flags a convention choice rather than an unconditional bug: leave the range alone for RTL flow, or use the isolate when LTR is the intended convention. No fixer wraps ranges automatically; turn the rule off in config if you always want RTL flow.

## What counts as a bug (and what does not)

The rules are deliberately narrow so that a clean report means something:

- **`1-9` with an ASCII hyphen is safe** and is not reported. The hyphen is class ES, joins the digits into one number run, and does not flip. Multi-digit hyphen ranges and dates (`2026-2027`, `2026-12-24`) are still isolated as `flipped-number` so adjacent punctuation and line breaks cannot reorder them. `1–9` (en dash), `1 — 9` (em dash), `3 - 5` (spaced hyphen), `1…9` and `1...9` are neutral between two numbers, so the runs order right-to-left. In Arabic reading that RTL flow is often what is intended; the rule flags it so the author can choose between RTL flow and an LTR isolate (see the note under the rules table).
- **A lone email, URL or domain is not reported.** `user@example.com` on its own line in an RTL block is a single LTR run with nothing to reorder against; it is reported once the surface (or its block, across sibling text nodes) contains RTL text. DOM mode applies the same rule, so a link that is just a domain is not flagged. Number groups, phones and neutral-dash ranges differ: the RTL paragraph direction alone reorders them, so `444 22 28` in a phone-only `<p>` or `<a>` on an RTL page is reported as `flipped-number` and isolated even when no RTL character sits next to it.
- **Digits led by Latin text in the same run are left alone.** By rule W7 of the Unicode bidi algorithm, digits that follow Latin letters join that LTR run: in an RTL paragraph, `Tel. +90 555 123 4567` and `Bateson, 2003, pp. 96–103` already render left-to-right and are not flagged. The Arabic-led versions (`اتصل +90 555 123 4567`, `صفحات 96–103 هنا`) are. A range with no earlier strong character takes the paragraph direction and is flagged.
- **A space inside a date/time is not a digit group.** `05/03/2011 02:03GMT` does not produce a bogus `2011 02` group; digit groups touching `/`, `:` or `-` are ignored.
- **A lone label is not prose.** The block rule wants at least two RTL words (or 12+ RTL letters). A one-word language switcher is not nagged as a paragraph.
- **Isolation is respected.** Tokens inside paired LRI/PDI or LRE/PDF, and anything inside `<bdi dir="ltr">`, `dir="ltr"` spans, code blocks (`pre`, `code`, `kbd`, `samp`), `contenteditable`, or a block whose `dir` is explicit (including a terminal with `dir="ltr"`) is left alone.
- **Descendants with their own `dir` do not taint their container.** A row of buttons where the Arabic button has `dir="rtl"` is judged by its own text and that button is judged separately.
- **`dir="auto"` resolves from the first strong character**, in both CLI and DOM mode.
- **Only what renders is scanned.** CLI skips `script`, `style`, `noscript`, `template`, `title`, `textarea`, `hidden`; DOM skips what is not visible (`display: none`, `visibility: hidden`, `hidden`). `aria-label` is spoken, not rendered, so it is excluded; visible attributes `placeholder`, `title` and `alt` are scanned in static HTML and in JSX/TSX when their value is a literal string.
- **One root cause at a time.** If `page-direction` fires, block-direction noise on that page is suppressed in scans. In the browser extension, **Fix page** still repairs RTL text blocks one by one (adding `dir="rtl"` to leaf text blocks, not layout containers) without flipping `<html>`; the root flip is the page-direction finding's own **Fix**.
- **The CSS rule stays in its lane.** It only inspects rules the author explicitly scoped to RTL. General physical-property migration is already covered by [`rtl-lint`](https://www.npmjs.com/package/rtl-lint) and [`bidi-guard`](https://www.npmjs.com/package/bidi-guard); Bidi Lens complements them rather than duplicating them.

## CLI

Install from npm or run it without installing:

```sh
npm install -g bidi-lens     # global CLI
npx bidi-lens .              # or run without installing
```

From a checkout, run `node bin/bidi-lens.js [paths...] [options]` (or `npm link` to get the `bidi-lens` binary).

```sh
node bin/bidi-lens.js [paths...] [options]
```

Paths can be files or directories. Directories are walked recursively for `.html`, `.htm`, `.xhtml`, `.css`, `.md`, `.mdx`, `.vue`, `.svelte`, `.jsx` and `.tsx`, skipping hidden directories and common build/dependency directories (`node_modules`, `.git`, `dist`, `build`, `.next`, `out`, `coverage`, `vendor`, ...).

- **Markdown/MDX**: prose lines are scanned; fenced code, inline code, link destinations and HTML/JSX tags are skipped. Fixes wrap tokens in `<bdi dir="ltr">…</bdi>`.
- **Vue/Svelte**: the template is parsed like HTML (including `<style>` blocks); `<script>` content is skipped.
- **JSX/TSX**: JS strings, template literals and comments are masked out; RTL JSX text is scanned and fixes insert `<bdi dir="ltr">…</bdi>`, which is valid JSX. Literal `placeholder`, `title` and `alt` attribute values (`attr="…"`, `attr='…'`, `attr={"…"}`) are scanned too, with entities decoded and offsets mapped back to source; dynamic expressions and template literals are skipped. Because an attribute value cannot hold tags, its fixes use U+2066 / U+2069 inside the value instead of `<bdi>`.
- **HTML**: `<style>` blocks and `style="…"` attributes on RTL elements are scanned for physical CSS; `script`, `style` text, `noscript`, `template`, hidden nodes and non-visible attributes stay excluded from prose checks.

| Option | Effect |
|---|---|
| `--fix` | Rewrite files in place with every safe fix, then re-scan and report what is left |
| `--fix-dry-run` | Show the fixes that `--fix` would apply, without writing anything |
| `--fix-ranges` | With `--fix`, also isolate neutral-dash ranges to LTR (convention; config `fixRanges`) |
| `--json` | Machine-readable report (see below) |
| `--sarif` | SARIF 2.1.0 report with rules and locations (for code scanning) |
| `--baseline <file>` | Suppress findings recorded in a baseline file (config `baseline`) |
| `--update-baseline <file>` | Write current findings to a baseline file and exit clean |
| `--changed-only` | Lint only files changed in git (staged, unstaged, and untracked) |
| `--since <ref>` | Git ref for `--changed-only` (default `HEAD`; implies `--changed-only`) |
| `--trojan-source` | Raw scan of any file for hidden bidi controls; reports errors and never edits |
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

- **Tokens and digit groups in text** (emails, URLs, bare domains, phone numbers, space-separated digit groups) are wrapped in `<bdi dir="ltr">…</bdi>`.
- **Tokens and digit groups inside attribute values** (`placeholder`, `title`, `alt`, in HTML and in literal JSX/TSX attribute strings) cannot hold tags, so they are wrapped with U+2066 / U+2069 (LRI / PDI).
- **`flipped-range` is never auto-fixed by default.** A neutral-dash range follows the paragraph direction; wrapping it is a convention choice. The rule is reported with a manual suggestion and left alone by `--fix`, the browser extension, and the VS Code extension. Opt into LTR isolation with `--fix-ranges`, config `"fixRanges": true`, or VS Code `bidiLens.fixRanges`.
- **Unclosed controls** get their matching closer appended at the end of the text node (or attribute value); **stray closers** (PDI/PDF without an opener) are removed. Overrides (RLO/LRO) are never silently rewritten: a balanced override stays as a manual warning.
- **`page-direction`** gets `dir="rtl"` on `<html>` when `dir` is missing. The CLI and VS Code apply it directly. In the browser extension, **Fix page** leaves the root direction alone (it repairs RTL text blocks instead) and the page-direction finding's own **Fix** flips `<html>`, guarded so LTR-positioned sliders and controls covered by the flip are pinned back to LTR. An explicit `dir="ltr"` on an Arabic page is left for a human, because a bilingual page can be deliberate.
- **`rtl-block-ltr`** gets `dir="rtl"` on the block.
- **`invalid-dir`** removes the attribute; browsers ignore invalid `dir` values, so nothing visual changes.
- **`physical-css`** replaces the property or value with its logical equivalent (`margin-left` → `margin-inline-end`, `text-align: left` → `text-align: end`, `float: right` → `float: inline-start`, `left` → `inset-inline-end`, ...).

Fixes run in passes until nothing fixable remains (at most 5), because one fix can uncover the next: adding `dir="rtl"` to a block reveals the unisolated tokens inside it, and removing an invalid `dir` can turn a div into an RTL block that needs a direction. Files are only written when their content actually changes, and fixing an already-fixed file is a no-op.

```text
tests/fixtures/rtl-tokens.html  4 fixes applied, 2 findings
  fixed      unisolated-token  wrap user@example.com in <bdi dir="ltr">
  fixed      flipped-number  wrap +90 555 123 4567 in <bdi dir="ltr">
  fixed      unisolated-token  wrap https://example.org/pricing in <bdi dir="ltr">
  fixed      unisolated-token  wrap example.org in <bdi dir="ltr">
     5:12    warning  flipped-range  The range “1–9” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.
              fix: If you want left-to-right order, wrap it in <bdi dir="ltr">1–9</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.
     5:30    warning  flipped-range  The range “10–20” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.
              fix: If you want left-to-right order, wrap it in <bdi dir="ltr">10–20</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.

✖ 2 warnings in 1 file (scanned 1, 4 fixed)
```

Before and after for one line (the paragraph inherits `dir="rtl"` from an Arabic page; on an LTR page the fixer first adds `dir="rtl"` to the `<p>`):

```html
<!-- page is <html lang="ar" dir="rtl"> -->
<!-- before: the phone can show its + on the wrong side and reorder its groups -->
<p>راسلنا على user@example.com أو +90 555 123 4567.</p>

<!-- after -->
<p>راسلنا على <bdi dir="ltr">user@example.com</bdi> أو <bdi dir="ltr">+90 555 123 4567</bdi>.</p>
```

`<bdi dir="ltr">` isolates the token from the surrounding RTL paragraph, unlike a plain `<span dir="ltr">`, and `dir="ltr"` overrides `bdi`'s default `auto` because these tokens have no strong character of their own. The email wrapper is defensive: `user@example.com` already renders left-to-right in this sentence, but addresses that start or end with digits (or sit against punctuation and line breaks) can reorder without isolation, so the fixer wraps the whole class consistently. Ranges are left as written; their direction is a convention choice.

Rules disabled in config (`"off"`) are not applied, and rules with a severity override keep that severity in the remaining report. `--fix-dry-run` prints the same list as `would fix` and never writes. Review the diff like any other codemod before committing.

### Inline suppressions

Suppress specific findings without disabling a rule for the whole project:

```html
<!-- bidi-lens-disable-next-line unisolated-token -->
<p>راسلنا على user@example.com</p>
<!-- bidi-lens-disable flipped-range -->
<p>المدة 1–9 دقائق.</p>
<!-- bidi-lens-enable -->
```

`bidi-lens-disable-line` suppresses the comment's own line. Omit rule names to suppress every rule. CSS comments (`/* bidi-lens-disable-next-line physical-css */`) and JSX comments (`{/* bidi-lens-disable-next-line */}` or `// bidi-lens-...`) support the same directives. Suppressed findings are not auto-fixed.

### Baselines, changed-only, SARIF and Trojan Source

```sh
# Record existing findings once, then fail CI only on new ones
bidi-lens . --update-baseline bidi-lens.baseline.json
bidi-lens . --baseline bidi-lens.baseline.json --max-warnings 0

# Lint only files changed in a pull request and emit SARIF
bidi-lens . --changed-only --since origin/main --sarif > bidi-lens.sarif

# Security scan for hidden bidi controls in any source file
bidi-lens src --trojan-source
```

Baseline fingerprints use file, rule, token/control/property and normalized line text (not line numbers), with counts for duplicates. `--trojan-source` reports LRM/RLM/ALM, embeddings, overrides, isolates and PDF/PDI as errors; it is read-only and cannot be combined with `--fix`.

A composite GitHub Action (`action.yml`) and a pre-commit hook (`.pre-commit-hooks.yaml`) run the same CLI.

### Language server (LSP)

`bidi-lens-lsp` (installed with the npm package) is a zero-dependency LSP server over stdio for any editor client. It supports full document sync, publishes diagnostics for HTML, CSS, Markdown/MDX, Vue, Svelte and JSX/TSX, and offers Quick Fixes, the explicit non-preferred range convention fix, and the `source.fixAll.bidiLens` source action. It reads `bidi-lens.config.json` from the initialized workspace root.

Example for Neovim (`init.lua`):

```lua
vim.lsp.start({
  name = "bidi-lens",
  cmd = { "bidi-lens-lsp" },
  root_dir = vim.fs.dirname(vim.fs.find({ "bidi-lens.config.json", ".git" }, { upward = true })[1]),
})
```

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

The report, fix descriptions, JSON messages, the browser extension popup, and VS Code diagnostics are available in English and Arabic.

- **CLI**: `bidi-lens ar/ --lang ar`, or set `"language": "ar"` in the config. The default is English. `--lang` overrides the config. Rule names, severities, JSON keys and option names stay in English so machine-readable output and CI scripts remain stable; only the human-readable `message`, `suggestion` and fix `description` are translated.
- **Browser extension**: the popup has a language button (`ع` / `EN`) in the header. On first run it follows the browser language (Arabic browsers get Arabic), then remembers your choice in `localStorage`. Switching to Arabic flips the popup to RTL and translates the UI, the findings, the fix suggestions and the copied JSON.
- **VS Code**: `bidiLens.language` (`auto`, `en`, `ar`) localizes diagnostic messages and quick-fix titles. `auto` follows the VS Code display language, then `language` in `bidi-lens.config.json`, then English.

Arabic counts follow Arabic plural rules (`خطأ واحد`, `خطآن`, `3 أخطاء`, `11 خطأً`), not a generic `n + s`.

### JSON output

```json
{
  "tool": "bidi-lens",
  "version": "0.5.5",
  "summary": { "files": 1, "errors": 0, "warnings": 6, "total": 6, "fixed": 0 },
  "results": [
    {
      "file": "tests/fixtures/rtl-tokens.html",
      "fixes": [],
      "findings": [
        {
          "rule": "flipped-range",
          "severity": "warning",
          "message": "The range “1–9” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.",
          "suggestion": "If you want left-to-right order, wrap it in <bdi dir=\"ltr\">1–9</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.",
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

## VS Code extension

![Bidi Lens diagnostics in the VS Code Problems panel](https://ha-ni12.github.io/bidi-lens/assets/showcase/vscode-overview-en.png)

### Install

Install **Bidi Lens** from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=ha-ni12.bidi-lens): open **Extensions** in VS Code (`Ctrl+Shift+X`), search for **Bidi Lens**, and click **Install** — or run:

```sh
code --install-extension ha-ni12.bidi-lens
```

Offline or from a release, download `bidi-lens-0.5.4.vsix` from the [v0.5.4 release](https://github.com/Ha-ni12/bidi-lens/releases/tag/v0.5.4) and install it:

```sh
code --install-extension bidi-lens-0.5.4.vsix
```

Or run **Extensions → … → Install from VSIX…** in VS Code. From a checkout, `npm run pack:vscode` builds `release/bidi-lens-<version>.vsix`.

### What it does

- **Diagnostics** in the Problems panel for open `.html`, `.htm`, `.xhtml`, `.css`, `.md`, `.mdx`, `.vue`, `.svelte`, `.jsx` and `.tsx` documents (including unsaved buffers), using the same static rules as the CLI. Each diagnostic links to its rule page on the website. Literal `placeholder`, `title` and `alt` attribute strings in JSX/TSX are included.
- **Quick Fix** lightbulb for every safe fix: wrap tokens in `<bdi dir="ltr">` (or U+2066/U+2069 in `placeholder`/`title`/`alt`, in HTML and in literal JSX/TSX attribute strings), close or remove bidi controls, add `dir="rtl"` to RTL pages and blocks, remove invalid `dir`, and rewrite physical CSS in RTL scopes.
- **Bidi Lens: Fix all safe issues in this file** in the command palette and editor context menu, or as the `source.fixAll.bidiLens` code action. `flipped-range` and bidi overrides are reported but never auto-changed unless `bidiLens.fixRanges` is enabled.
- **Explicit range Quick Fix**: a non-preferred `wrap … in <bdi dir="ltr">` action on `flipped-range` diagnostics lets you apply the LTR convention deliberately without enabling it for every fix.
- **Bidi Lens: Scan workspace** lints closed HTML/CSS/Markdown/Vue/Svelte/JSX/TSX files into the Problems panel with progress and a summary count.
- **Status bar** shows the active file's finding count (click opens Problems), with a small **Docs** button beside it that opens the usage guide in English or Arabic (also available as **Bidi Lens: Open documentation**).
- **Fix on save** through VS Code's standard code-action setting:

  ```json
  { "editor.codeActionsOnSave": { "source.fixAll.bidiLens": "explicit" } }
  ```

### Settings

| Setting | Default | Effect |
|---|---|---|
| `bidiLens.enable` | `true` | Turn diagnostics and quick fixes on or off. |
| `bidiLens.language` | `auto` | `auto`, `en`, or `ar` for diagnostics and quick-fix titles. `auto` follows the VS Code display language, then `bidi-lens.config.json`, then English. |
| `bidiLens.useConfigFile` | `true` | Read `bidi-lens.config.json` from the workspace folder root. |
| `bidiLens.rules` | `{}` | Per-rule `off` / `warning` / `error`; overrides the config file per rule. |
| `bidiLens.fixRanges` | `false` | Also isolate neutral-dash ranges to LTR when fixing (convention). |

The extension watches `bidi-lens.config.json` and re-lints open documents when it changes. It runs locally, makes no network requests, and only edits a file when you apply a fix or enable fix on save.

Scope: HTML, CSS, Markdown/MDX, Vue, Svelte and JSX/TSX text. No computed styles, so `rtl-text-align` stays browser-only; JS strings/comments and Markdown code are skipped. Diagnostics cover open documents automatically, and **Scan workspace** covers closed files on demand. See [`vscode/README.md`](vscode/README.md) for the extension's own readme.

## Browser extension

### Install (unpacked, local)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. **Load unpacked** and select the `extension/` directory of this repository.
4. Open any page and click the Bidi Lens toolbar icon. The popup scans immediately.

### What it does

- Injects the shared core files with `chrome.scripting` into the active tab and every frame it can reach (same-origin frames always; cross-origin frames when the extension has host access to them), then runs the DOM scanner over the document and its open shadow roots (including nested ones). Findings from every reachable frame are merged in the popup, and each finding remembers the frame it came from. Frames the extension cannot access (sandboxed or unpermitted origins) are skipped.
- Lists findings in the popup with severity, rule, message and fix. Clicking a finding scrolls its frame to it.
- **Fix page** repairs the text of the page in the current tab, for sites you don't own, without changing the page's layout direction: tokens (emails, URLs, phones, digit groups) get U+2066 / U+2069 (LRI / PDI) around them in text and attributes, RTL text blocks get `dir="rtl"` (leaf text blocks only — never layout containers), left-aligned RTL blocks get inline `text-align: start`, unclosed controls are closed and stray ones removed. The same fixes reach open shadow roots. **Fix page does not flip `<html>`**: the `page-direction` finding stays in the list with its own **Fix** button, and clicking it deliberately flips the root to RTL; a layout guard then pins LTR-positioned slider viewports and any control the flip would bury back to LTR, mirrors pill halves whose physical corner radii ended up on the inner seam, and records the changes so Before restores them. Neutral-dash ranges are reported but left as written, and overrides are never rewritten. Each fixable finding also has its own **Fix** button in the popup, which repairs just that finding and records it in the same Before / After history. Per-finding fixes and **Fix page** are routed to the frame that owns each finding, so every reachable frame is repaired in place. The popup then re-scans and lists whatever needs a human (for example overrides). Nothing is persisted: reloading the tab restores the original page.
- **Before / After** switch: once a manual fix has been recorded, a segmented control appears in the counts row. **Before** restores the original text, attributes and inline styles in place (no reload) and lists the original findings again; **After** re-applies the same fixes. The switch is applied to every frame that was fixed, together. The history lives in each frame's content-script world, so it survives closing and reopening the popup until the page reloads or auto-fix takes over. Auto-fix passes are not recorded, since the observer would immediately re-fix a reverted page.
- **Site mode** (per site): a segmented control in the popup sets what Bidi Lens does on the current origin — **Off**, **Auto-fix**, or **Force RTL**. Choosing Auto-fix or Force RTL asks Chrome for access to that site only (optional host permission), stores `{ mode }` in `chrome.storage.sync` and registers a small content script for that origin:
  - **Auto-fix** fixes the open page immediately, and its content script runs in every frame the extension can access. On later visits the page is fixed as it loads, and mutation observers on the document and on each open shadow root keep fixing added nodes and in-place text changes (SPAs, infinite scroll, custom elements) with a 250 ms debounce, scanning only the changed subtrees. Shadow roots of elements added later are observed as they appear. Its pass is not recorded in the Before / After history because the observer would immediately re-fix a reverted page.
  - **Force RTL** sets `direction: rtl !important` inline on `<html>` and `<body>` through the CSSOM (so a page's `style-src` CSP cannot block it) without rewriting any text, in every frame the extension can access, and its content script runs at `document_start` so the page does not flash left-to-right. Elements with their own explicit `dir` (code blocks, embedded widgets) keep it. Switching Off restores the previous inline values.
  - **Off** stops the observer or removes the forced direction on the open tab, removes the stored mode, unregisters the script and drops the narrow site permission. Fixes already applied to the open tab stay until you reload.
- **Auto-fix by default** (global, off by default): a checkbox in the popup turns automatic fixing on for every new http(s) site. Enabling it asks for the broad optional host permission (`http://*/*`, `https://*/*`) and registers one content script for all http(s) sites; sites without a stored mode then use Auto-fix, while a per-site **Off** or **Force RTL** overrides the default. Turning it off removes the broad grant and the global script; explicit per-site modes keep working when their narrow origins survive, otherwise Chrome is asked for those origins in the same click and any that are still denied are cleaned up. If you revoke the broad access in Chrome's extension settings, the next popup open turns the setting back off.
- **Export / Import settings** in the footer: downloads or restores a `bidi-lens-settings.json` file with the global Auto-fix by default flag and per-site modes. Imported modes are registered when access is available; sites without access are skipped.
- **Help link** in the footer opens the usage guide and documentation in the popup's language (English or Arabic) in a new tab.
- Language button in the header: switches the popup between English and Arabic (RTL layout), persists the choice, and follows the browser language on first run. In Arabic, code fragments inside messages and fix suggestions are isolated with `<bdi dir="ltr">` so tags and code fragments keep their order.
- The popup follows the portfolio design system on a near-black canvas with hairline borders, monospace metadata, system fonts only, light theme via `prefers-color-scheme`, reduced-motion support, and a palette drawn from the logo (blue `#0052cc` / light blue `#5aa9ff`, green `#00c853` / `#00e676`). Rounded corners come from a transparent viewport with a rounded `.app` surface.
- Highlights findings in the page: text-level findings use the CSS Custom Highlight API (amber for warnings, red for errors), element-level findings get an outline styled by a small `<style>` inserted into each document or shadow root that contains one. Nothing is left behind once highlights are cleared.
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

### Firefox package

`npm run pack:firefox` builds `release/bidi-lens-firefox-<version>.zip` for Firefox 142+ (MV3, Gecko id `bidi-lens@ha-ni12.github.io`, `data_collection_permissions: none`). `compat.js` maps Firefox's promise-based `browser` namespace onto `chrome` for the popup and content scripts, and `autofix.js` reads storage with promises. The package passes `web-ext lint` with 0 errors/warnings and loads as a temporary add-on in Firefox 162 headless; interactive popup testing in Firefox is still manual.

## Limitations

- **`dir` is only read from markup.** CSS `direction` / `unicode-bidi` that changes a block's direction without a `dir` attribute is visible only to the browser extension.
- **The HTML parser is tolerant, not spec-complete.** It handles comments, raw-text elements (`script`, `style`, `textarea`, ...), void elements, implicit closing of `p`/`li`/table cells, and named/numeric entities. Malformed nesting may shift a reported line or miss a construct. The DOM mode is the accurate mode.
- **Autofix is mechanical and scoped.** `--fix` repairs the rules listed in the table and nothing else. Overrides, neutral-dash ranges, an explicit `dir="ltr"` on `<html>`, computed `text-align`, and anything generated by JavaScript are left for a human. Review the diff like any codemod before committing.
- **"Fix page" is per-tab and temporary.** It changes the live DOM of the current tab only; other visitors and the site's source are untouched, reloading restores the original page, and a framework that re-renders text can undo it (click Fix page again, or turn on Auto-fix for the site). It does not change the page's layout direction by default: RTL text blocks get `dir="rtl"` individually, while flipping `<html>` is an explicit per-finding Fix. That flip is guarded for common LTR-built widgets (slider stages, covered controls), but a site whose own CSS was written for LTR only (hard-coded corners, physical positioning) can still look wrong in RTL — that is the site's own RTL bug. The Before / After switch replays the recorded fix session; it does not undo edits the page itself made after fixing. It cannot change external CSS files; it fixes alignment by setting inline `text-align: start`.
- **Cross-origin frames need host access.** The popup and auto-fix scan the top frame and every same-origin subframe; cross-origin subframes are included when the extension has been granted access to them (a per-site mode for that origin, or the optional global access behind "Auto-fix by default"). Frames the extension cannot reach, such as sandboxed frames with an opaque origin, are skipped. Auto-fix cannot edit external CSS files, and switching a site to Off or Force RTL does not undo fixes already applied to the open tab until you reload.
- **Only open shadow roots are scanned.** Closed shadow roots (`attachShadow({ mode: "closed" })`) are unreachable by design. Open shadow roots are scanned and fixed, including nested ones; a finding inside one is highlighted and outlined in place and routed to the frame that owns it.
- **Force RTL is a blunt direction switch, not a bidi fix.** It sets `direction: rtl` on `html` and `body`; blocks that pin their own `direction`/`dir`, and token-level issues (ranges, unisolated emails, controls), are unaffected. Use Auto-fix or Fix page for those. "Auto-fix by default" grants access to all http(s) sites until you turn it off or revoke it in Chrome's settings; per-site modes keep the narrow grant model.
- **JSX/TSX, Vue and Svelte are scanned as text, not compiled.** JSX/TSX string literals, template literals and comments are masked out; RTL JSX text and literal attribute strings (`placeholder`, `title`, `alt`) are scanned. Dynamic attribute expressions, template-literal attributes and text built at runtime are left to the browser extension, which reads the rendered DOM. MDX is scanned with the Markdown rules. Rendered component libraries are covered by the browser extension.
- **VS Code diagnostics cover open documents; Scan workspace covers closed files on demand.** It reads files from disk when you run it and does not keep watching them. `rtl-text-align` needs computed styles and stays in the browser extension.
- **The CSS rule is intentionally narrow.** Only explicitly RTL-scoped selectors are checked. Common at-rules (`@media`, `@supports`, `@layer`, ...) are traversed; `@keyframes` is skipped, and rules nested inside a selector are not resolved against their parent selector.
- **Heuristic token detection.** Bare domains require a known TLD list. Email, URL, international phone and digit-group patterns are intentionally conservative, but unusual copy can still slip through or be flagged. Use config to silence a rule that does not suit your content.

## Packaging & release

```sh
npm run pack:extension   # validate extension/ and build release/bidi-lens-extension-<version>.zip
npm run pack:vscode      # stage the shared core and build release/bidi-lens-<version>.vsix
npm run pack:firefox     # build release/bidi-lens-firefox-<version>.zip (Firefox MV3)
npm run release          # Chrome zip + Firefox zip + VS Code VSIX + npm tarball
```

- The browser extension zip is the Chrome Web Store upload (or unzip / Load unpacked for a local install). It contains only runtime files; the icon SVG sources are left out.
- The VS Code VSIX bundles the shared core under `vscode/vendor/` (generated and git-ignored) and is attached to the GitHub release.
- The Firefox zip is a temporary-load/AMO package: the manifest gets a Gecko id (`bidi-lens@ha-ni12.github.io`, minimum Firefox 142) and `compat.js` maps the promise-based `browser` namespace onto `chrome` for the popup and content scripts.
- The packager fails if the manifest version differs from `package.json`, the manifest description exceeds 132 characters, or the manifest / popup references a missing file.
- Store listing copy and permission justifications live in `STORE_LISTING.md`; the privacy policy is `PRIVACY.md`; history is in `CHANGELOG.md`.
- The release script only builds artifacts: `npm publish`, the Chrome Web Store upload, and VS Code Marketplace publishing remain manual steps. `release/` is git-ignored.

## Development

```sh
npm test             # unit + CLI tests (node:test, no dependencies)
npm run self         # dogfood: lint the extension's own HTML
npm run e2e          # real-browser check (see below)
npm run test:vscode  # real VS Code extension-host check (temp profile; needs `code` on PATH or VSCODE_BIN)
npm run bench        # ~1 MB HTML lint/fix timing (informational)
```

Zero runtime dependencies; `node:test` is the only test framework.

### Layout

```text
bin/bidi-lens.js        CLI entry point
bin/bidi-lens-lsp.js    LSP server entry point
src/lsp.js              zero-dependency LSP server (stdio, diagnostics, code actions)
src/cli.js              argument parsing, discovery, config, exit codes
src/core/browser.js     loads the shared classic scripts for Node
src/core/html.js        tolerant HTML tokenizer/tree, direction resolution, raw offsets, HTML fixes
src/core/css.js         RTL-scoped CSS physical-property scanner and fixes
src/core/fix.js         edit application, multi-pass fixing, rule config filtering, file-type routing
src/core/config.js      shared bidi-lens.config.json parser (CLI + VS Code)
src/core/suppressions.js inline bidi-lens-disable/enable directives
src/core/markdown.js    Markdown/MDX prose scanner
src/core/jsx.js         JSX/TSX text and literal attribute-string scanner (masks strings and comments)
src/core/trojan.js      raw hidden-control scan (--trojan-source)
src/core/baseline.js    baseline fingerprints and filtering
src/format/sarif.js     SARIF 2.1.0 output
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
vscode/                 VS Code extension (CommonJS entry + pure adapter + manifest)
  package.json          manifest: commands, settings, activation events, NLS
  extension.cjs         activation, diagnostics, code actions, commands
  adapter.cjs           pure finding -> diagnostic/quick-fix conversion (unit-tested)
  test/runTests.cjs     integration checks run inside the VS Code extension host
  vendor/               generated at pack/test time (git-ignored): shared core as ESM
tests/                  node:test suites and fixtures
scripts/e2e-browser.mjs browser end-to-end check
scripts/pack-extension.mjs  validates extension/ and builds the release zip (zero deps)
scripts/pack-vscode.mjs     stages the shared core and builds the VSIX
scripts/test-vscode.mjs     launches VS Code with temp profile dirs and runs the integration checks
scripts/bench.mjs           informational benchmark on a generated ~1 MB document
action.yml, .pre-commit-hooks.yaml, .github/workflows/  CI, release, action and hook integration
docs/                   static project website (English + Arabic), served by GitHub Pages from /docs
release/                generated artifacts (git-ignored)
```

The rule engine is plain classic scripts attached to `globalThis.BidiLens`, so the same files are injected into pages by the extension and imported by Node without a bundler.

### End-to-end check

`npm run e2e` launches a real browser over the DevTools protocol (using Node's built-in `fetch` and `WebSocket`, no Playwright package) and checks:

1. **DOM scanner** against live pages: the fixture set, a page with DOM-only rules (`rtl-text-align`, visibility, `dir="auto"`), a page whose findings live in open shadow roots (text, attributes, nested roots, highlights, outlines and fixes), and an Arabic portfolio page that must come back clean.
2. **DOM fixer** on a live page: text and attribute tokens isolated, unclosed control closed, stray control removed, override left alone, and a second pass is a no-op.
3. **The actual extension popup**: opens the action popup, verifies findings render, element-level highlights land in the page, the click-to-focus handler runs, **Copy JSON** gives feedback, the English/Arabic toggle flips the popup to RTL and back, **Fix page** repairs the live DOM and re-scans clean, the **Before / After** switch restores and re-applies the exact DOM (and survives reopening the popup), reloading clears the history and restores the original findings, a clean page reports clean, and `chrome://version/` shows the restricted-page error. The accessibility check runs in English and Arabic (accessible names, image `alt`, input labels, `lang`/`dir`, zero letter-spacing, no horizontal overflow, isolated Latin fragments).
4. **Iframes**: the popup on a page with same-origin and cross-origin child frames merges all frame findings, routes a per-finding **Fix** to the owning frame only, fixes the remaining frames with **Fix page**, and switches every frame together with **Before / After**.
5. **Site modes and auto-fix**: switches a site Off → Auto-fix, checks the registered content script and stored config, verifies the open page is fixed, adds a node inside the document and inside open shadow roots, and changes text in place in both (all fixed by the scoped observers), fixes an attribute on a new element, reloads to confirm auto-fix runs on page load; switches to Force RTL and checks the `document_start` registration, inline direction on `html`/`body` and that the document and shadow-root observers stopped; switches Off and verifies the registration/config are gone and reload restores the text; enables **Auto-fix by default**, checks the global registration and on-load fixing without a per-site config, verifies a per-site Off overrides the default and an explicit Auto survives turning the default off, then cleans up. A separate block checks Force RTL on an LTR page (computed `direction` flips on `html`/`body`, survives reload, Off restores it).

The test uses a temporary copy of `extension/` with test-only additions: a tiny service worker (so the script can call `chrome.action.openPopup()`) and host permissions for the local test server and http(s) origins (standing in for the optional permissions a real user grants through Chrome's prompt: `activeTab` on a toolbar click, per-site access, and the broad grant behind "Auto-fix by default"). The shipped extension is unchanged.

Browsers: the script looks for Playwright's Chromium, system Chromium, or Chrome for Testing (`CHROME_PATH` overrides). Branded Chrome 137+ ignores `--load-extension` on the command line, so it cannot run the extension phase; manual unpacked loading in `chrome://extensions` still works.

`npm run test:vscode` stages the extension and launches the installed VS Code with temporary `--user-data-dir` and `--extensions-dir` folders, so your own profile is never touched. `vscode/test/runTests.cjs` runs in the real extension host and checks diagnostics on an HTML fixture, Quick Fix application, fix-all, fix on save via `source.fixAll.bidiLens`, rule settings and the enable toggle, Arabic localization, `bidi-lens.config.json` reading and watching, CSS diagnostics and fix-all, and that unsupported files stay untouched. The test host writes a JSONL report and the runner requires a done marker, so a CLI that returns before the tests finish cannot be mistaken for a pass. The checks also guard against VS Code's HTML auto-closing-tags hook injecting a stray closing tag after an edit.

## Prior art

- [`BiDi`](https://chromewebstore.google.com/detail/bidi/maeehdhikmgcanijjfbfpmjboekddcdm) ([ekrako/bidi](https://github.com/ekrako/bidi), MIT): per-site direction switcher (`None` / `Auto` / `Full RTL`) that sets direction on RTL-majority elements. Bidi Lens covers the overlapping per-site Auto-fix / Force RTL modes but is a linter and conservative autofixer first: findings and reports, token-level bidi fixes (isolates, controls, overrides), range direction reporting, a Before / After diff, Arabic UI, and a CLI and VS Code extension for editors and CI.
- [`rtl-lint`](https://www.npmjs.com/package/rtl-lint): CSS/Tailwind physical properties, `dir`, icons.
- [`bidi-guard`](https://www.npmjs.com/package/bidi-guard): CSS/structure rules for React, Next, Vue, Svelte, Tailwind, with autofix.
- `rtlcheck`: Playwright-based layout/overflow audit.

Bidi Lens is the content-level counterpart: reading order, neutral-separated ranges, unisolated tokens, control balance, and the narrow slice of CSS where an explicit RTL scope makes a physical property a bug.

## License

MIT
