#!/usr/bin/env node
/* Bidi Lens — browser end-to-end check.
 *
 * Drives a real Chrome/Edge over the DevTools protocol with zero dependencies:
 *
 *   Phase A  Inject the shared DOM scanner into live pages (fixtures, the
 *            portfolio) and assert findings computed from real styles.
 *   Phase B  Load the unpacked extension (a temp copy with a tiny service
 *            worker so the test can open the action popup), run the actual
 *            popup on a page, click findings, copy the report.
 *   Phase C  Open the popup on a restricted page and check the error path.
 *
 * Run: npm run e2e     (set CHROME_PATH to override the browser binary)
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspace = path.dirname(root);
const extensionDir = path.join(root, "extension");
const verbose = process.argv.includes("--verbose");

// Branded Chrome (137+) ignores --load-extension, so Phase B needs Chromium,
// Chrome for Testing, or another build that still honors it.
function playwrightChromium() {
  const bases = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "ms-playwright"),
    process.env.HOME && path.join(process.env.HOME, ".cache", "ms-playwright"),
    process.env.HOME && path.join(process.env.HOME, "Library", "Caches", "ms-playwright")
  ].filter(Boolean);

  const rels = [
    ["chrome-win64", "chrome.exe"],
    ["chrome-win", "chrome.exe"],
    ["chrome-linux", "chrome"],
    ["chrome-linux64", "chrome"],
    ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"]
  ];

  const found = [];
  for (const base of bases) {
    let entries;
    try {
      entries = fs.readdirSync(base);
    } catch {
      continue;
    }
    for (const entry of entries.filter((name) => name.startsWith("chromium-")).sort().reverse()) {
      for (const rel of rels) {
        const candidate = path.join(base, entry, ...rel);
        if (fs.existsSync(candidate)) found.push(candidate);
      }
    }
  }
  return found;
}

const BROWSERS = [
  process.env.CHROME_PATH,
  ...playwrightChromium(),
  "C:\\Program Files\\Chromium\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Chromium\\Application\\chrome.exe",
  process.env.LOCALAPPDATA &&
    path.join(process.env.LOCALAPPDATA, "Google", "Chrome for Testing", "Application", "chrome.exe"),
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser"
].filter(Boolean);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json"
};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      } catch {
        res.writeHead(400).end("bad request");
        return;
      }
      const file = path.normalize(path.join(workspace, pathname));
      if (!file.startsWith(workspace + path.sep)) {
        res.writeHead(403).end("forbidden");
        return;
      }
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404, { "content-type": "text/plain" }).end("not found");
          return;
        }
        res.writeHead(200, {
          "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
          "cache-control": "no-store"
        });
        res.end(data);
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

class CDP {
  constructor(url) {
    this.url = url;
    this.nextId = 0;
    this.pending = new Map();
    this.ws = null;
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", () => reject(new Error(`cannot connect to ${this.url}`)), { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, { value = true, awaitPromise = true, userGesture = false } = {}) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: value,
      awaitPromise,
      userGesture
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
      throw new Error(`${result.exceptionDetails.text}${detail ? `: ${detail}` : ""}`);
    }
    return result.result.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
  }
}

async function launchBrowser(browserPath, extensionPath, port, userDataDir) {
  const args = [
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-features=Translate",
    "--window-size=1280,900",
    ...(process.env.CI ? ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] : []),
    `--load-extension=${extensionPath}`,
    `--disable-extensions-except=${extensionPath}`,
    "about:blank"
  ];
  const child = spawn(browserPath, args, { stdio: verbose || process.env.CI ? "inherit" : "ignore" });
  const version = await poll(async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }, 15000);
  if (!version) {
    child.kill();
    throw new Error("browser did not open its debugging port");
  }
  return { child, browserWs: version.webSocketDebuggerUrl };
}

async function poll(fn, timeout = 10000, interval = 100) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) return null;
    await sleep(interval);
  }
}

async function newPage(port, url) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  if (!res.ok) throw new Error(`cannot open ${url}: ${res.status}`);
  const target = await res.json();
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Runtime.enable");
  const ready = await poll(
    () => cdp.eval("location.href !== 'about:blank' && document.readyState === 'complete'"),
    10000
  );
  if (!ready) throw new Error(`page did not finish loading: ${url}`);
  return { target, cdp };
}

async function listTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return res.ok ? res.json() : [];
}

async function closeTarget(browser, targetId) {
  try {
    await browser.send("Target.closeTarget", { targetId });
  } catch {
    // already gone
  }
}

async function activateTarget(port, targetId) {
  const res = await fetch(`http://127.0.0.1:${port}/json/activate/${targetId}`);
  if (!res.ok) throw new Error(`cannot activate target ${targetId}`);
}

async function pageFindings(cdp) {
  const files = ["chars.js", "tokens.js", "controls.js", "rules.js", "dom.js"];
  for (const file of files) {
    const source = fs.readFileSync(path.join(extensionDir, "core", file), "utf8");
    await cdp.eval(source, { value: false });
  }
  const json = await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.scanPage())");
  return JSON.parse(json);
}

function summarize(findings) {
  return findings.map((f) => `${f.rule}:${f.severity}:${f.token || f.selector || ""}`);
}

/* ---------------------------------------------------------------- Phase A */

