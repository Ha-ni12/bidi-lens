# Changelog

## 0.5.5

- Shared 0.5.5 core: browser-only DOM scanner/fixer changes (LTR-layout alignment handling, hidden subtree detection, carousel active-slide guard, container alignment fixes, severity-scoped fixes). No VS Code UI changes.

## 0.5.4

- Shared 0.5.4 version alignment. The browser-only text-first Fix page and layout guard do not change VS Code behaviour.

## 0.5.3

- Shared 0.5.3 core: page-direction layout guard for LTR-positioned sliders in Fix page / Auto-fix, and standalone number groups in RTL blocks are now reported. No VS Code UI changes.

## 0.5.2

- Version alignment with the shared 0.5.2 core (browser popup Help link). No VS Code UI changes.

## 0.5.1

- Published on the Visual Studio Marketplace as `ha-ni12.bidi-lens` under the Hani Lab publisher.
- README now includes the Problems-panel screenshot and Marketplace-first install instructions.
- Added a small **Docs** status bar button and **Bidi Lens: Open documentation** command that open the usage guide in English or Arabic.
- Version alignment with the shared 0.5.1 core. No rule changes.

## 0.5.0

- JSX/TSX literal attribute strings (`placeholder`, `title`, `alt`) are now scanned and fixed through the shared core: tokens and digit groups get U+2066 / U+2069 inside the attribute value, and bidi controls inside the value are closed or removed.
- Version alignment with the shared 0.5.0 core. No other VS Code UI changes.

## 0.4.0

- Version alignment with the shared 0.4.0 core (browser settings export/import, Firefox package). No VS Code UI changes.

## 0.3.0

- Version alignment with the shared 0.3.0 core (faster fix engine, LSP server available separately as `bidi-lens-lsp`). No VS Code UI changes.

## 0.2.0

- Workspace scan command for closed HTML, CSS, Markdown, Vue, Svelte and JSX/TSX files.
- Markdown, Vue, Svelte and JSX/TSX support in diagnostics, Quick Fixes and Fix all.
- Explicit non-preferred range Quick Fix; `bidiLens.fixRanges` setting (default `false`) opts into range isolation in Fix all.
- Status bar finding count for the active file.
- Inline `<style>` blocks, `style=""` attributes and inline suppression directives from the shared core.
- Keyboard shortcut note for the browser extension is documented in the root changelog.

## 0.1.0

- Initial VS Code extension.
- Diagnostics for HTML and CSS with Quick Fixes and "Fix all safe issues in this file".
- `source.fixAll.bidiLens` code action for fix-on-save.
- English and Arabic messages; `bidiLens.*` settings and `bidi-lens.config.json` support.
- `flipped-range` is reported only (never auto-fixed).
