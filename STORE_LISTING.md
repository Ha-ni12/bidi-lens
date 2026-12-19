# Chrome Web Store listing — Bidi Lens

## Basics

| Field | Value |
|---|---|
| Name | Bidi Lens |
| Version | 0.1.0 |
| Category | Developer Tools |
| Languages | English, Arabic |
| Package | `release/bidi-lens-extension-0.1.0.zip` |
| Store icon | 128×128 PNG (`extension/icons/icon128.png`) |
| Homepage / support | repository URL once published |
| Privacy policy | URL of `PRIVACY.md` once published |

## Summary (manifest description, 125/132 chars)

Find and fix bidi bugs: flipped ranges, unisolated emails, unbalanced controls. Scan, fix the page, or auto-fix chosen sites.

## Detailed description

Bidi Lens finds and fixes real bidirectional-text bugs on Arabic, Hebrew, Persian, Urdu and other right-to-left pages: number ranges that display reversed (`1–9` showing as `9–1`), emails, URLs and phone numbers that are not isolated, unbalanced or hidden bidi control characters, RTL blocks that inherit left-to-right direction, left-aligned RTL text, and invalid `dir` values.

**Scan page** checks the live rendered page and lists every finding with severity, rule, message, and the exact fix. Click a finding to scroll to it; text is highlighted in place and blocks get an outline.

**Fix page** repairs the page in the current tab: tokens and ranges are wrapped with Unicode isolates (U+2066 / U+2069), RTL blocks and pages get `dir="rtl"`, left-aligned RTL blocks get `text-align: start`, unclosed controls are closed and stray ones removed. Overrides (RLO/LRO) are left for manual review. A **Before / After** switch then flips the page between the original and fixed states in place, without reloading, so you can compare; nothing is persisted, and reloading the tab restores the original page.

**Auto-fix on this site** is off by default. Ticking it asks for access to that site only, fixes the page immediately, and keeps fixing new content as it appears (single-page apps, infinite scroll). Untick it to remove the stored setting, the registration, and the site access.

**English and Arabic** interface with a full RTL layout; the choice is remembered.

**Privacy:** no analytics, no telemetry, no network requests. Page content never leaves the browser. The only stored data is your own settings.

## Permissions justification

| Permission | Why it is needed |
|---|---|
| `activeTab` | Scan or fix the page only in the tab where you opened the popup. |
| `scripting` | Inject the bundled scanner/fixer into the active tab on Scan/Fix, and register the auto-fix content script for sites you enable. |
| `storage` | Remember per-site auto-fix switches and the popup language. |
| Optional host permissions (`http://*/*`, `https://*/*`) | Requested for one site at a time, only when you tick "Auto-fix on this site"; used to run the fixer on that site and removed when you untick it. |

- **Remote code:** No. All logic is bundled in the extension package.
- **Data collection:** None. No page content, URLs, or findings are transmitted.
- **Single purpose:** Find and fix bidirectional-text issues in web pages.

## Assets still to capture before submission

- Screenshots: 1280×800 (or 640×400), up to 5 — suggested: popup with findings, Fix page before/after, Auto-fix toggle, Arabic popup.
- Small promo tile 440×280 (optional), large promo tile 920×680 (optional).
- Privacy policy URL (host `PRIVACY.md`, e.g. on GitHub Pages or the repo).

## Submission checklist

- [ ] `npm test`, `npm run e2e`, `npm run self` pass
- [ ] `npm run release` built the zip and tarball
- [ ] Load `release/bidi-lens-extension-0.1.0.zip` (or `extension/`) unpacked in Chrome/Chromium and smoke-test
- [ ] Screenshots captured
- [ ] Privacy policy hosted and URL pasted into the dashboard
- [ ] Permissions justification table pasted into the dashboard