async function phaseDomScanner(port, server, browser) {
  const origin = `http://127.0.0.1:${server.address().port}`;

  async function scan(url, expected, settle = 0) {
    const { target, cdp } = await newPage(port, url);
    try {
      if (settle) await sleep(settle);
      const findings = await pageFindings(cdp);
      assert.deepEqual(summarize(findings), expected, `findings for ${url}`);
      console.log(`  ok  DOM ${url}  (${findings.length} finding${findings.length === 1 ? "" : "s"})`);
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }

  await scan(`${origin}/bidi-lens/tests/fixtures/rtl-tokens.html`, [
    "flipped-range:warning:1–9",
    "flipped-range:warning:10–20",
    "unisolated-token:warning:user@example.com",
    "flipped-number:warning:+90 555 123 4567",
    "unisolated-token:warning:https://example.org/pricing",
    "unisolated-token:warning:example.org"
  ]);

  await scan(`${origin}/bidi-lens/tests/fixtures/clean.html`, []);

  await scan(`${origin}/bidi-lens/tests/fixtures/e2e-dom.html`, [
    "unisolated-token:warning:user@example.com",
    "unisolated-token:warning:bad@example.com",
    "rtl-block-ltr:warning:div#block-bad",
    "rtl-text-align:warning:div#align-bad.ltr-left"
  ]);

  // Standalone number groups and ranges follow the paragraph direction even
  // with no RTL text in their own block; a lone domain still does not.
  await scan(`${origin}/bidi-lens/tests/fixtures/lone-dom.html`, [
    "flipped-number:warning:444 22 28",
    "flipped-number:warning:+90 555 123 4567",
    "flipped-range:warning:1–9"
  ]);

  await scan(`${origin}/bidi-lens/tests/fixtures/bad-page.html`, [
    "page-direction:error:html"
  ]);

  // Open shadow roots: text, attributes, nested shadow roots, block direction
  // and text-align are all scanned, highlighted in place and fixed.
  {
    const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/shadow-dom.html`);
    try {
      const findings = await pageFindings(cdp);
      assert.deepEqual(summarize(findings), [
        "unisolated-token:warning:user@shadow.example.com",
        "unisolated-token:warning:nested@example.com",
        "unisolated-token:warning:shadow@example.com",
        "rtl-block-ltr:warning:div#shadow-block",
        "rtl-text-align:warning:div#shadow-align.ltr-left"
      ], "shadow DOM findings");
      assert.equal(findings.every((f) => f.fixable), true, "shadow DOM findings are fixable");

      const highlighted = JSON.parse(await cdp.eval(`(() => {
        const root = document.getElementById("host").shadowRoot;
        const nested = root.getElementById("inner").shadowRoot;
        return JSON.stringify({
          marks: Array.from(root.querySelectorAll("[data-bidi-lens]"), (el) => el.id + ":" + el.dataset.bidiLens),
          styleInRoot: !!root.querySelector("style[data-bidi-lens-style]"),
          nestedToken: nested.getElementById("nested-token").textContent,
          highlightRanges: CSS.highlights.has("bidi-lens-warning") ? CSS.highlights.get("bidi-lens-warning").size : 0
        });
      })()`));
      assert.deepEqual(highlighted.marks, ["shadow-input:warning", "shadow-block:warning", "shadow-align:warning"]);
      assert.equal(highlighted.styleInRoot, true, "outline style is injected into the shadow root");
      assert.ok(highlighted.highlightRanges >= 2, "text ranges inside shadow roots are highlighted");

      const fixed = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ record: false }))"));
      assert.equal(fixed.applied, 5);
      assert.deepEqual(fixed.findings, []);
      const after = JSON.parse(await cdp.eval(`(() => {
        const root = document.getElementById("host").shadowRoot;
        const nested = root.getElementById("inner").shadowRoot;
        return JSON.stringify({
          token: root.getElementById("shadow-token").textContent,
          placeholder: root.getElementById("shadow-input").placeholder,
          blockDir: root.getElementById("shadow-block").getAttribute("dir"),
          align: root.getElementById("shadow-align").style.textAlign,
          nested: nested.getElementById("nested-token").textContent,
          marks: root.querySelectorAll("[data-bidi-lens]").length + nested.querySelectorAll("[data-bidi-lens]").length,
          styles: root.querySelectorAll("style[data-bidi-lens-style]").length
        });
      })()`));
      assert.ok(after.token.includes("\u2066user@shadow.example.com\u2069"), "shadow text token isolated");
      assert.ok(after.placeholder.includes("\u2066shadow@example.com\u2069"), "shadow attribute token isolated");
      assert.equal(after.blockDir, "rtl");
      assert.equal(after.align, "start");
      assert.ok(after.nested.includes("\u2066nested@example.com\u2069"), "nested shadow token isolated");
      assert.equal(after.marks, 0);
      assert.equal(after.styles, 0);
      console.log("  ok  DOM shadow roots: text, attributes, nested roots, highlights and fixes");
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }

  // The real portfolio: the AR page must come out clean, including the
  // terminal that is deliberately dir="ltr" and the isolated tokens.
  await scan(`${origin}/portfolio/ar/index.html`, [], 800);
  await scan(`${origin}/portfolio/index.html`, [], 300);

  return origin;
}

/* ------------------------------------------------------- Phase A2: fixer */

async function phaseDomFixer(port, server, browser) {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/fix-dom.html`);
  try {
    const snapshot = `JSON.stringify({
      tokens: document.getElementById("tokens").textContent,
      ph: document.getElementById("ph").placeholder,
      alt: document.getElementById("alt").alt,
      ttl: document.getElementById("ttl").title,
      unclosed: document.getElementById("unclosed").textContent,
      stray: document.getElementById("stray").textContent,
      override: document.getElementById("override").textContent
    })`;
    const original = JSON.parse(await cdp.eval(snapshot));

    const before = await pageFindings(cdp);
    const count = (list, rule) => list.filter((f) => f.rule === rule).length;
    assert.equal(before.length, 9);
    assert.equal(count(before, "flipped-range"), 2);
    assert.equal(count(before, "unisolated-token"), 3);
    assert.equal(count(before, "flipped-number"), 1);
    assert.equal(count(before, "bidi-controls"), 2);
    assert.equal(count(before, "bidi-override"), 1);
    assert.equal(before.filter((f) => f.fixable).length, 6);

    const fixed = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage())"));
    assert.equal(fixed.applied, 6);
    assert.deepEqual(fixed.findings.map((f) => f.rule + ":" + (f.control || "")), [
      "flipped-range:",
      "bidi-override:RLO",
      "flipped-range:"
    ]);
    assert.equal(fixed.findings.every((f) => f.fixable === false), true);

    const dom = JSON.parse(await cdp.eval(snapshot));
    assert.ok(dom.tokens.includes("\u2066user@example.com\u2069"), "email isolated in text");
    assert.ok(dom.tokens.includes("\u2066+90 555 123 4567\u2069"), "phone isolated in text");
    assert.ok(dom.tokens.includes("1–9") && !dom.tokens.includes("\u20661–9\u2069"), "range left alone in text");
    assert.ok(dom.ph.includes("\u2066user@example.com\u2069"), "placeholder isolated");
    assert.ok(dom.alt.includes("\u2066example.org\u2069"), "alt isolated");
    assert.ok(dom.ttl.includes("1–9") && !dom.ttl.includes("\u2066"), "range left alone in title");
    assert.equal((dom.unclosed.match(/\u2066/g) || []).length, 1);
    assert.equal((dom.unclosed.match(/\u2069/g) || []).length, 1, "unclosed LRI got its PDI");
    assert.equal(dom.stray.includes("\u2069"), false, "stray PDI removed");
    assert.ok(dom.override.includes("\u202E") && dom.override.includes("\u202C"), "override untouched");

    // Before / After: switching back restores the exact original strings,
    // switching forward re-applies the same fixes, and the override stays.
    const stateAfter = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.getFixState())"));
    assert.equal(stateAfter.view, "after");
    assert.equal(stateAfter.applied, 6);

    const beforeView = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.setFixView('before'))"));
    assert.equal(beforeView.view, "before");
    assert.equal(beforeView.findings.length, 9);
    assert.equal(beforeView.findings.filter((f) => f.fixable).length, 6);
    assert.deepEqual(JSON.parse(await cdp.eval(snapshot)), original, "Before view restores the original DOM");

    const afterView = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.setFixView('after'))"));
    assert.equal(afterView.view, "after");
    assert.deepEqual(afterView.findings.map((f) => f.rule + ":" + (f.control || "")), [
      "flipped-range:",
      "bidi-override:RLO",
      "flipped-range:"
    ]);
    assert.deepEqual(JSON.parse(await cdp.eval(snapshot)), dom, "After view re-applies the same DOM");

    // Second pass is a no-op; the report-only ranges and the override stay
    // for a human, and the compare history survives so Before still works.
    const again = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage())"));
    assert.equal(again.applied, 0);
    assert.deepEqual(again.findings.map((f) => f.rule), ["flipped-range", "bidi-override", "flipped-range"]);
    assert.equal(JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.getFixState())")).view, "after");

    console.log("  ok  DOM fixer on fix-dom.html: 6 fixed in the live DOM, ranges and override kept, Before/After round-trips");
  } finally {
    cdp.close();
    await closeTarget(browser, target.id);
  }

  // LTR-built Arabic page: body text-align:left is inherited, not an explicit
  // per-block override. Fix page must not turn that into inline
  // text-align:start (which would align hero text to the right), hidden
  // carousel content must not make its parent a leaf block, and a flex nav
  // button with an icon child must keep its layout.
  {
    const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/ltr-layout.html`);
    try {
      const before = await pageFindings(cdp);
      assert.deepEqual(summarize(before), [
        "page-direction:error:html",
        "rtl-text-align:warning:div#explicit-left",
        "rtl-text-align:warning:div#explicit-left-wrap"
      ], "LTR layout findings");

      const fixed = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ record: false }))"));
      assert.equal(fixed.applied, 4, "explicit alignments + two hero text blocks fixed");
      assert.deepEqual(fixed.findings.map((f) => f.rule), ["page-direction"]);

      const after = JSON.parse(await cdp.eval(`JSON.stringify({
        headingDir: document.getElementById("hero-heading").getAttribute("dir"),
        headingAlign: document.getElementById("hero-heading").style.getPropertyValue("text-align"),
        textDir: document.getElementById("hero-text").getAttribute("dir"),
        textAlign: document.getElementById("hero-text").style.getPropertyValue("text-align"),
        explicitAlign: document.getElementById("explicit-left").style.getPropertyValue("text-align"),
        explicitPriority: document.getElementById("explicit-left").style.getPropertyPriority("text-align"),
        wrapAlign: document.getElementById("explicit-left-wrap").style.getPropertyValue("text-align"),
        wrapPriority: document.getElementById("explicit-left-wrap").style.getPropertyPriority("text-align"),
        heroColDir: document.getElementById("hero-col").getAttribute("dir"),
        heroColAlign: document.getElementById("hero-col").style.getPropertyValue("text-align"),
        hiddenHeadingDir: document.getElementById("hidden-heading").getAttribute("dir"),
        navDir: document.getElementById("nav-btn").getAttribute("dir"),
        navAlign: document.getElementById("nav-btn").style.getPropertyValue("text-align")
      })`));
      assert.equal(after.headingDir, "rtl", "hero heading gets RTL direction");
      assert.equal(after.headingAlign, "", "inherited left alignment is not overridden on the heading");
      assert.equal(after.textDir, "rtl");
      assert.equal(after.textAlign, "", "inherited left alignment is not overridden on the paragraph");
      assert.equal(after.explicitAlign, "start");
      assert.equal(after.explicitPriority, "important");
      assert.equal(after.wrapAlign, "start", "non-leaf left-aligned RTL container fixed by Fix page");
      assert.equal(after.wrapPriority, "important");
      assert.equal(after.heroColDir, null, "hidden carousel content does not mark the hero column RTL");
      assert.equal(after.heroColAlign, "");
      assert.equal(after.hiddenHeadingDir, null, "hidden carousel content is not fixed");
      assert.equal(after.navDir, null, "flex nav button is not turned RTL");
      assert.equal(after.navAlign, "");
      console.log("  ok  DOM LTR layout: inherited left alignment, hidden carousel, flex nav button");
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }

  // Explicit page-direction flip on an LTR-built layout: the Owl-like stage
  // must be pinned LTR when its active slide would be clipped, and inherited
  // left alignment must not add text-align overrides to header containers.
  {
    const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/ltr-layout-flip.html`);
    try {
      const initial = await pageFindings(cdp);
      assert.deepEqual(summarize(initial), ["page-direction:error:html"]);
      const measure = `JSON.stringify((() => {
        const outer = document.getElementById("outer");
        const active = document.querySelector(".owl-item.active");
        const or = outer.getBoundingClientRect();
        const ar = active.getBoundingClientRect();
        const w = Math.min(ar.right, or.right) - Math.max(ar.left, or.left);
        const h = Math.min(ar.bottom, or.bottom) - Math.max(ar.top, or.top);
        const row = active.querySelector(".row");
        const pic = row.children[0].getBoundingClientRect();
        const txt = row.children[1].getBoundingClientRect();
        return {
          outerDir: outer.getAttribute("dir"),
          outerInline: outer.style.getPropertyValue("direction"),
          overlap: w > 1 && h > 1 ? Math.round(w * h) : 0,
          picLeftOfText: pic.left < txt.left,
          headerAlign: document.getElementById("mainbar").style.getPropertyValue("text-align"),
          navAlign: document.querySelector("#mainbar nav").style.getPropertyValue("text-align"),
          actionAlign: document.getElementById("actions").style.getPropertyValue("text-align"),
          footerAlign: document.getElementById("footer-heading").style.getPropertyValue("text-align"),
          hiddenMenuAlign: document.getElementById("hidden-menu-link").style.getPropertyValue("text-align")
        };
      })())`;
      const before = JSON.parse(await cdp.eval(measure));
      assert.ok(before.overlap > 0, "active slide visible before the flip");

      const fixed = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ flipPageDirection: true, record: false }))"));
      assert.equal(fixed.applied >= 1, true);
      assert.equal(await cdp.eval("document.documentElement.getAttribute('dir')"), "rtl");
      const after = JSON.parse(await cdp.eval(measure));
      assert.equal(after.outerDir, "ltr", "carousel viewport pinned LTR");
      assert.equal(after.outerInline, "ltr");
      assert.ok(after.overlap > 0, "active slide stays visible after the flip");
      assert.equal(after.picLeftOfText, true, "slide row order is preserved");
      assert.equal(after.headerAlign, "start", "RTL page fixes inherited left alignment on the header");
      assert.equal(after.navAlign, "start", "RTL page fixes inherited left alignment on the nav");
      assert.equal(after.actionAlign, "start", "RTL page fixes inherited left alignment on the header actions");
      assert.equal(after.footerAlign, "start", "RTL page fixes inherited left alignment on footer headings");
      assert.equal(after.hiddenMenuAlign, "start", "hidden RTL menu content gets alignment fixed for when it opens");
      console.log("  ok  DOM LTR flip guard: active slide pinned visible, RTL inherited alignment fixed");
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }

  // Severity-scoped fixes: warning mode fixes warnings only, error mode fixes
  // errors only, all mode fixes both (including the explicit page-direction
  // flip with its layout guard).
  {
    const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/warnings-errors.html`);
    try {
      const before = await pageFindings(cdp);
      assert.deepEqual(summarize(before), [
        "unisolated-token:warning:user@example.com",
        "bidi-controls:error:p#err"
      ]);
      const warnOnly = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ severity: 'warning', record: false }))"));
      assert.equal(warnOnly.applied, 1);
      assert.deepEqual(warnOnly.findings.map((f) => f.rule), ["bidi-controls"]);
      const afterWarn = JSON.parse(await cdp.eval(`JSON.stringify({
        warn: document.getElementById("warn").textContent,
        err: document.getElementById("err").textContent
      })`));
      assert.ok(afterWarn.warn.includes("\u2066user@example.com\u2069"));
      assert.equal(afterWarn.err.includes("\u2069"), false, "warning mode leaves the control error alone");

      const errOnly = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ severity: 'error', record: false }))"));
      assert.equal(errOnly.applied, 1);
      assert.deepEqual(errOnly.findings, []);
      const afterErr = JSON.parse(await cdp.eval(`JSON.stringify({
        warn: document.getElementById("warn").textContent,
        err: document.getElementById("err").textContent
      })`));
      assert.ok(afterErr.err.endsWith("\u2069"), "error mode closes the unclosed control");
      console.log("  ok  DOM severity fixes: warnings-only, errors-only");
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }
  {
    const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/bad-page.html`);
    try {
      const before = await pageFindings(cdp);
      assert.deepEqual(summarize(before), ["page-direction:error:html"]);
      const all = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ severity: 'all', record: false }))"));
      assert.equal(all.findings.length, 0, "all mode fixes errors and the warnings they uncover");
      const after = JSON.parse(await cdp.eval(`JSON.stringify({
        dir: document.documentElement.getAttribute("dir"),
        body: document.body.textContent
      })`));
      assert.equal(after.dir, "rtl");
      assert.ok(after.body.includes("\u2066user@example.com\u2069"), "token uncovered by the flip is fixed in the same run");
      console.log("  ok  DOM severity fixes: all (errors + uncovered warnings)");
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }

  // Text-first default: Fix page leaves <html> direction alone on a page with
  // only a page-direction finding, because there is no RTL text block to
  // repair. The explicit flip still uncovers and isolates the lone digit
  // groups (the original 0.5.2 behaviour).
  {
    const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/fix-lone-dom.html`);
    try {
      const before = await pageFindings(cdp);
      assert.deepEqual(summarize(before), ["page-direction:error:html"]);
      const textOnly = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage())"));
      assert.equal(textOnly.applied, 0);
      assert.equal(await cdp.eval("document.documentElement.getAttribute('dir')"), null, "default Fix page keeps the page layout direction");
      assert.deepEqual(textOnly.findings.map((f) => f.rule), ["page-direction"]);

      const fixed = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ flipPageDirection: true }))"));
      assert.equal(fixed.applied, 3);
      assert.deepEqual(fixed.findings, []);
      const after = JSON.parse(await cdp.eval(`JSON.stringify({
        dir: document.documentElement.getAttribute("dir"),
        tel: document.querySelector("#tel a").textContent,
        lone: document.getElementById("lone").textContent,
        email: document.getElementById("email").textContent,
        safe: document.getElementById("safe").textContent
      })`));
      assert.equal(after.dir, "rtl");
      assert.equal(after.tel, "\u2066444 22 28\u2069");
      assert.equal(after.lone, "\u2066+90 555 123 4567\u2069");
      assert.equal(after.email, "user@example.com");
      assert.equal(after.safe, "444 22 28");
      console.log("  ok  DOM fixer on fix-lone-dom.html: default stays text-only; explicit flip fixes page dir + two lone number groups");
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }

  // Text-first default and explicit page-direction flip:
  // - default fixPage() leaves <html> LTR, adds dir="rtl" only to leaf text
  //   blocks, and keeps the slider and its dots exactly where they were;
  // - explicit fixPage({ flipPageDirection: true }) flips the root; the layout
  //   guard pins the slider viewport and the pagination (whose dots would
  //   otherwise land under the slide photo) back to LTR, and Before / After
  //   round-trips the pins.
  {
    const { target, cdp } = await newPage(port, `${origin}/bidi-lens/tests/fixtures/layout-guard.html`);
    try {
      const measure = `JSON.stringify((() => {
        const slider = document.getElementById("slider");
        const active = document.getElementById("active");
        const dot = document.getElementById("dot1");
        const pag = document.getElementById("pagination");
        const s = slider.getBoundingClientRect(), a = active.getBoundingClientRect(), d = dot.getBoundingClientRect();
        const w = Math.min(a.right, s.right) - Math.max(a.left, s.left);
        const top = document.elementFromPoint(d.left + d.width / 2, d.top + d.height / 2);
        const pill = document.getElementById("pill"), ha = document.getElementById("halfA"), hb = document.getElementById("halfB");
        const pr = pill.getBoundingClientRect(), ar = ha.getBoundingClientRect(), br = hb.getBoundingClientRect();
        return {
          htmlDir: document.documentElement.getAttribute("dir"),
          sliderDir: getComputedStyle(slider).direction,
          sliderInline: slider.style.getPropertyValue("direction"),
          pagInline: pag.style.getPropertyValue("direction"),
          dotHit: !!top && (top === dot || dot.contains(top)),
          dotRight: Math.round(d.left - s.left),
          overlap: Math.round(w),
          stageLeft: Math.round(document.getElementById("stage").getBoundingClientRect().left - s.left),
          photoDir: document.querySelector(".photo").getAttribute("dir"),
          halfARadius: getComputedStyle(ha).borderRadius,
          halfBRadius: getComputedStyle(hb).borderRadius,
          halfAAtRight: Math.abs(ar.right - pr.right) <= 2,
          halfBAtLeft: Math.abs(br.left - pr.left) <= 2,
          halfAInline: ha.style.getPropertyValue("border-radius"),
          halfBInline: hb.style.getPropertyValue("border-radius")
        };
      })())`;
      const before = JSON.parse(await cdp.eval(measure));
      assert.equal(before.htmlDir, null);
      assert.ok(before.overlap > 0, "active slide visible before the fix");
      assert.equal(before.dotHit, true, "dots clickable before the fix");
      assert.equal(before.halfARadius, "999px 0px 0px 999px", "pill starts with its rounded ends on the outside");
      assert.equal(before.halfBRadius, "0px 999px 999px 0px");
      const findingsBefore = await pageFindings(cdp);
      assert.deepEqual(summarize(findingsBefore), ["page-direction:error:html"]);

      // Default Fix page: text-only.
      const textOnly = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage())"));
      assert.ok(textOnly.applied >= 5, "leaf text blocks fixed");
      assert.deepEqual(textOnly.findings.map((f) => f.rule), ["page-direction"]);
      const afterText = JSON.parse(await cdp.eval(measure));
      assert.equal(afterText.htmlDir, null, "default Fix page does not flip <html>");
      assert.equal(afterText.photoDir, "rtl", "leaf text block gets dir=rtl");
      assert.equal(afterText.stageLeft, before.stageLeft, "layout untouched");
      assert.equal(afterText.dotRight, before.dotRight, "dots stay in place");
      assert.equal(afterText.dotHit, true, "dots stay clickable");
      assert.equal(afterText.halfARadius, before.halfARadius, "pill corners untouched by the text-only default");

      // Explicit flip: root flips, layout guard pins slider and pagination and
      // mirrors the pill halves' physical corner radii onto the outer ends.
      const fixed = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.fixPage({ flipPageDirection: true }))"));
      assert.deepEqual(fixed.findings, []);
      const after = JSON.parse(await cdp.eval(measure));
      assert.equal(after.htmlDir, "rtl");
      assert.equal(after.sliderDir, "ltr", "clipping ancestor pinned to ltr");
      assert.equal(after.sliderInline, "ltr");
      assert.equal(after.pagInline, "ltr", "pagination pinned to ltr so the dots stay clickable");
      assert.ok(after.overlap > 0, "active slide stays visible after the flip");
      assert.equal(after.stageLeft, before.stageLeft, "stage keeps its LTR position");
      assert.equal(after.dotHit, true, "dots stay clickable after the flip");
      assert.equal(after.halfAAtRight, true, "halves swapped sides in RTL");
      assert.equal(after.halfBAtLeft, true);
      assert.equal(after.halfARadius, "0px 999px 999px 0px", "right half keeps its rounded outer end");
      assert.equal(after.halfBRadius, "999px 0px 0px 999px", "left half keeps its rounded outer end");
      assert.notEqual(after.halfAInline, "");

      const beforeView = JSON.parse(await cdp.eval("JSON.stringify(globalThis.BidiLens.dom.setFixView('before'))"));
      assert.equal(beforeView.view, "before");
      const reverted = JSON.parse(await cdp.eval(measure));
      assert.equal(reverted.htmlDir, null);
      assert.equal(reverted.sliderInline, "");
      assert.equal(reverted.pagInline, "");
      assert.equal(reverted.halfAInline, "", "Before removes the mirrored radii");
      assert.equal(reverted.halfARadius, before.halfARadius);
      assert.equal(reverted.stageLeft, before.stageLeft);

      await cdp.eval("globalThis.BidiLens.dom.setFixView('after')");
      const restored = JSON.parse(await cdp.eval(measure));
      assert.equal(restored.sliderInline, "ltr");
      assert.equal(restored.pagInline, "ltr");
      assert.equal(restored.halfARadius, "0px 999px 999px 0px");
      assert.ok(restored.overlap > 0, "After re-applies the layout pins");
      console.log("  ok  DOM fixer on layout-guard.html: text-only default keeps layout; explicit flip guards slider + dots + pill corners");
    } finally {
      cdp.close();
      await closeTarget(browser, target.id);
    }
  }
}

/* ---------------------------------------------------------------- Phase B */

async function waitForExtensionSw(port) {
  const target = await poll(async () => {
    const targets = await listTargets(port);
    return targets.find((t) => t.type === "service_worker" && /^chrome-extension:\/\/[a-p]{32}\/sw\.js/.test(t.url));
  }, 15000);
  if (!target) throw new Error("extension service worker did not start");
  const match = target.url.match(/^chrome-extension:\/\/([a-p]{32})\//);
  return { target, extensionId: match[1] };
}

async function waitForPopup(port, extensionId, timeout = 8000) {
  const target = await poll(async () => {
    const targets = await listTargets(port);
    return targets.find((t) => t.url === `chrome-extension://${extensionId}/popup.html`);
  }, timeout);
  if (!target) throw new Error("action popup did not open");
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Runtime.enable");
  return { target, cdp };
}

