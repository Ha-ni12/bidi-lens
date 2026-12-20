# Chrome Web Store listing — Bidi Lens

## Basics

| Field | Value |
|---|---|
| Name | Bidi Lens |
| Version | 0.5.2 |
| Category | Developer Tools |
| Languages | English, Arabic |
| Package | `release/bidi-lens-extension-0.5.2.zip` |
| Store icon | 128×128 PNG (`extension/icons/icon128.png`) |
| Homepage / support | https://ha-ni12.github.io/bidi-lens/ · https://github.com/Ha-ni12/bidi-lens |
| Privacy policy | https://ha-ni12.github.io/bidi-lens/privacy.html |

## Summary (manifest description, 125/132 chars)

Find and fix bidi bugs: unisolated emails and phones, unbalanced controls, range direction. Scan, fix, or force RTL per site.

## Detailed description

Bidi Lens finds and fixes real bidirectional-text bugs on Arabic, Persian, Urdu and other right-to-left pages: emails, URLs and phone numbers that are not isolated, digit ranges whose direction depends on the dash, unbalanced or hidden bidi control characters, RTL blocks that inherit left-to-right direction, left-aligned RTL text, and invalid `dir` values.

**Scan page** checks the live rendered page and lists every finding with severity, rule, message, and the exact fix. It covers the top document and every frame it can reach, and looks inside open shadow roots so content rendered by custom elements is included. Click a finding to scroll to it; text is highlighted in place and blocks get an outline.

**Fix page** repairs the page in the current tab: tokens (emails, URLs, phones, digit groups) are wrapped with Unicode isolates (U+2066 / U+2069), RTL blocks and pages get `dir="rtl"`, left-aligned RTL blocks get `text-align: start`, unclosed controls are closed and stray ones removed. Each fixable finding also has its own **Fix** button. Fixes follow each finding to its own frame. Overrides (RLO/LRO) and neutral-dash ranges are left for manual review. A **Before / After** switch then flips the page between the original and fixed states in place, without reloading, so you can compare; nothing is persisted, and reloading the tab restores the original page.

**Per-site mode** — choose what Bidi Lens does on each site: **Off**, **Auto-fix**, or **Force RTL**. Auto-fix fixes the page immediately, then keeps fixing new content as it appears (single-page apps, infinite scroll), including inside iframes and open shadow roots. Force RTL switches the whole page direction right-to-left without rewriting any text, applied at page start so there is no left-to-right flash. The mode is remembered per site and synced by Chrome. Choosing Auto-fix or Force RTL asks for access to that site only; Off removes the stored setting, the registration, and the site access.

**Auto-fix by default** (optional) applies Auto-fix to every new http(s) site without opening the popup, while per-site Off or Force RTL still overrides it. It is off by default and asks for access to all http(s) sites only when you tick it; unticking it removes that access.

**Why Bidi Lens instead of a direction toggle?** A direction toggle only flips alignment. Bidi Lens finds the actual bidi bugs — unisolated emails and URLs, phone numbers that lose their shape, ranges whose direction depends on the dash, unbalanced control characters, overrides, wrong `dir`, left-aligned RTL blocks — explains each one, fixes it conservatively, and lets you flip between Before and After to verify. It never auto-changes RLO/LRO overrides, neutral-dash ranges, or an explicit `dir="ltr"` on `<html>`. The same rule engine ships as a zero-dependency CLI for CI and a VS Code extension, and the popup is fully bilingual English/Arabic.

**English and Arabic** interface with a full RTL layout; the choice is remembered.

**Privacy:** no analytics, no telemetry, no network requests. Page content never leaves the browser. Nothing is granted at install; site access is requested only for the modes you choose. The only stored data is your own settings.

## Permissions justification

