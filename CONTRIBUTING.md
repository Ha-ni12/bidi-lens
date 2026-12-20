# Contributing to Bidi Lens

Thanks for helping improve Bidi Lens. The project is intentionally small:
zero runtime dependencies, no build step, plain Node 20+ and vanilla
JavaScript/CSS/HTML.

## Setup

```sh
git clone https://github.com/Ha-ni12/bidi-lens.git
cd bidi-lens
npm test             # unit + CLI tests (node:test)
npm run self         # lint the project's own HTML
npm run e2e          # real Chromium browser check
npm run test:vscode  # real VS Code extension-host check (needs `code` on PATH or VSCODE_BIN)
npm run pack:vscode  # build release/bidi-lens-<version>.vsix
```

The browser e2e check needs a Playwright Chromium, system Chromium, or Chrome
for Testing (`CHROME_PATH`). The VS Code check launches the installed VS Code
with temporary `--user-data-dir` and `--extensions-dir` folders.

## Making changes

- Keep the shared rule engine in `extension/core/*.js` as classic scripts
  attached to `globalThis.BidiLens`; the CLI imports them through
  `src/core/browser.js` and the browser extension injects them.
- Static scanners live in `src/core/` (`html.js`, `css.js`, `markdown.js`,
  `jsx.js`, `trojan.js`). Fixes are attached as a non-enumerable `_fix`
  `{ start, end, replacement, description, i18n }` and applied by
  `src/core/fix.js`.
- Add tests for every rule, fix, CLI option and adapter change. Update both
  English and Arabic strings in `extension/core/i18n.js` and, for VS Code
  manifest strings, in `vscode/package.nls.json` and `package.nls.ar.json`.
- Arabic copy: write fathatan after the alif (`U+0627 U+064B`, e.g. `صحيحاً`),
  use logical CSS properties, and wrap Latin/code fragments in `<bdi dir="ltr">`
  on the Arabic site.
- Never auto-fix `flipped-range` by default (it is a direction convention), bidi
  overrides, or an explicit `dir="ltr"` on `<html>`.

## Pull requests

- Run `npm test`, `npm run self`, `npm run e2e` and `npm run test:vscode`
  before opening a PR.
- Describe the user-visible behavior and update `CHANGELOG.md` for features
  and behavior changes.
- Do not include secrets, generated `release/` artifacts, or `vscode/vendor/`.