async function openPopup(sw, browser, port, extensionId) {
  // openPopup can transiently fail right after a previous popup closed;
  // retry briefly before failing the phase.
  let opened = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const existing = (await listTargets(port)).find((t) => t.url === `chrome-extension://${extensionId}/popup.html`);
    if (existing) {
      await closeTarget(browser, existing.id);
      await sleep(150);
    }
    opened = await sw.eval("chrome.action.openPopup().then(() => 'opened', (err) => { throw err; })", {
      userGesture: true
    }).catch((err) => `error: ${err.message}`);
    if (opened === "opened") break;
    await sleep(200);
  }
  assert.equal(opened, "opened", "chrome.action.openPopup failed");

  const popup = await waitForPopup(port, extensionId);
  return popup;
}

async function waitForPopupScan(popup) {
  const settled = await poll(async () => {
    const state = await popup.cdp.eval(`(() => {
      const hint = document.getElementById("hint");
      const scanning = document.getElementById("scan").disabled;
      const title = document.getElementById("pageTitle").textContent;
      if (scanning || title === "Checking this tab\\u2026") return null;
      return {
        hint: hint ? hint.textContent : "",
        title,
        empty: document.getElementById("empty").textContent,
        countsHidden: document.getElementById("counts").hidden,
        findings: document.querySelectorAll("#findings .finding").length,
        errors: document.getElementById("errorCount").dataset.count || "0",
        warnings: document.getElementById("warningCount").dataset.count || "0",
        copyDisabled: document.getElementById("copy").disabled
      };
    })()`);
    return state;
  }, 10000);
  assert.ok(settled, "popup scan did not finish");
  return settled;
}

async function runPopupOnUrl(sw, browser, port, extensionId, url, settle = 0) {
  const page = await newPage(port, url);
  await activateTarget(port, page.target.id);
  if (settle) await sleep(settle);

  const popup = await openPopup(sw, browser, port, extensionId);
  try {
    const state = await waitForPopupScan(popup);
    return { page, popup, state };
  } catch (err) {
    popup.cdp.close();
    page.cdp.close();
    throw err;
  }
}