| Permission | Why it is needed |
|---|---|
| `activeTab` | Scan or fix the page only in the tab where you opened the popup. |
| `scripting` | Inject the bundled scanner/fixer into the active tab on Scan/Fix, apply a site mode to the open tab, and register the content script for sites you enable. |
| `storage` | Remember per-site modes (Off / Auto-fix / Force RTL) and the "Auto-fix by default" setting. |
| Optional host permissions (`http://*/*`, `https://*/*`) | Nothing is granted at install. A single site's origin is requested only when you choose Auto-fix or Force RTL for it, and removed when you choose Off. The broad http(s) origins are requested only when you tick "Auto-fix by default", and removed when you untick it. |

- **Remote code:** No. All logic is bundled in the extension package.
- **Data collection:** None. No page content, URLs, or findings are transmitted.
- **Single purpose:** Find and fix bidirectional-text issues in web pages.

## Assets still to capture before submission

- Chrome Web Store screenshots: 1280×800, up to 5. Promo captures live in `release/screenshots/`: `cws-01-findings-en.png`, `cws-02-before-after-en.png`, `cws-03-findings-ar.png` (Regenerate the popup promo captures from the popup UI with the promo script; the VS Code capture is taken from a real VS Code window running the installed VSIX.)
- VS Code screenshot (1280×800): `release/screenshots/vscode-01-problems-en.png`, also embedded on the website as `docs/assets/vscode-problems-en.png`.
- Suggested CWS additions if desired: per-site mode selector (Off / Auto-fix / Force RTL) with Auto-fix by default, Force RTL on an LTR page.
- Small promo tile 440×280 (optional), large promo tile 920×680 (optional).
- Privacy policy URL (host `PRIVACY.md`, e.g. on GitHub Pages or the repo).

## Positioning vs BiDi (internal notes — not for the listing text)

[BiDi](https://chromewebstore.google.com/detail/bidi/maeehdhikmgcanijjfbfpmjboekddcdm) (`ekrako/bidi`, MIT, ~850 users) is a per-site direction switcher: `None / Auto / Full RTL`, with Auto setting direction on RTL-majority elements and Full RTL setting `documentElement.style.direction = "rtl"`. Overlap: our per-site Auto-fix and Force RTL modes.

Where Bidi Lens differs (verified in this repo):

- **Findings and reports** for 9 DOM rules (10 with CLI `physical-css`): rule, severity, message, fix, selector, click-to-scroll, Copy JSON. BiDi has no linter output.
- **Token-level bidi fixes** BiDi does not attempt: LRI/PDI isolation of emails/URLs/phones/digit groups, range direction and flipped-number reporting, unclosed/stray controls, invalid `dir`, `rtl-text-align`, with precision guards (UAX #9 W7, date/time groups, lone labels, containers with their own `dir`).
- **Conservative autofix + verification**: overrides (RLO/LRO) and explicit `dir="ltr"` on `<html>` are never auto-changed; multi-pass until stable; Before / After diff after Fix page.
- **CLI + CI**: `bidi-lens` scans HTML/CSS source, `--fix`, JSON, exit codes, EN/AR output.
- **Arabic UI**: popup is English/Arabic with RTL layout and `<bdi>` isolation for code fragments; BiDi's extension UI is English-only.
- **Narrow permissions**: no host access at install; per-site origins on mode choice; broad grant only when "Auto-fix by default" is ticked. BiDi requests `<all_urls>` host permission plus a content script at `document_start` at install.
- **Trade-off to acknowledge**: BiDi's Auto mode sets `direction`/`text-align` on individual RTL-majority elements (including contenteditable handling and an observer circuit breaker); our Auto-fix instead repairs token-level bidi and block direction. If we add a "smart direction per element" mode later, reuse BiDi's lessons: skip contenteditable editors, threshold RTL ratio, strip URLs/emails before counting, and guard the observer against feedback loops.

## Submission checklist

- [ ] `npm test`, `npm run e2e`, `npm run test:vscode`, `npm run self` pass
- [ ] `npm run release` built the zip, VSIX, and tarball
- [ ] Load `release/bidi-lens-extension-0.5.2.zip` (or `extension/`) unpacked in Chrome/Chromium and smoke-test
- [ ] Screenshots captured
- [ ] Privacy policy hosted and URL pasted into the dashboard
- [ ] Permissions justification table pasted into the dashboard
