# Bidi Lens for VS Code

Content-level bidi linter and safe fixer for HTML and CSS, using the same rule engine as the [Bidi Lens CLI and browser extension](https://ha-ni12.github.io/bidi-lens/).

Most RTL tooling checks whether your **layout** mirrors. Bidi Lens checks whether your **text still reads correctly** after it does: emails, URLs and phone numbers that are not isolated inside RTL text, unbalanced or hidden bidi control characters, RTL blocks that inherit left-to-right direction, invalid `dir` values, and physical CSS inside RTL scopes.

![Bidi Lens diagnostics in the VS Code Problems panel](https://ha-ni12.github.io/bidi-lens/assets/vscode-problems-en.png)

## Features

- **Diagnostics** in the Problems panel for `.html`, `.htm`, `.xhtml`, `.css`, `.md`, `.mdx`, `.vue`, `.svelte`, `.jsx` and `.tsx` files, including unsaved buffers. Each finding links to its rule page in the docs.
- **Scan workspace** lints closed HTML/CSS/Markdown/Vue/Svelte/JSX/TSX files into the Problems panel with progress and a summary.
- **Status bar** shows the active file's finding count; click it to open Problems.
- **Quick Fix** lightbulb for every safe fix:
  - wrap an unisolated token in `<bdi dir="ltr">…</bdi>` (or U+2066/U+2069 inside `placeholder`, `title`, `alt`)
  - close unclosed bidi controls, remove stray closers
  - add `dir="rtl"` to an RTL page or block that inherits LTR (an explicit `dir="ltr"` on `<html>` is left alone)
  - remove invalid `dir` values
  - rewrite physical CSS properties and values to logical equivalents in RTL scopes
- **Fix all safe issues in this file** from the command palette, the editor context menu, or as the `source.fixAll.bidiLens` code action.
- **Report-only rules** are shown but never auto-changed: bidi overrides, and `flipped-range` (with a neutral dash a range follows the paragraph direction, which is a valid RTL reading order). A **non-preferred Quick Fix** lets you deliberately isolate a range to LTR, and `bidiLens.fixRanges` makes range isolation part of Fix all.
- **Inline suppressions** (`<!-- bidi-lens-disable-next-line [rules] -->`, CSS and JSX comment equivalents) are respected.
- **Inline `<style>` blocks and `style=""` attributes** on RTL elements are scanned for physical CSS.
- **English and Arabic** diagnostic messages and quick-fix titles, following the VS Code display language by default.
- **Reads `bidi-lens.config.json`** from the workspace folder root, the same file the CLI uses.
- **Docs button** in the status bar (and the **Bidi Lens: Open documentation** command) opens the usage guide, rules and install notes in English or Arabic.

## Install

Install **Bidi Lens** from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=ha-ni12.bidi-lens): open **Extensions** (`Ctrl+Shift+X`), search for **Bidi Lens**, and click **Install** — or run:

```sh
code --install-extension ha-ni12.bidi-lens
```

Offline or from a release, download `bidi-lens-0.5.2.vsix` from the [v0.5.2 release](https://github.com/Ha-ni12/bidi-lens/releases/tag/v0.5.2) and run:

```sh
code --install-extension bidi-lens-0.5.2.vsix
```

Or in VS Code: **Extensions → … → Install from VSIX…**.

The extension can also be built from the repository with `npm run pack:vscode`.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `bidiLens.enable` | `true` | Enable diagnostics and quick fixes. |
| `bidiLens.language` | `auto` | `auto`, `en`, or `ar`. `auto` follows the VS Code display language, then `bidi-lens.config.json`, then English. |
| `bidiLens.useConfigFile` | `true` | Read `bidi-lens.config.json` from the workspace folder root. |
| `bidiLens.rules` | `{}` | Per-rule severity: `off`, `warning`, or `error`. Overrides `bidi-lens.config.json`. |
| `bidiLens.fixRanges` | `false` | Also isolate neutral-dash ranges to LTR when fixing (convention). |

Rules: `page-direction`, `rtl-block-ltr`, `unisolated-token`, `flipped-range`, `flipped-number`, `bidi-controls`, `bidi-override`, `invalid-dir`, `physical-css`.

`bidi-lens.config.json` example:

```json
{
  "rules": {
    "flipped-range": "off",
    "unisolated-token": "error"
  },
  "language": "en"
}
```

### Fix on save (optional)

VS Code's standard code-action mechanism is supported. Add to your settings:

```json
{
  "editor.codeActionsOnSave": {
    "source.fixAll.bidiLens": "explicit"
  }
}
```

Only safe fixes are applied; `flipped-range` (unless `bidiLens.fixRanges` is enabled) and bidi overrides are still reported.

## Commands

- **Bidi Lens: Fix all safe issues in this file** — applies every safe fix to the active document in one undoable edit.
- **Bidi Lens: Scan workspace** — lints workspace HTML, CSS, Markdown, Vue, Svelte and JSX/TSX files into the Problems panel.
- **Bidi Lens: Open documentation** — opens the usage guide in English or Arabic. The same link is available as the small **Docs** button in the status bar.

## Scope and limitations

- HTML, CSS, Markdown/MDX, Vue, Svelte and JSX/TSX text. SCSS/Less, JS strings/comments and Markdown code are not scanned.
- `rtl-text-align` needs computed styles and is reported only by the browser extension.
- Diagnostics are published for open documents automatically and for closed files after **Scan workspace**; files are not modified unless you apply a quick fix, run Fix all, or enable fix on save.
- The extension runs entirely locally and makes no network requests.

## Links

- [Website and rule documentation](https://ha-ni12.github.io/bidi-lens/)
- [Source code and issues](https://github.com/Ha-ni12/bidi-lens)
- [Privacy](https://ha-ni12.github.io/bidi-lens/privacy.html)

MIT License.