async function phasePopup(port, sw, browser, extensionId, origin) {
  // 1. A page with findings: popup lists them, highlights the page, copies JSON.
  {
    const { page, popup, state } = await runPopupOnUrl(
      sw, browser, port, extensionId, `${origin}/bidi-lens/tests/fixtures/e2e-dom.html`
    );
    try {
      assert.equal(await popup.cdp.eval(`document.querySelector(".logo").naturalWidth > 0`), true, "popup logo image loads");
      if (verbose) console.log("  popup state:", JSON.stringify(state));
      assert.equal(state.findings, 4, `popup state: ${JSON.stringify(state)}`);
      assert.equal(state.errors, "0");
      assert.equal(state.warnings, "4");
      assert.equal(state.copyDisabled, false);
      assert.match(state.hint, /Click a finding/);

      const helpEn = await popup.cdp.eval(`({
        label: document.getElementById("helpLink").textContent,
        href: document.getElementById("helpLink").href,
        target: document.getElementById("helpLink").target,
        rel: document.getElementById("helpLink").rel,
        title: document.getElementById("helpLink").title
      })`);
      assert.equal(helpEn.label, "Help");
      assert.equal(helpEn.href, "https://ha-ni12.github.io/bidi-lens/");
      assert.equal(helpEn.target, "_blank");
      assert.match(helpEn.rel, /noopener/);
      assert.match(helpEn.title, /usage guide/);

      const rules = await popup.cdp.eval(
        `Array.from(document.querySelectorAll("#findings .rule"), (el) => el.textContent)`
      );
      assert.deepEqual([...rules].sort(), [
        "rtl-block-ltr", "rtl-text-align", "unisolated-token", "unisolated-token"
      ]);

      // Element-level findings are marked in the real page DOM.
      const marked = await page.cdp.eval(
        `Array.from(document.querySelectorAll("[data-bidi-lens]"), (el) => el.id + ":" + el.dataset.bidiLens)`
      );
      assert.deepEqual(marked, ["block-bad:warning", "align-bad:warning"]);

      // Clicking a finding asks the extension to focus it in the page.
      await popup.cdp.eval(`document.querySelector("#findings .finding").click()`);

      // Copy JSON: clipboard may be blocked without focus, so accept either
      // "Copied" or the explicit clipboard error hint, never a silent no-op.
      await popup.cdp.eval(`document.getElementById("copy").click()`, { userGesture: true });
      await sleep(150);
      const copyState = await popup.cdp.eval(`({
        label: document.getElementById("copy").textContent,
        hint: document.getElementById("hint").textContent
      })`);
      assert.ok(
        copyState.label === "Copied" || /Clipboard is blocked/.test(copyState.hint),
        `copy gave feedback: ${JSON.stringify(copyState)}`
      );

      // Language switch: Arabic flips the popup to RTL, translates the UI
      // and the finding text, and keeps the list. Toggle back to English so
      // the next phases run in the default locale.
      await popup.cdp.eval(`document.getElementById("lang").click()`);
      await sleep(100);
      const arState = await popup.cdp.eval(`({
        dir: document.documentElement.dir,
        lang: document.documentElement.lang,
        scan: document.getElementById("scan").textContent,
        copy: document.getElementById("copy").textContent,
        findings: document.querySelectorAll("#findings .finding").length,
        rule: document.querySelector("#findings .rule").textContent,
        msg: document.querySelector("#findings .finding-msg").textContent,
        fix: document.querySelector("#findings .finding-fix").textContent,
        hint: document.getElementById("hint").textContent,
        help: document.getElementById("helpLink").textContent,
        helpHref: document.getElementById("helpLink").href,
        helpTitle: document.getElementById("helpLink").title
      })`);
      assert.equal(arState.dir, "rtl");
      assert.equal(arState.lang, "ar");
      assert.equal(arState.findings, 4);
      assert.equal(arState.rule, "unisolated-token");
      assert.equal(arState.scan, "افحص الصفحة");
      assert.equal(arState.copy, "نسخ JSON");
      assert.match(arState.msg, /[\u0600-\u06FF]/);
      assert.match(arState.fix, /^الإصلاح: /);
      assert.match(arState.hint, /[\u0600-\u06FF]/);
      assert.equal(arState.help, "مساعدة");
      assert.equal(arState.helpHref, "https://ha-ni12.github.io/bidi-lens/ar/");
      assert.match(arState.helpTitle, /[\u0600-\u06FF]/);

      await popup.cdp.eval(`document.getElementById("lang").click()`);
      await sleep(100);
      const backToEn = await popup.cdp.eval(`({
        dir: document.documentElement.dir,
        scan: document.getElementById("scan").textContent,
        help: document.getElementById("helpLink").textContent,
        helpHref: document.getElementById("helpLink").href
      })`);
      assert.equal(backToEn.dir, "ltr");
      assert.equal(backToEn.scan, "Scan page");
      assert.equal(backToEn.help, "Help");
      assert.equal(backToEn.helpHref, "https://ha-ni12.github.io/bidi-lens/");

      // Fix page: safe fixes land in the live DOM, the popup re-scans, and
      // only manual findings (none here) would remain.
      const pageSnapshot = `JSON.stringify({
        blockDir: document.getElementById("block-bad").getAttribute("dir"),
        align: document.getElementById("align-bad").style.textAlign,
        token: document.getElementById("token").textContent,
        auto: document.getElementById("auto-bad").textContent,
        marks: document.querySelectorAll("[data-bidi-lens]").length
      })`;
      assert.equal(await popup.cdp.eval(`document.getElementById("fix").disabled`), false);
      await popup.cdp.eval(`document.getElementById("fix").click()`);
      const fixedState = await poll(async () => {
        const s = await popup.cdp.eval(`(() => ({
          hint: document.getElementById("hint").textContent,
          findings: document.querySelectorAll("#findings .finding").length,
          empty: document.getElementById("empty").textContent,
          emptyHidden: document.getElementById("empty").hidden,
          fixDisabled: document.getElementById("fix").disabled,
          compareHidden: document.getElementById("compare").hidden,
          beforeLabel: document.getElementById("viewBefore").textContent,
          afterLabel: document.getElementById("viewAfter").textContent,
          beforePressed: document.getElementById("viewBefore").getAttribute("aria-pressed"),
          afterPressed: document.getElementById("viewAfter").getAttribute("aria-pressed")
        }))()`);
        return /Fixed 4 issues/.test(s.hint) ? s : null;
      }, 8000);
      assert.ok(fixedState, "fix summary did not appear");
      assert.equal(fixedState.findings, 0);
      assert.equal(fixedState.emptyHidden, false);
      assert.equal(fixedState.empty, "No bidi issues found on this page.");
      assert.equal(fixedState.fixDisabled, true);
      assert.match(fixedState.hint, /Use Before \/ After to compare/);
      assert.equal(fixedState.compareHidden, false, "Before / After toggle is shown after fixing");
      assert.equal(fixedState.beforeLabel, "Before");
      assert.equal(fixedState.afterLabel, "After");
      assert.equal(fixedState.beforePressed, "false");
      assert.equal(fixedState.afterPressed, "true");

      const pageAfter = JSON.parse(await page.cdp.eval(pageSnapshot));
      assert.equal(pageAfter.blockDir, "rtl");
      assert.equal(pageAfter.align, "start");
      assert.ok(pageAfter.token.includes("\u2066bad@example.com\u2069"));
      assert.ok(pageAfter.auto.includes("\u2066user@example.com\u2069"));
      assert.equal(pageAfter.marks, 0);

      // Before: the popup lists the original findings and the live DOM is
      // restored (dir attribute, inline text-align, text nodes), with the
      // original element findings highlighted again.
      await popup.cdp.eval(`document.getElementById("viewBefore").click()`);
      const beforeState = await poll(async () => {
        const s = await popup.cdp.eval(`(() => ({
          hint: document.getElementById("hint").textContent,
          findings: document.querySelectorAll("#findings .finding").length,
          emptyHidden: document.getElementById("empty").hidden,
          fixDisabled: document.getElementById("fix").disabled,
          compareHidden: document.getElementById("compare").hidden,
          beforePressed: document.getElementById("viewBefore").getAttribute("aria-pressed"),
          afterPressed: document.getElementById("viewAfter").getAttribute("aria-pressed")
        }))()`);
        return /Showing the page before fixes/.test(s.hint) && s.findings === 4 ? s : null;
      }, 8000);
      assert.ok(beforeState, "Before view did not render");
      assert.equal(beforeState.beforePressed, "true");
      assert.equal(beforeState.afterPressed, "false");
      assert.equal(beforeState.fixDisabled, true, "Fix page is not offered while viewing Before");
      assert.equal(beforeState.compareHidden, false);
      assert.equal(beforeState.emptyHidden, true);

      const pageBefore = JSON.parse(await page.cdp.eval(pageSnapshot));
      assert.equal(pageBefore.blockDir, null, "Before view removes the added dir");
      assert.equal(pageBefore.align, "", "Before view removes the inline text-align");
      assert.equal(pageBefore.token.includes("\u2066"), false, "Before view restores the token text");
      assert.equal(pageBefore.auto.includes("\u2066"), false, "Before view restores the auto-dir text");
      assert.equal(pageBefore.marks, 2, "Before view highlights the original element findings");

      // After: switching forward re-applies the same fixes and clean state.
      await popup.cdp.eval(`document.getElementById("viewAfter").click()`);
      const afterState = await poll(async () => {
        const s = await popup.cdp.eval(`(() => ({
          hint: document.getElementById("hint").textContent,
          findings: document.querySelectorAll("#findings .finding").length,
          empty: document.getElementById("empty").textContent,
          emptyHidden: document.getElementById("empty").hidden,
          fixDisabled: document.getElementById("fix").disabled,
          beforePressed: document.getElementById("viewBefore").getAttribute("aria-pressed"),
          afterPressed: document.getElementById("viewAfter").getAttribute("aria-pressed")
        }))()`);
        return /Fixed 4 issues/.test(s.hint) && s.findings === 0 ? s : null;
      }, 8000);
      assert.ok(afterState, "After view did not render");
      assert.equal(afterState.afterPressed, "true");
      assert.equal(afterState.beforePressed, "false");
      assert.equal(afterState.empty, "No bidi issues found on this page.");
      assert.equal(afterState.emptyHidden, false);
      assert.equal(afterState.fixDisabled, true);
      assert.deepEqual(JSON.parse(await page.cdp.eval(pageSnapshot)), pageAfter, "After view re-applies the same DOM");

      // The fix summary and the compare switch follow the language toggle.
      await popup.cdp.eval(`document.getElementById("lang").click()`);
      await sleep(100);
      const arFix = await popup.cdp.eval(`({
        hint: document.getElementById("hint").textContent,
        before: document.getElementById("viewBefore").textContent,
        after: document.getElementById("viewAfter").textContent,
        label: document.getElementById("compare").getAttribute("aria-label")
      })`);
      assert.match(arFix.hint, /الإصلاحات المطبقة: 4/);
      assert.match(arFix.hint, /قبل \/ بعد/);
      assert.equal(arFix.before, "قبل");
      assert.equal(arFix.after, "بعد");
      assert.match(arFix.label, /[\u0600-\u06FF]/);
      await popup.cdp.eval(`document.getElementById("lang").click()`);
      await sleep(100);

      // Reopening the popup re-injects the core scripts; the compare history
      // must survive, show the After view and still switch to Before.
      popup.cdp.close();
      await closeTarget(browser, popup.target.id);
      const popup2 = await openPopup(sw, browser, port, extensionId);
      try {
        const state2 = await waitForPopupScan(popup2);
        assert.equal(state2.findings, 0);
        assert.match(state2.hint, /Fixed 4 issues/);
        const persisted = await popup2.cdp.eval(`({
          compareHidden: document.getElementById("compare").hidden,
          afterPressed: document.getElementById("viewAfter").getAttribute("aria-pressed"),
          beforePressed: document.getElementById("viewBefore").getAttribute("aria-pressed")
        })`);
        assert.equal(persisted.compareHidden, false, "compare toggle persists across popup reopen");
        assert.equal(persisted.afterPressed, "true");
        assert.equal(persisted.beforePressed, "false");

        await popup2.cdp.eval(`document.getElementById("viewBefore").click()`);
        const beforeAgain = await poll(async () => {
          const s = await popup2.cdp.eval(`(() => ({
            hint: document.getElementById("hint").textContent,
            findings: document.querySelectorAll("#findings .finding").length
          }))()`);
          return /Showing the page before fixes/.test(s.hint) && s.findings === 4 ? s : null;
        }, 8000);
        assert.ok(beforeAgain, "Before view should work after popup reopen");
        assert.equal(
          await page.cdp.eval(`document.getElementById("block-bad").hasAttribute("dir")`),
          false,
          "Before after reopen restores the page"
        );

        await popup2.cdp.eval(`document.getElementById("viewAfter").click()`);
        const afterAgain = await poll(async () => {
          const s = await popup2.cdp.eval(`(() => ({
            hint: document.getElementById("hint").textContent,
            findings: document.querySelectorAll("#findings .finding").length
          }))()`);
          return /Fixed 4 issues/.test(s.hint) && s.findings === 0 ? s : null;
        }, 8000);
        assert.ok(afterAgain, "After view should work after popup reopen");
        assert.deepEqual(JSON.parse(await page.cdp.eval(pageSnapshot)), pageAfter);
      } finally {
        popup2.cdp.close();
        await closeTarget(browser, popup2.target.id);
      }

      // Reloading restores the original page and clears the compare history;
      // scanning finds the 4 issues again and the toggle is hidden.
      await page.cdp.eval(`location.reload()`);
      const reloaded = await poll(
        () => page.cdp.eval(`document.readyState === "complete" && !!document.getElementById("block-bad") && !document.getElementById("block-bad").hasAttribute("dir")`),
        8000
      );
      assert.ok(reloaded, "page did not reload");
      const popup3 = await openPopup(sw, browser, port, extensionId);
      try {
        const state3 = await waitForPopupScan(popup3);
        assert.equal(state3.findings, 4, "reload clears the fix history and restores the 4 findings");
        assert.equal(
          await popup3.cdp.eval(`document.getElementById("compare").hidden`),
          true,
          "compare toggle is hidden after reload"
        );
        await popup3.cdp.eval(`document.getElementById("scan").click()`);
        const rescanned = await poll(async () => {
          const s = await popup3.cdp.eval(`(() => ({
            findings: document.querySelectorAll("#findings .finding").length,
            disabled: document.getElementById("scan").disabled
          }))()`);
          return !s.disabled && s.findings === 4 ? s : null;
        }, 8000);
        assert.ok(rescanned, "rescan after reload should find the 4 issues again");

        // Per-finding Fix button: repairs exactly one finding and records it.
        const singleReady = await poll(async () => {
          const s = await popup3.cdp.eval(`(() => ({
            findings: document.querySelectorAll("#findings .finding").length,
            buttons: document.querySelectorAll("#findings .finding-fix-btn").length
          }))()`);
          return s.findings === 4 && s.buttons === 4 ? s : null;
        }, 5000);
        assert.ok(singleReady, "each fixable finding has a Fix button");
        const beforeOne = await page.cdp.eval(`document.body.innerHTML`);
        await popup3.cdp.eval(`document.querySelector("#findings .finding-fix-btn").click()`);
        const oneFixed = await poll(async () => {
          const s = await popup3.cdp.eval(`(() => ({
            findings: document.querySelectorAll("#findings .finding").length,
            hint: document.getElementById("hint").textContent,
            compareHidden: document.getElementById("compare").hidden
          }))()`);
          return s.findings === 3 && /Fixed 1 issue/.test(s.hint) && s.compareHidden === false ? s : null;
        }, 8000);
        assert.ok(oneFixed, "per-finding Fix repairs exactly one finding");
        const afterOne = await page.cdp.eval(`document.body.innerHTML`);
        assert.notEqual(afterOne, beforeOne, "per-finding Fix changes the page");

        // Settings export / import.
        await popup3.cdp.eval(`document.getElementById("exportSettings").click()`);
        const exported = await poll(async () => {
          const hint = await popup3.cdp.eval(`document.getElementById("hint").textContent`);
          return /Settings exported/.test(hint) ? hint : null;
        }, 5000);
        assert.ok(exported, "export settings gives feedback");
        await popup3.cdp.eval(`(() => {
          const input = document.getElementById("importFile");
          const payload = {
            tool: "bidi-lens",
            kind: "settings",
            version: 1,
            settings: {
              "bidi-lens:settings": { autoDefault: false },
              "bidi-lens:site:https://imported.example": { mode: "auto" }
            }
          };
          const file = new File([JSON.stringify(payload)], "bidi-lens-settings.json", { type: "application/json" });
          const dt = new DataTransfer();
          dt.items.add(file);
          input.files = dt.files;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        })()`);
        const imported = await poll(async () => {
          const s = await popup3.cdp.eval(`(async () => {
            const data = await chrome.storage.sync.get(["bidi-lens:site:https://imported.example"]);
            return {
              site: data["bidi-lens:site:https://imported.example"] || null,
              hint: document.getElementById("hint").textContent
            };
          })()`);
          return s.site && s.site.mode === "auto" && /Settings imported/.test(s.hint) ? s : null;
        }, 8000);
        assert.ok(imported, "settings import applies site modes");
        await popup3.cdp.eval(`(async () => {
          await chrome.storage.sync.remove([
            "bidi-lens:site:https://imported.example",
            "bidi-lens:settings"
          ]);
          try {
            await chrome.scripting.unregisterContentScripts({ ids: ["bidi-lens-auto-https___imported_example"] });
          } catch {}
        })()`);
        // Basic accessibility audit: accessible names, alt attributes, labels.
        const a11y = await popup3.cdp.eval(`(() => {
          const buttons = Array.from(document.querySelectorAll("button"));
          const unnamed = buttons.filter((b) => !(b.textContent.trim() || b.getAttribute("aria-label") || b.getAttribute("title"))).map((b) => b.id || b.className);
          const badImgs = Array.from(document.querySelectorAll("img")).filter((i) => !i.hasAttribute("alt")).map((i) => i.getAttribute("src"));
          const badInputs = Array.from(document.querySelectorAll("input")).filter((i) => !i.hidden && i.type !== "hidden" && !(i.labels && i.labels.length) && !i.getAttribute("aria-label")).map((i) => i.id);
          return { unnamed, badImgs, badInputs, lang: document.documentElement.lang, dir: document.documentElement.dir };
        })()`);
        assert.deepEqual(a11y.unnamed, [], "every popup button has an accessible name");
        assert.deepEqual(a11y.badImgs, [], "every popup image has an alt attribute");
        assert.deepEqual(a11y.badInputs, [], "every visible popup input has a label");
        assert.equal(a11y.lang, "en");
        assert.equal(a11y.dir, "ltr");

        // Arabic UI: RTL document, localized accessible names, zero
        // letter-spacing (Arabic must stay joined), no horizontal overflow.
        await popup3.cdp.eval(`document.getElementById("lang").click()`);
        await sleep(200);
        const arAudit = await popup3.cdp.eval(`(() => {
          const named = (el) => (el.textContent.trim() || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim();
          const buttons = Array.from(document.querySelectorAll("button"));
          const unnamed = buttons.filter((b) => !named(b)).map((b) => b.id || b.className);
          const badImgs = Array.from(document.querySelectorAll("img")).filter((i) => !i.hasAttribute("alt")).map((i) => i.getAttribute("src"));
          const badInputs = Array.from(document.querySelectorAll("input")).filter((i) => !i.hidden && i.type !== "hidden" && !(i.labels && i.labels.length) && !i.getAttribute("aria-label")).map((i) => i.id);
          const spaced = Array.from(document.querySelectorAll("body *")).filter((el) => {
            const ls = getComputedStyle(el).letterSpacing;
            return ls !== "normal" && Math.abs(parseFloat(ls)) > 0.01;
          }).map((el) => el.tagName + (el.id ? "#" + el.id : "")).slice(0, 5);
          return {
            lang: document.documentElement.lang,
            dir: document.documentElement.dir,
            unnamed, badImgs, badInputs, spaced,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            bodyOverflow: document.body.scrollWidth - document.body.clientWidth,
            arabicButtons: buttons.filter((b) => /[\\u0600-\\u06FF]/.test(named(b))).length,
            latinIsolated: document.querySelectorAll("bdi[dir='ltr']").length
          };
        })()`);
        assert.equal(arAudit.lang, "ar");
        assert.equal(arAudit.dir, "rtl");
        assert.deepEqual(arAudit.unnamed, [], "every Arabic popup button has an accessible name");
        assert.deepEqual(arAudit.badImgs, [], "every Arabic popup image has an alt attribute");
        assert.deepEqual(arAudit.badInputs, [], "every visible Arabic popup input has a label");
        assert.deepEqual(arAudit.spaced, [], "Arabic UI text has no letter-spacing");
        assert.equal(arAudit.overflow, 0, "Arabic popup does not overflow horizontally");
        assert.equal(arAudit.bodyOverflow, 0, "Arabic popup body does not overflow horizontally");
        assert.ok(arAudit.arabicButtons >= 5, `Arabic popup labels are translated (${arAudit.arabicButtons})`);
        assert.ok(arAudit.latinIsolated >= 1, "Latin fragments in the Arabic popup are isolated with bdi dir=ltr");
        await popup3.cdp.eval(`document.getElementById("lang").click()`);
        await sleep(200);
        assert.equal(await popup3.cdp.eval(`document.documentElement.lang`), "en");
      } finally {
        popup3.cdp.close();
        await closeTarget(browser, popup3.target.id);
      }

      console.log(`  ok  popup on e2e-dom.html: 4 findings, highlights, copy feedback (${copyState.label}), EN/AR toggle, Fix page + Before/After (survives popup reopen, reload restores)`);
    } finally {
      popup.cdp.close();
      page.cdp.close();
      await closeTarget(browser, popup.target.id);
      await closeTarget(browser, page.target.id);
    }
  }

  // 2. The portfolio AR page: scan comes back clean.
  {
    const { page, popup, state } = await runPopupOnUrl(
      sw, browser, port, extensionId, `${origin}/portfolio/ar/index.html`, 500
    );
    try {
      assert.equal(state.findings, 0);
      assert.equal(state.errors, "0");
      assert.equal(state.warnings, "0");
      assert.equal(state.empty, "No bidi issues found on this page.");
      assert.match(state.hint, /No data leaves the browser/);
      assert.equal(await popup.cdp.eval(`document.getElementById("siteBar").hidden`), false);
      const siteState = await popup.cdp.eval(`({
        off: document.getElementById("modeOff").getAttribute("aria-pressed"),
        auto: document.getElementById("modeAuto").getAttribute("aria-pressed"),
        rtl: document.getElementById("modeRtl").getAttribute("aria-pressed"),
        autoDefault: document.getElementById("autoDefault").checked
      })`);
      assert.deepEqual(siteState, { off: "true", auto: "false", rtl: "false", autoDefault: false });
      console.log("  ok  popup on portfolio AR page: clean");
    } finally {
      popup.cdp.close();
      page.cdp.close();
      await closeTarget(browser, popup.target.id);
      await closeTarget(browser, page.target.id);
    }
  }

  // 3. Severity buttons: Fix warnings, Fix errors and Fix all.
  {
    const { page, popup, state } = await runPopupOnUrl(
      sw, browser, port, extensionId, `${origin}/bidi-lens/tests/fixtures/warnings-errors.html`
    );
    try {
      assert.equal(state.findings, 2);
      const initial = await popup.cdp.eval(`({
        fix: document.getElementById("fix").disabled,
        warnings: document.getElementById("fixWarnings").disabled,
        errors: document.getElementById("fixErrors").disabled,
        labels: [document.getElementById("fixWarnings").textContent, document.getElementById("fixErrors").textContent, document.getElementById("fix").textContent]
      })`);
      assert.deepEqual(initial, { fix: false, warnings: false, errors: false, labels: ["Fix warnings", "Fix errors", "Fix all"] });

      await popup.cdp.eval(`document.getElementById("fixWarnings").click()`);
      const warnDone = await poll(async () => {
        const warn = await page.cdp.eval(`document.getElementById("warn").textContent`);
        const err = await page.cdp.eval(`document.getElementById("err").textContent`);
        const s = await popup.cdp.eval(`({
          findings: document.querySelectorAll("#findings .finding").length,
          warnings: document.getElementById("fixWarnings").disabled,
          errors: document.getElementById("fixErrors").disabled,
          fix: document.getElementById("fix").disabled
        })`);
        return warn.includes("\u2066user@example.com\u2069") && !err.includes("\u2069") && s.findings === 1 && s.warnings === true && s.errors === false && s.fix === false ? s : null;
      }, 8000);
      assert.ok(warnDone, "Fix warnings fixes only warnings");

      await popup.cdp.eval(`document.getElementById("fixErrors").click()`);
      const errDone = await poll(async () => {
        const err = await page.cdp.eval(`document.getElementById("err").textContent`);
        const s = await popup.cdp.eval(`({
          findings: document.querySelectorAll("#findings .finding").length,
          warnings: document.getElementById("fixWarnings").disabled,
          errors: document.getElementById("fixErrors").disabled,
          fix: document.getElementById("fix").disabled
        })`);
        return err.endsWith("\u2069") && s.findings === 0 && s.warnings === true && s.errors === true && s.fix === true ? s : null;
      }, 8000);
      assert.ok(errDone, "Fix errors fixes the remaining error");
      console.log("  ok  popup severity buttons: Fix warnings then Fix errors");
    } finally {
      popup.cdp.close();
      page.cdp.close();
      await closeTarget(browser, popup.target.id);
      await closeTarget(browser, page.target.id);
    }
  }

  // 4. Fix all handles warnings + errors (including page-direction) in one click.
  {
    const { page, popup, state } = await runPopupOnUrl(
      sw, browser, port, extensionId, `${origin}/bidi-lens/tests/fixtures/bad-page.html`
    );
    try {
      assert.equal(state.findings, 1);
      await popup.cdp.eval(`document.getElementById("fix").click()`);
      const allDone = await poll(async () => {
        const dir = await page.cdp.eval(`document.documentElement.getAttribute("dir")`);
        const body = await page.cdp.eval(`document.body.textContent`);
        const s = await popup.cdp.eval(`({
          findings: document.querySelectorAll("#findings .finding").length,
          hint: document.getElementById("hint").textContent
        })`);
        return dir === "rtl" && body.includes("\u2066user@example.com\u2069") && s.findings === 0 && /Fixed \d+ issue/.test(s.hint) ? s : null;
      }, 8000);
      assert.ok(allDone, "Fix all fixes page-direction and uncovered token in one click");
      console.log("  ok  popup Fix all: page-direction error + uncovered warning in one click");
    } finally {
      popup.cdp.close();
      page.cdp.close();
      await closeTarget(browser, popup.target.id);
      await closeTarget(browser, page.target.id);
    }
  }

  // 5. A restricted page: clear error instead of a crash or empty state.
  {
    const { page, popup, state } = await runPopupOnUrl(
      sw, browser, port, extensionId, "chrome://version/"
    );
    try {
      assert.equal(state.findings, 0);
      assert.equal(state.empty, "Scan failed.");
      assert.match(state.hint, /off limits to extensions/);
      assert.equal(await popup.cdp.eval(`document.getElementById("siteBar").hidden`), true);
      console.log("  ok  popup on chrome://version/: friendly restricted-page error");
    } finally {
      popup.cdp.close();
      page.cdp.close();
      await closeTarget(browser, popup.target.id);
      await closeTarget(browser, page.target.id);
    }
  }
}

/* ---------------------------------------------------- Phase B2: frames */

async function frameEval(page, frameId, expression) {
  const world = await page.cdp.send("Page.createIsolatedWorld", {
    frameId,
    worldName: "bidi-lens-e2e",
    grantUniveralAccess: true
  });
  const result = await page.cdp.send("Runtime.evaluate", {
    expression,
    contextId: world.executionContextId,
    returnByValue: true
  });
  if (result.exceptionDetails) throw new Error("frame eval failed: " + result.exceptionDetails.text);
  return result.result.value;
}

async function phaseFramesPopup(port, sw, browser, extensionId, origin) {
  // The second server gives the page a genuinely cross-origin child frame on
  // another port. The temp extension has host access for 127.0.0.1, matching
  // what a user grants through the optional permission prompt.
  const server2 = await startServer();
  const origin2 = `http://127.0.0.1:${server2.address().port}`;
  const crossChild = `${origin2}/bidi-lens/tests/fixtures/frame-child.html`;
  const url = `${origin}/bidi-lens/tests/fixtures/frames.html?cross=${encodeURIComponent(crossChild)}`;
  const { page, popup, state } = await runPopupOnUrl(sw, browser, port, extensionId, url);
  try {
    assert.equal(state.findings, 3, `frame findings: ${JSON.stringify(state)}`);
    assert.equal(state.warnings, "3");
    assert.equal(state.errors, "0");

    const tree = await page.cdp.send("Page.getFrameTree");
    const children = tree.frameTree.childFrames || [];
    const sameUrl = `${origin}/bidi-lens/tests/fixtures/frame-child.html`;
    const sameFrame = children.find((entry) => entry.frame.url === sameUrl);
    const crossFrame = children.find((entry) => entry.frame.url === crossChild);
    assert.ok(sameFrame, "same-origin child frame found");
    assert.ok(crossFrame, "cross-origin child frame found");

    // chrome.scripting frame ids are integers; CDP frame ids are strings. Ask
    // the extension for its own frameId -> URL map so routing assertions use
    // the same ids the popup sees.
    const frameProbe = await popup.cdp.eval(
      `chrome.scripting.executeScript({ target: { tabId: activeTab.id, allFrames: true }, func: () => location.href })` +
      `.then((rows) => rows.map((row) => [row.frameId, row.result]))`
    );
    const sameScriptingId = (frameProbe.find((row) => row[1] === sameUrl) || [])[0];
    const crossScriptingId = (frameProbe.find((row) => row[1] === crossChild) || [])[0];
    assert.equal(typeof sameScriptingId, "number", "same-origin frame id from scripting");
    assert.equal(typeof crossScriptingId, "number", "cross-origin frame id from scripting");

    const snapshot = async () => {
      const top = await page.cdp.eval(`document.getElementById("top-token").textContent`);
      const same = await frameEval(page, sameFrame.frame.id, `document.getElementById("child-token").textContent`);
      const cross = await frameEval(page, crossFrame.frame.id, `document.getElementById("child-token").textContent`);
      return { top, same, cross };
    };
    const isolated = (text) => text.includes("\u2066child@example.com\u2069") || text.includes("\u2066top@example.com\u2069");
    const before = await snapshot();
    assert.equal(isolated(before.top), false);
    assert.equal(isolated(before.same), false);
    assert.equal(isolated(before.cross), false);

    // Fix exactly one finding inside the same-origin frame via its button.
    const list = await popup.cdp.eval(`Array.from(document.querySelectorAll("#findings .finding"), (el) => ({
      id: el.dataset.id,
      message: el.querySelector(".finding-msg").textContent,
      frame: (findingRoutes.get(el.dataset.id) || {}).frameId
    }))`);
    assert.equal(list.length, 3);
    assert.equal(list.filter((entry) => entry.frame === 0).length, 1);
    const sameFinding = list.find((entry) => entry.frame === sameScriptingId);
    assert.ok(sameFinding, "same-origin frame finding is routed to its frame: " + JSON.stringify({ list, sameScriptingId, crossScriptingId, frameProbe }));
    await popup.cdp.eval(`document.querySelector('#findings .finding[data-id="${sameFinding.id}"] .finding-fix-btn').click()`);
    const oneFixed = await poll(async () => {
      const count = await popup.cdp.eval(`document.querySelectorAll("#findings .finding").length`);
      return count === 2 ? count : null;
    }, 8000);
    assert.equal(oneFixed, 2, "per-finding Fix in a child frame removes only that finding");

    const afterOne = await snapshot();
    assert.equal(isolated(afterOne.top), false, "top frame is unchanged by the child-frame fix");
    assert.equal(isolated(afterOne.same), true, "same-origin frame token was isolated");
    assert.equal(afterOne.same.includes("\u2066child@example.com\u2069"), true);
    assert.equal(isolated(afterOne.cross), false, "cross-origin frame is unchanged");

    // Fix page now covers the remaining top and cross-origin frame findings.
    await popup.cdp.eval(`document.getElementById("fix").click()`);
    const allFixed = await poll(async () => {
      const s = await popup.cdp.eval(`({
        hint: document.getElementById("hint").textContent,
        findings: document.querySelectorAll("#findings .finding").length,
        compareHidden: document.getElementById("compare").hidden
      })`);
      return /Fixed 2 issues/.test(s.hint) && s.findings === 0 ? s : null;
    }, 8000);
    assert.ok(allFixed, "remaining frame findings fixed");
    assert.equal(allFixed.compareHidden, false, "compare toggle appears for frame fixes");

    const afterAll = await snapshot();
    assert.ok(afterAll.top.includes("\u2066top@example.com\u2069"), "top token isolated");
    assert.ok(afterAll.same.includes("\u2066child@example.com\u2069"), "same-frame token still isolated");
    assert.ok(afterAll.cross.includes("\u2066child@example.com\u2069"), "cross-origin frame token isolated");

    // Before / After switches every frame together.
    await popup.cdp.eval(`document.getElementById("viewBefore").click()`);
    const beforeState = await poll(async () => {
      const s = await popup.cdp.eval(`({
        hint: document.getElementById("hint").textContent,
        findings: document.querySelectorAll("#findings .finding").length
      })`);
      return /Showing the page before fixes/.test(s.hint) && s.findings === 3 ? s : null;
    }, 8000);
    assert.ok(beforeState, "Before view restored all frame findings");
    const restored = await snapshot();
    assert.equal(isolated(restored.top), false);
    assert.equal(isolated(restored.same), false);
    assert.equal(isolated(restored.cross), false);

    await popup.cdp.eval(`document.getElementById("viewAfter").click()`);
    const afterState = await poll(async () => {
      const s = await popup.cdp.eval(`({
        hint: document.getElementById("hint").textContent,
        findings: document.querySelectorAll("#findings .finding").length
      })`);
      return /Fixed 2 issues/.test(s.hint) && s.findings === 0 ? s : null;
    }, 8000);
    assert.ok(afterState, "After view re-applied frame fixes");
    const reapplied = await snapshot();
    assert.ok(reapplied.top.includes("\u2066top@example.com\u2069"));
    assert.ok(reapplied.same.includes("\u2066child@example.com\u2069"));
    assert.ok(reapplied.cross.includes("\u2066child@example.com\u2069"));

    console.log("  ok  iframes: same-origin + cross-origin findings, per-frame Fix, Fix page, Before/After");
  } finally {
    popup.cdp.close();
    page.cdp.close();
    await closeTarget(browser, popup.target.id);
    await closeTarget(browser, page.target.id);
    server2.close();
  }
}

/* ------------------------------------------------------- Phase C: auto-fix */

const AUTO_FILES_LIST = [
  "compat.js", "core/chars.js", "core/tokens.js", "core/controls.js", "core/rules.js", "core/dom.js", "autofix.js"
];
const ORIGINAL_INITIAL = "راسلنا على user@example.com أو +90 555 123 4567";
const SITE_SCRIPT_ID = "bidi-lens-auto-http___127_0_0_1";
const SITE_KEY = "bidi-lens:site:http://127.0.0.1";
const SETTINGS_KEY = "bidi-lens:settings";
const GLOBAL_SCRIPT_ID = "bidi-lens-auto-default";

async function phaseAutoFix(port, sw, browser, extensionId, origin) {
  const { page, popup, state } = await runPopupOnUrl(
    sw, browser, port, extensionId, `${origin}/bidi-lens/tests/fixtures/auto-dom.html`
  );
  try {
    const modeState = () => popup.cdp.eval(`({
      off: document.getElementById("modeOff").getAttribute("aria-pressed"),
      auto: document.getElementById("modeAuto").getAttribute("aria-pressed"),
      rtl: document.getElementById("modeRtl").getAttribute("aria-pressed"),
      autoDefault: document.getElementById("autoDefault").checked,
      findings: document.querySelectorAll("#findings .finding").length,
      hint: document.getElementById("hint").textContent
    })`);
    const waitMode = (predicate, timeout = 10000) =>
      poll(async () => {
        const s = await modeState();
        return predicate(s) ? s : null;
      }, timeout);
    const regInfo = () => popup.cdp.eval(`(async () => {
      const regs = await chrome.scripting.getRegisteredContentScripts();
      const data = await chrome.storage.sync.get([${JSON.stringify(SITE_KEY)}, ${JSON.stringify(SETTINGS_KEY)}]);
      return {
        regs: regs.map((r) => ({ id: r.id, matches: r.matches, js: r.js || [], runAt: r.runAt })),
        cfg: data[${JSON.stringify(SITE_KEY)}] || null,
        settings: data[${JSON.stringify(SETTINGS_KEY)}] || null
      };
    })()`);
    const reloadPage = async () => {
      await page.cdp.eval(`location.reload()`);
      const ok = await poll(
        () => page.cdp.eval(`document.readyState === "complete" && !!document.getElementById("initial")`),
        8000
      );
      assert.ok(ok, "page did not reload");
    };
    const rescan = async (expected) => {
      await popup.cdp.eval(`document.getElementById("scan").click()`);
      const ok = await poll(async () => {
        const s = await popup.cdp.eval(`({
          findings: document.querySelectorAll("#findings .finding").length,
          disabled: document.getElementById("scan").disabled
        })`);
        return !s.disabled && s.findings === expected ? s : null;
      }, 8000);
      assert.ok(ok, `scan should show ${expected} findings`);
    };
    const initialText = () => page.cdp.eval(`document.getElementById("initial").textContent`);

    assert.equal(state.findings, 2, "auto-dom.html starts with 2 findings");
    assert.equal(await popup.cdp.eval(`document.getElementById("siteBar").hidden`), false);
    const initialMode = await modeState();
    assert.equal(initialMode.off, "true");
    assert.equal(initialMode.auto, "false");
    assert.equal(initialMode.rtl, "false");
    assert.equal(initialMode.autoDefault, false);

    // ---- Off -> Auto-fix (per-site, narrow permission) --------------------
    await popup.cdp.eval(`document.getElementById("modeAuto").click()`, { userGesture: true });
    const enabled = await waitMode((s) =>
      s.auto === "true" && s.off === "false" && s.rtl === "false" &&
      s.findings === 0 && /Auto-fix is on/.test(s.hint)
    );
    assert.ok(enabled, "auto-fix did not enable");

    const regAuto = await regInfo();
    const siteAuto = regAuto.regs.find((r) => r.id === SITE_SCRIPT_ID);
    assert.ok(siteAuto, "per-site content script registered");
    assert.deepEqual(siteAuto.matches, ["http://127.0.0.1/*"]);
    assert.deepEqual(siteAuto.js, AUTO_FILES_LIST);
    assert.equal(siteAuto.runAt, "document_idle");
    assert.equal(regAuto.regs.some((r) => r.id === GLOBAL_SCRIPT_ID), false);
    assert.equal(regAuto.cfg.mode, "auto");
    assert.equal(regAuto.settings, null);

    const fixedText = await initialText();
    assert.ok(fixedText.includes("\u2066user@example.com\u2069"), "email isolated in the live page");
    assert.ok(fixedText.includes("\u2066+90 555 123 4567\u2069"), "phone isolated in the live page");
    assert.ok(fixedText.includes("\u2066user@example.com\u2069"), "email isolated in the live page");
    assert.equal(await page.cdp.eval(`document.querySelectorAll("[data-bidi-lens]").length`), 0);
    assert.equal(await page.cdp.eval(`!!document.getElementById("bidi-lens-style")`), false);

    // SPA-style added node.
    await page.cdp.eval(`window.addLater()`);
    const addedFixed = await poll(
      () => page.cdp.eval(`(() => {
        const p = document.getElementById("added");
        return !!p && p.textContent.includes("\\u2066example.org\\u2069");
      })()`),
      5000
    );
    assert.ok(addedFixed, "added node was auto-fixed");

    // In-place characterData change (e.g. framework updating text).
    await page.cdp.eval(`window.changeLater()`);
    const changeFixed = await poll(
      () => page.cdp.eval(`(() => {
        const t = document.getElementById("initial").textContent;
        return t.includes("\\u2066+90 555 123 4567\\u2069") && t.includes("\\u2066other@example.com\\u2069");
      })()`),
      5000
    );
    assert.ok(changeFixed, "in-place text change was auto-fixed");

    // Attribute on a newly added element.
    await page.cdp.eval(`window.addAttrLater()`);
    const attrFixed = await poll(
      () => page.cdp.eval(`(() => {
        const i = document.getElementById("later-input");
        return !!i && i.placeholder.includes("\\u2066later@example.com\\u2069");
      })()`),
      5000
    );
    assert.ok(attrFixed, "placeholder of added input was auto-fixed");

    // Shadow DOM: an added custom element's shadow root, a node appended
    // inside a shadow root, and an in-place text change in a shadow tree.
    await page.cdp.eval(`window.addShadowHost()`);
    const shadowHostFixed = await poll(
      () => page.cdp.eval(`(() => {
        const host = document.getElementById("late-host");
        const p = host && host.shadowRoot && host.shadowRoot.getElementById("late-shadow");
        return !!p && p.textContent.includes("\\u2066shadow@example.com\\u2069");
      })()`),
      5000
    );
    assert.ok(shadowHostFixed, "shadow root of an added host was auto-fixed");

    await page.cdp.eval(`window.addShadowInner()`);
    const shadowInnerFixed = await poll(
      () => page.cdp.eval(`(() => {
        const root = document.getElementById("late-host") && document.getElementById("late-host").shadowRoot;
        const p = root && root.getElementById("deep-shadow");
        return !!p && p.textContent.includes("\\u2066deep@example.com\\u2069");
      })()`),
      5000
    );
    assert.ok(shadowInnerFixed, "node appended inside a shadow root was auto-fixed");

    await page.cdp.eval(`window.changeShadowText()`);
    const shadowTextFixed = await poll(
      () => page.cdp.eval(`(() => {
        const host = document.getElementById("late-host");
        const p = host && host.shadowRoot && host.shadowRoot.getElementById("late-shadow");
        return !!p && p.textContent.includes("\\u2066changed@example.com\\u2069");
      })()`),
      5000
    );
    assert.ok(shadowTextFixed, "in-place text change inside a shadow root was auto-fixed");
    assert.equal(
      await page.cdp.eval(`document.querySelectorAll("[data-bidi-lens]").length + document.getElementById("late-host").shadowRoot.querySelectorAll("[data-bidi-lens]").length`),
      0,
      "auto-fix leaves no marks in the document or its shadow roots"
    );

    // Reload: auto-fix must run on page load without any popup interaction.
    await reloadPage();
    const autoOnLoad = await poll(
      () => page.cdp.eval(`(() => {
        const p = document.getElementById("initial");
        if (!p || document.readyState !== "complete") return false;
        return p.textContent.includes("\\u2066+90 555 123 4567\\u2069") && p.textContent.includes("\\u2066user@example.com\\u2069");
      })()`),
      8000
    );
    assert.ok(autoOnLoad, "auto-fix should run on page load");
    assert.equal(await page.cdp.eval(`document.querySelectorAll("[data-bidi-lens]").length`), 0);

    // ---- Auto-fix -> Force RTL --------------------------------------------
    await popup.cdp.eval(`document.getElementById("modeRtl").click()`, { userGesture: true });
    const rtlOn = await waitMode((s) =>
      s.rtl === "true" && s.auto === "false" && /Force RTL is on/.test(s.hint)
    );
    assert.ok(rtlOn, "force RTL did not enable");
    const regRtl = await regInfo();
    const siteRtl = regRtl.regs.find((r) => r.id === SITE_SCRIPT_ID);
    assert.equal(regRtl.cfg.mode, "rtl");
    assert.equal(siteRtl.runAt, "document_start", "rtl registration runs at document_start");
    assert.deepEqual(siteRtl.js, AUTO_FILES_LIST);
    assert.equal(
      await page.cdp.eval(`document.documentElement.style.getPropertyValue("direction") === "rtl" && document.body.style.getPropertyValue("direction") === "rtl"`),
      true,
      "force RTL inline direction applied to html and body"
    );

    // The observer must be stopped: a node added now is not auto-fixed.
    await page.cdp.eval(`window.addLater()`);
    await sleep(700);
    const afterSwitch = await page.cdp.eval(`(() => {
      const p = document.getElementById("added");
      return { exists: !!p, text: p ? p.textContent : "" };
    })()`);
    assert.equal(afterSwitch.exists, true);
    assert.equal(afterSwitch.text.includes("\u2066"), false, "auto-fix observer stopped in Force RTL mode");

    // Shadow-root observers must be disconnected too.
    await page.cdp.eval(`window.addShadowHost()`);
    await sleep(700);
    const shadowAfterSwitch = await page.cdp.eval(`(() => {
      const host = document.getElementById("late-host");
      const p = host && host.shadowRoot && host.shadowRoot.getElementById("late-shadow");
      return p ? p.textContent : "";
    })()`);
    assert.ok(shadowAfterSwitch.length > 0, "added shadow host exists in Force RTL mode");
    assert.equal(shadowAfterSwitch.includes("\u2066"), false, "shadow-root auto-fix observer stopped in Force RTL mode");

    // ---- Force RTL -> Off --------------------------------------------------
    await popup.cdp.eval(`document.getElementById("modeOff").click()`, { userGesture: true });
    const offAgain = await waitMode((s) =>
      s.off === "true" && s.rtl === "false" && /Site mode is off/.test(s.hint)
    );
    assert.ok(offAgain, "site mode did not turn off");
    const regOff = await regInfo();
    assert.equal(regOff.regs.some((r) => r.id === SITE_SCRIPT_ID), false);
    assert.equal(regOff.cfg, null);
    assert.equal(
      await page.cdp.eval(`document.documentElement.style.getPropertyValue("direction") === "" && document.body.style.getPropertyValue("direction") === ""`),
      true,
      "force RTL inline direction removed"
    );

    await reloadPage();
    await sleep(700);
    assert.equal(await initialText(), ORIGINAL_INITIAL, "reload restores the original text");
    assert.equal(
      await page.cdp.eval(`document.documentElement.style.getPropertyValue("direction") === "" && document.body.style.getPropertyValue("direction") === ""`),
      true
    );
    await rescan(2);
    const afterOffReload = await modeState();
    assert.equal(afterOffReload.off, "true");
    assert.equal(afterOffReload.autoDefault, false);

    // ---- Auto-fix by default (global optional permission) ------------------
    await popup.cdp.eval(`document.getElementById("autoDefault").click()`, { userGesture: true });
    const defaultOn = await waitMode((s) =>
      s.autoDefault === true && s.auto === "true" && s.off === "false" &&
      s.findings === 0 && /Auto-fix by default is on/.test(s.hint)
    );
    assert.ok(defaultOn, "auto-fix by default did not enable");
    const regDefault = await regInfo();
    const globalReg = regDefault.regs.find((r) => r.id === GLOBAL_SCRIPT_ID);
    assert.ok(globalReg, "global default content script registered");
    assert.deepEqual(globalReg.matches, ["http://*/*", "https://*/*"]);
    assert.deepEqual(globalReg.js, AUTO_FILES_LIST);
    assert.equal(globalReg.runAt, "document_idle");
    assert.equal(regDefault.regs.some((r) => r.id === SITE_SCRIPT_ID), false, "no per-site script for a default site");
    assert.equal(regDefault.cfg, null);
    assert.equal(regDefault.settings.autoDefault, true);
    assert.ok((await initialText()).includes("\u2066+90 555 123 4567\u2069"), "default auto-fix applied to the open tab");

    // Reload with no per-site config: the global default script fixes the page.
    await reloadPage();
    const defaultOnLoad = await poll(
      () => page.cdp.eval(`(() => {
        const p = document.getElementById("initial");
        return !!p && p.textContent.includes("\\u2066user@example.com\\u2069") && p.textContent.includes("\\u2066+90 555 123 4567\\u2069");
      })()`),
      8000
    );
    assert.ok(defaultOnLoad, "auto-fix by default should run on page load");
    await rescan(0);
    const defaultAfterScan = await modeState();
    assert.equal(defaultAfterScan.auto, "true", "selector shows Auto from the default");
    assert.equal(defaultAfterScan.autoDefault, true);

    // ---- Per-site Off overrides the default --------------------------------
    await popup.cdp.eval(`document.getElementById("modeOff").click()`, { userGesture: true });
    const offOverride = await waitMode((s) =>
      s.off === "true" && s.autoDefault === true && /Site mode is off/.test(s.hint)
    );
    assert.ok(offOverride, "per-site Off did not override the default");
    const regOverride = await regInfo();
    assert.equal(regOverride.cfg.mode, "off");
    assert.equal(regOverride.settings.autoDefault, true);
    assert.equal(regOverride.regs.some((r) => r.id === GLOBAL_SCRIPT_ID), true, "global default stays registered");
    assert.equal(regOverride.regs.some((r) => r.id === SITE_SCRIPT_ID), false);

    await reloadPage();
    await sleep(800);
    assert.equal(await initialText(), ORIGINAL_INITIAL, "per-site Off stops the default auto-fix on load");
    await rescan(2);
    const overrideAfterReload = await modeState();
    assert.equal(overrideAfterReload.off, "true");
    assert.equal(overrideAfterReload.autoDefault, true);

    // ---- Explicit Auto on a default site -----------------------------------
    await popup.cdp.eval(`document.getElementById("modeAuto").click()`, { userGesture: true });
    const explicitAuto = await waitMode((s) =>
      s.auto === "true" && s.autoDefault === true && s.findings === 0 && /Auto-fix is on/.test(s.hint)
    );
    assert.ok(explicitAuto, "explicit Auto did not enable on a default site");
    const regExplicit = await regInfo();
    assert.equal(regExplicit.cfg.mode, "auto");
    assert.equal(regExplicit.regs.some((r) => r.id === SITE_SCRIPT_ID), true);
    assert.equal(regExplicit.regs.some((r) => r.id === GLOBAL_SCRIPT_ID), true);

    await reloadPage();
    const explicitOnLoad = await poll(
      () => page.cdp.eval(`(() => {
        const p = document.getElementById("initial");
        return !!p && p.textContent.includes("\\u2066user@example.com\\u2069") && p.textContent.includes("\\u2066+90 555 123 4567\\u2069");
      })()`),
      8000
    );
    assert.ok(explicitOnLoad, "explicit Auto should run on page load alongside the default");

    // ---- Turn the default off while the site is explicitly Auto ------------
    await popup.cdp.eval(`document.getElementById("autoDefault").click()`, { userGesture: true });
    const defaultOff = await waitMode((s) =>
      s.autoDefault === false && s.auto === "true" && /Auto-fix by default is off/.test(s.hint)
    );
    assert.ok(defaultOff, "auto-fix by default did not turn off");
    const regAfterDefaultOff = await regInfo();
    assert.equal(regAfterDefaultOff.settings.autoDefault, false);
    assert.equal(regAfterDefaultOff.cfg.mode, "auto", "explicit site mode survives turning the default off");
    assert.equal(regAfterDefaultOff.regs.some((r) => r.id === GLOBAL_SCRIPT_ID), false);
    assert.equal(regAfterDefaultOff.regs.some((r) => r.id === SITE_SCRIPT_ID), true);

    // The observer keeps running for the explicit site.
    await page.cdp.eval(`window.addLater()`);
    const explicitAdded = await poll(
      () => page.cdp.eval(`(() => {
        const p = document.getElementById("added");
        return !!p && p.textContent.includes("\\u2066example.org\\u2069");
      })()`),
      5000
    );
    assert.ok(explicitAdded, "explicit Auto still watches the page after the default is off");

    // ---- Explicit site -> Off cleans everything ----------------------------
    await popup.cdp.eval(`document.getElementById("modeOff").click()`, { userGesture: true });
    const offClean = await waitMode((s) =>
      s.off === "true" && s.autoDefault === false && /Site mode is off/.test(s.hint)
    );
    assert.ok(offClean, "site mode did not turn off after default off");
    const regClean = await regInfo();
    assert.equal(regClean.cfg, null);
    assert.equal(regClean.settings.autoDefault, false);
    assert.equal(regClean.regs.some((r) => r.id === SITE_SCRIPT_ID), false);
    assert.equal(regClean.regs.some((r) => r.id === GLOBAL_SCRIPT_ID), false);

    await reloadPage();
    await sleep(700);
    assert.equal(await initialText(), ORIGINAL_INITIAL);
    await rescan(2);

    // ---- Default on with no per-site config, then default off --------------
    await popup.cdp.eval(`document.getElementById("autoDefault").click()`, { userGesture: true });
    assert.ok(await waitMode((s) =>
      s.autoDefault === true && s.auto === "true" && s.findings === 0 && /Auto-fix by default is on/.test(s.hint)
    ), "auto-fix by default did not re-enable");
    await reloadPage();
    assert.ok(await poll(
      () => page.cdp.eval(`(() => {
        const p = document.getElementById("initial");
        return !!p && p.textContent.includes("\\u2066user@example.com\\u2069") && p.textContent.includes("\\u2066+90 555 123 4567\\u2069");
      })()`),
      8000
    ), "auto-fix by default should apply on load without a per-site config");

    await popup.cdp.eval(`document.getElementById("autoDefault").click()`, { userGesture: true });
    const defaultOffAgain = await waitMode((s) =>
      s.autoDefault === false && s.off === "true" && /Auto-fix by default is off/.test(s.hint)
    );
    assert.ok(defaultOffAgain, "turning the default off should switch a default site to Off");
    const regFinal = await regInfo();
    assert.equal(regFinal.cfg, null);
    assert.equal(regFinal.settings.autoDefault, false);
    assert.equal(regFinal.regs.length, 0, "all registrations removed");

    await reloadPage();
    await sleep(800);
    assert.equal(await initialText(), ORIGINAL_INITIAL, "no auto-fix after turning the default off");
    await rescan(2);
    const finalMode = await modeState();
    assert.equal(finalMode.off, "true");
    assert.equal(finalMode.autoDefault, false);

    console.log("  ok  Site modes: Off/Auto-fix/Force RTL, per-site registration, auto-fix by default, overrides, cleanup");
  } finally {
    popup.cdp.close();
    page.cdp.close();
    await closeTarget(browser, popup.target.id);
    await closeTarget(browser, page.target.id);
  }

  // Force RTL on an LTR page: direction flips, survives reload, Off restores.
  {
    const { page, popup, state } = await runPopupOnUrl(
      sw, browser, port, extensionId, `${origin}/bidi-lens/tests/fixtures/e2e-dom.html`
    );
    try {
      assert.equal(state.findings, 4);
      const directions = () => page.cdp.eval(`({
        html: getComputedStyle(document.documentElement).direction,
        body: getComputedStyle(document.body).direction,
        htmlInline: document.documentElement.style.getPropertyValue("direction"),
        bodyInline: document.body.style.getPropertyValue("direction"),
        token: document.getElementById("token").textContent
      })`);
      const before = await directions();
      assert.equal(before.html, "ltr");
      assert.equal(before.body, "ltr");
      assert.equal(before.htmlInline, "");
      assert.equal(before.bodyInline, "");

      await popup.cdp.eval(`document.getElementById("modeRtl").click()`, { userGesture: true });
      const rtl = await poll(async () => {
        const s = await popup.cdp.eval(`({
          rtl: document.getElementById("modeRtl").getAttribute("aria-pressed"),
          hint: document.getElementById("hint").textContent
        })`);
        return s.rtl === "true" && /Force RTL is on/.test(s.hint) ? s : null;
      }, 10000);
      assert.ok(rtl, "force RTL did not enable on the LTR page");
      const afterRtl = await directions();
      assert.equal(afterRtl.html, "rtl");
      assert.equal(afterRtl.body, "rtl");
      assert.equal(afterRtl.htmlInline, "rtl");
      assert.equal(afterRtl.bodyInline, "rtl");
      assert.equal(afterRtl.token.includes("\u2066"), false, "Force RTL does not rewrite text");

      await page.cdp.eval(`location.reload()`);
      assert.ok(await poll(
        () => page.cdp.eval(`document.readyState === "complete" && !!document.getElementById("token") && getComputedStyle(document.documentElement).direction === "rtl" && getComputedStyle(document.body).direction === "rtl"`),
        8000
      ), "force RTL should apply on page load");
      const reloadedRtl = await directions();
      assert.equal(reloadedRtl.html, "rtl");
      assert.equal(reloadedRtl.body, "rtl");
      assert.equal(reloadedRtl.htmlInline, "rtl");
      assert.equal(reloadedRtl.bodyInline, "rtl");
      assert.equal(reloadedRtl.token.includes("\u2066"), false);

      await popup.cdp.eval(`document.getElementById("scan").click()`);
      await poll(async () => {
        const s = await popup.cdp.eval(`({
          disabled: document.getElementById("scan").disabled,
          rtl: document.getElementById("modeRtl").getAttribute("aria-pressed")
        })`);
        return !s.disabled && s.rtl === "true" ? s : null;
      }, 8000);

      await popup.cdp.eval(`document.getElementById("modeOff").click()`, { userGesture: true });
      const off = await poll(async () => {
        const s = await popup.cdp.eval(`({
          off: document.getElementById("modeOff").getAttribute("aria-pressed"),
          hint: document.getElementById("hint").textContent
        })`);
        return s.off === "true" && /Site mode is off/.test(s.hint) ? s : null;
      }, 10000);
      assert.ok(off, "force RTL did not turn off");
      const afterOff = await directions();
      assert.equal(afterOff.html, "ltr");
      assert.equal(afterOff.body, "ltr");
      assert.equal(afterOff.htmlInline, "");
      assert.equal(afterOff.bodyInline, "");

      await page.cdp.eval(`location.reload()`);
      await poll(() => page.cdp.eval(`document.readyState === "complete" && !!document.getElementById("token")`), 8000);
      await sleep(500);
      const afterReload = await directions();
      assert.equal(afterReload.html, "ltr");
      assert.equal(afterReload.htmlInline, "");

      console.log("  ok  Force RTL on an LTR page: direction flips, survives reload, Off restores");
    } finally {
      popup.cdp.close();
      page.cdp.close();
      await closeTarget(browser, popup.target.id);
      await closeTarget(browser, page.target.id);
    }
  }
}

/* ------------------------------------------------------------------- main */

const server = await startServer();
const browserPath = BROWSERS.find((candidate) => fs.existsSync(candidate));
if (!browserPath) {
  console.error(
    "No Chromium/Chrome for Testing binary found. Branded Chrome ignores --load-extension " +
    "since version 137. Install Playwright's Chromium or set CHROME_PATH."
  );
  process.exit(2);
}

// A temp copy of the extension adds a tiny service worker and host
// permissions for the local test server and for http(s) origins. The worker
// only exists so the test can call chrome.action.openPopup() from CDP, and the
// host permissions stand in for the optional permissions a real user grants
// through Chrome's prompt (activeTab on a toolbar click, and the broad grant
// behind "Auto-fix by default"). Every other file (popup, core, all other
// manifest fields) is byte-identical to extension/.
const extCopy = fs.mkdtempSync(path.join(os.tmpdir(), "bidi-lens-ext-"));
fs.cpSync(extensionDir, extCopy, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(extCopy, "manifest.json"), "utf8"));
manifest.background = { service_worker: "sw.js" };
manifest.host_permissions = ["http://127.0.0.1/*", "http://*/*", "https://*/*"];
fs.writeFileSync(path.join(extCopy, "manifest.json"), JSON.stringify(manifest, null, 2));
fs.writeFileSync(
  path.join(extCopy, "sw.js"),
  "setInterval(() => chrome.runtime.getPlatformInfo(), 5000);\n"
);

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bidi-lens-profile-"));
const port = await freePort();
let child;
let browser;
let swCdp;
let exitCode = 0;
let completed = false;

try {
  console.log(`Browser: ${browserPath}`);
  const launched = await launchBrowser(browserPath, extCopy, port, userDataDir);
  child = launched.child;
  browser = new CDP(launched.browserWs);
  await browser.connect();

  try {
    const origin = await phaseDomScanner(port, server, browser);
    await phaseDomFixer(port, server, browser);

    const { target: swTarget, extensionId } = await waitForExtensionSw(port);
    swCdp = new CDP(swTarget.webSocketDebuggerUrl);
    await swCdp.connect();

    console.log("Extension popup (temp copy with e2e service worker):");
    await phasePopup(port, swCdp, browser, extensionId, origin);
    await phaseFramesPopup(port, swCdp, browser, extensionId, origin);
    await phaseAutoFix(port, swCdp, browser, extensionId, origin);
    completed = true;
  } catch (err) {
    exitCode = 1;
    console.error("e2e failed:", err.message);
    if (verbose) console.error(err);
    process.exitCode = 1;
  }
} finally {
  try { swCdp && swCdp.close(); } catch {}
  try { browser && browser.close(); } catch {}
  if (child) {
    child.kill();
    await sleep(500);
    try { child.kill("SIGKILL"); } catch {}
  }
  server.close();
  await sleep(300);
  for (const dir of [extCopy, userDataDir]) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
  if (exitCode === 0 && completed) console.log("e2e: all checks passed");
  else process.exitCode = 1;
}
