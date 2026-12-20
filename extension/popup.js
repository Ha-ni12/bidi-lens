"use strict";

const i18n = globalThis.BidiLens.i18n;

const CORE_FILES = [
  "core/chars.js",
  "core/tokens.js",
  "core/controls.js",
  "core/rules.js",
  "core/dom.js"
];

const AUTO_FILES = ["compat.js", ...CORE_FILES, "autofix.js"];
const AUTO_STORAGE_PREFIX = "bidi-lens:site:";
const SETTINGS_KEY = "bidi-lens:settings";
const BROAD_ORIGINS = ["http://*/*", "https://*/*"];
const GLOBAL_SCRIPT_ID = "bidi-lens-auto-default";

const ui = {
  scan: document.getElementById("scan"),
  fix: document.getElementById("fix"),
  copy: document.getElementById("copy"),
  exportSettings: document.getElementById("exportSettings"),
  importSettings: document.getElementById("importSettings"),
  importFile: document.getElementById("importFile"),
  lang: document.getElementById("lang"),
  title: document.getElementById("pageTitle"),
  counts: document.getElementById("counts"),
  errors: document.getElementById("errorCount"),
  warnings: document.getElementById("warningCount"),
  compare: document.getElementById("compare"),
  viewBefore: document.getElementById("viewBefore"),
  viewAfter: document.getElementById("viewAfter"),
  siteBar: document.getElementById("siteBar"),
  siteLabel: document.getElementById("siteLabel"),
  siteMode: document.getElementById("siteMode"),
  modeOff: document.getElementById("modeOff"),
  modeAuto: document.getElementById("modeAuto"),
  modeRtl: document.getElementById("modeRtl"),
  autoDefault: document.getElementById("autoDefault"),
  autoDefaultLabel: document.getElementById("autoDefaultLabel"),
  autoDefaultRow: document.getElementById("autoDefaultRow"),
  empty: document.getElementById("empty"),
  list: document.getElementById("findings"),
  hint: document.getElementById("hint")
};

let locale = loadLocale();
let activeTab = null;
let lastFindings = null;
let lastReport = null;
let lastFix = null; // { applied, remaining, view: "after" | "before" }
let pageInfo = { title: "", url: "" };
let phase = "idle"; // idle | loading | done | error
let errorInfo = null; // { key } or { detail }
let siteBase = null; // "https://example.com" for http(s) pages
let siteMode = "off"; // effective mode for this site: off | auto | rtl
let autoDefault = false; // "Auto-fix by default" setting
let modeBusy = false;
let viewBusy = false;

function t(key, params) {
  return i18n.t(locale, key, params);
}

function count(kind, n) {
  return i18n.count(locale, kind, n);
}

function loadLocale() {
  try {
    const saved = localStorage.getItem("bidi-lens-locale");
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    // storage unavailable; fall through to browser language
  }
  return String(navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en";
}

function saveLocale() {
  try {
    localStorage.setItem("bidi-lens-locale", locale);
  } catch {
    // ignore
  }
}

function setHint(text, tone) {
  setIsolatedText(ui.hint, text);
  ui.hint.style.color = tone === "error" ? "#ff8f8f" : "";
}

// In Arabic, code fragments inside prose (tags, dir="…", U+XXXX, `code`) are
// wrapped in <bdi dir="ltr"> so their brackets and Latin runs keep their
// order; otherwise "<bdi dir=\"ltr\">" in an RTL sentence renders scrambled.
const ISOLATE_RE = /(<bdi\b[^>]*>[\s\S]*?<\/bdi>|<[a-zA-Z][^>]*>|<\/[a-zA-Z][^>]*>|`[^`]+`|dir="[^"]*"|U\+[0-9A-Fa-f]{4})/g;

function setIsolatedText(el, text) {
  const value = String(text == null ? "" : text);
  if (locale !== "ar") {
    el.textContent = value;
    return;
  }
  el.textContent = "";
  const re = new RegExp(ISOLATE_RE.source, "g");
  let last = 0;
  let match;
  while ((match = re.exec(value))) {
    if (match.index > last) {
      el.appendChild(document.createTextNode(value.slice(last, match.index)));
    }
    const bdi = document.createElement("bdi");
    bdi.setAttribute("dir", "ltr");
    bdi.textContent = match[0];
    el.appendChild(bdi);
    last = match.index + match[0].length;
  }
  if (last < value.length) {
    el.appendChild(document.createTextNode(value.slice(last)));
  }
}

function describeError(err) {
  const message = String(err && err.message ? err.message : err);
  if (/cannot access|Cannot access|chrome:\/\/|edge:\/\/|extension:\/\//i.test(message)) {
    return { key: "err.offLimits" };
  }
  if (/No tab|no tab/i.test(message)) return { key: "err.noTab" };
  return { detail: message };
}

function localizedFinding(finding) {
  const loc = i18n.finding(finding, locale);
  return {
    message: loc.message,
    suggestion: loc.suggestion
  };
}

function buildReport() {
  lastReport = {
    page: { title: pageInfo.title, url: pageInfo.url },
    findings: (lastFindings || []).map((finding) => {
      const loc = localizedFinding(finding);
      return {
        ...finding,
        message: loc.message,
        suggestion: loc.suggestion
      };
    })
  };
}

function render(findings) {
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;

  ui.errors.textContent = count("error", errors);
  ui.errors.dataset.count = String(errors);
  ui.errors.classList.toggle("is-zero", errors === 0);
  ui.warnings.textContent = count("warning", warnings);
  ui.warnings.dataset.count = String(warnings);
  ui.warnings.classList.toggle("is-zero", warnings === 0);
  ui.counts.hidden = false;

  ui.list.textContent = "";
  ui.list.hidden = findings.length === 0;

  if (!findings.length) {
    ui.empty.hidden = false;
    ui.empty.className = "empty clean";
    ui.empty.textContent = t("clean");
    return;
  }

  ui.empty.hidden = true;

  for (const finding of findings) {
    const loc = localizedFinding(finding);
    const item = document.createElement("li");
    item.className = "finding";
    item.dataset.id = finding.id;
    item.title = t("clickToScroll");
    item.tabIndex = 0;

    const top = document.createElement("div");
    top.className = "finding-top";

    const sev = document.createElement("span");
    sev.className = "sev sev-" + finding.severity;
    sev.textContent = t("sev." + finding.severity);

    const rule = document.createElement("span");
    rule.className = "rule";
    rule.textContent = finding.rule;

    top.append(sev, rule);
    item.append(top);

    const message = document.createElement("p");
    message.className = "finding-msg";
    setIsolatedText(message, loc.message);
    item.append(message);

    if (finding.selector) {
      const meta = document.createElement("p");
      meta.className = "finding-meta";
      meta.textContent = finding.selector;
      item.append(meta);
    }

    if (loc.suggestion) {
      const fix = document.createElement("p");
      fix.className = "finding-fix";
      setIsolatedText(fix, t("fixPrefix") + loc.suggestion);
      item.append(fix);
    }

    if (finding.fixable) {
      const fixBtn = document.createElement("button");
      fixBtn.type = "button";
      fixBtn.className = "finding-fix-btn";
      fixBtn.textContent = t("fixOne");
      fixBtn.setAttribute("aria-label", t("fixOneLabel") + ": " + loc.message);
      fixBtn.disabled = !!(lastFix && lastFix.view === "before");
      fixBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        runFixFinding(finding.id);
      });
      fixBtn.addEventListener("keydown", (event) => event.stopPropagation());
      item.append(fixBtn);
    }

    item.addEventListener("click", () => {
      if (!activeTab) return;
      chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        func: (id) => globalThis.BidiLens.dom.focusFinding(id),
        args: [finding.id]
      }).catch(() => {});
    });

    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        item.click();
      }
    });

    ui.list.append(item);
  }
}

function buildFixHint(info) {
  if (info.view === "before") {
    return t("fixViewBefore");
  }
  let hint = t("fixDone", { n: info.applied, fixed: count("issue", info.applied) });
  if (info.remaining > 0) {
    hint += " " + t("fixRemaining", { n: info.remaining, remaining: count("finding", info.remaining) });
  }
  hint += " " + t("fixCompare");
  return hint;
}

function siteBaseFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    // Match patterns ignore ports, so the config key is protocol + hostname.
    return u.protocol + "//" + u.hostname;
  } catch {
    return null;
  }
}

function autoScriptId(base) {
  return "bidi-lens-auto-" + base.replace(/[^a-zA-Z0-9]/g, "_");
}

function autoStorageKey(base) {
  return AUTO_STORAGE_PREFIX + base;
}

function modeFromConfig(cfg) {
  if (!cfg) return null;
  if (cfg.mode === "off" || cfg.mode === "auto" || cfg.mode === "rtl") return cfg.mode;
  if (cfg.auto) return "auto"; // legacy { auto: true }
  return null;
}

async function readSiteConfig(base) {
  if (!base) return null;
  try {
    const key = autoStorageKey(base);
    const data = await chrome.storage.sync.get(key);
    const cfg = data && data[key];
    const mode = modeFromConfig(cfg);
    return mode ? { mode, updatedAt: (cfg && cfg.updatedAt) || 0 } : null;
  } catch {
    return null;
  }
}

async function readSettings() {
  try {
    const data = await chrome.storage.sync.get(SETTINGS_KEY);
    const cfg = data && data[SETTINGS_KEY];
    return { autoDefault: !!(cfg && cfg.autoDefault) };
  } catch {
    return { autoDefault: false };
  }
}

async function originsGranted(origins) {
  try {
    return await chrome.permissions.contains({ origins });
  } catch {
    return false;
  }
}

async function ensureOrigins(origins) {
  if (await originsGranted(origins)) return true;
  try {
    return await chrome.permissions.request({ origins });
  } catch {
    return false;
  }
}

async function unregisterScript(id) {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [id] });
  } catch {
    // not registered
  }
}

async function getRegistration(id) {
  try {
    const regs = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    return regs && regs.length ? regs[0] : null;
  } catch {
    return null;
  }
}

async function unregisterSite(base) {
  if (!base) return;
  await unregisterScript(autoScriptId(base));
}

async function registerSite(base, mode) {
  const id = autoScriptId(base);
  // Replace any stale registration so files, runAt and matches are current.
  await unregisterSite(base);
  await chrome.scripting.registerContentScripts([{
    id,
    matches: [base + "/*"],
    js: AUTO_FILES,
    runAt: mode === "rtl" ? "document_start" : "document_idle",
    persistAcrossSessions: true
  }]);
}

async function registerGlobalAuto() {
  await unregisterScript(GLOBAL_SCRIPT_ID);
  await chrome.scripting.registerContentScripts([{
    id: GLOBAL_SCRIPT_ID,
    matches: BROAD_ORIGINS,
    js: AUTO_FILES,
    runAt: "document_idle",
    persistAcrossSessions: true
  }]);
}

// Reads every stored explicit site mode (used when turning the global default
// off, so sites the user configured keep working with narrow permissions).
async function explicitSites() {
  try {
    const all = await chrome.storage.sync.get(null);
    const out = [];
    for (const key of Object.keys(all || {})) {
      if (!key.startsWith(AUTO_STORAGE_PREFIX)) continue;
      const mode = modeFromConfig(all[key]);
      if (mode === "auto" || mode === "rtl") {
        out.push({ key, base: key.slice(AUTO_STORAGE_PREFIX.length), mode });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function cleanupExplicitSites() {
  const sites = await explicitSites();
  for (const site of sites) {
    if (await originsGranted([site.base + "/*"])) continue;
    try {
      await chrome.storage.sync.remove(site.key);
    } catch {
      // ignore
    }
    await unregisterScript(autoScriptId(site.base));
  }
}

// Storage can say "auto"/"rtl" while the host permission was revoked from
// Chrome's settings, or the script registration was lost. Reconcile so the
// selector never lies, and repair a missing registration when access is still
// granted. Returns the effective site mode and the global default.
async function reconcileSite(base) {
  const settings = await readSettings();
  let autoDefault = settings.autoDefault;

  const broad = await originsGranted(BROAD_ORIGINS);
  if (autoDefault && !broad) {
    // Host access was revoked in Chrome's settings: stop claiming the default.
    autoDefault = false;
    try {
      await chrome.storage.sync.set({ [SETTINGS_KEY]: { autoDefault: false } });
    } catch {
      // ignore
    }
  }
  if (autoDefault) {
    const reg = await getRegistration(GLOBAL_SCRIPT_ID);
    if (!reg || reg.runAt !== "document_idle") {
      try {
        await registerGlobalAuto();
      } catch {
        // The switch still reflects the stored choice; the next toggle
        // surfaces any real error.
      }
    }
  } else {
    await unregisterScript(GLOBAL_SCRIPT_ID);
  }

  if (!base) return { siteMode: "off", autoDefault };

  let stored = await readSiteConfig(base);
  if (stored && (stored.mode === "auto" || stored.mode === "rtl")) {
    const permitted = await originsGranted([base + "/*"]);
    if (!permitted) {
      // Permission was revoked: drop the explicit mode and fall back to default.
      try {
        await chrome.storage.sync.remove(autoStorageKey(base));
      } catch {
        // ignore
      }
      stored = null;
      await unregisterSite(base);
    } else {
      const expectedRunAt = stored.mode === "rtl" ? "document_start" : "document_idle";
      const reg = await getRegistration(autoScriptId(base));
      if (!reg || reg.runAt !== expectedRunAt) {
        try {
          await registerSite(base, stored.mode);
        } catch {
          // If repair fails the selector still reflects the stored choice; the
          // next toggle attempt will surface any real error.
        }
      }
    }
  } else {
    await unregisterSite(base);
  }

  const explicit = stored && (stored.mode === "off" || stored.mode === "auto" || stored.mode === "rtl")
    ? stored.mode
    : null;
  return {
    siteMode: explicit || (autoDefault ? "auto" : "off"),
    autoDefault
  };
}

function renderPhase() {
  ui.lang.textContent = locale === "ar" ? "EN" : "ع";
  ui.lang.title = t("langSwitch");
  ui.lang.setAttribute("aria-label", t("langSwitch"));
  ui.copy.textContent = t("copy");
  ui.fix.textContent = t("fixButton");
  ui.siteLabel.textContent = t("siteLabel");
  ui.siteMode.setAttribute("aria-label", t("siteModeLabel"));
  ui.modeOff.textContent = t("modeOff");
  ui.modeAuto.textContent = t("modeAuto");
  ui.modeRtl.textContent = t("modeRtl");
  ui.autoDefaultLabel.textContent = t("autoDefaultLabel");
  ui.autoDefaultRow.title = t("autoDefaultTitle");
  ui.viewBefore.textContent = t("before");
  ui.viewAfter.textContent = t("after");
  ui.compare.setAttribute("aria-label", t("compareLabel"));
  ui.compare.hidden = true;
  ui.title.textContent = pageInfo.title || t(phase === "idle" || phase === "loading" ? "checkingTab" : "thisTab");

  const showSiteBar = phase === "done" && !!siteBase;
  ui.siteBar.hidden = !showSiteBar;
  if (showSiteBar) {
    ui.modeOff.setAttribute("aria-pressed", String(siteMode === "off"));
    ui.modeAuto.setAttribute("aria-pressed", String(siteMode === "auto"));
    ui.modeRtl.setAttribute("aria-pressed", String(siteMode === "rtl"));
    ui.modeOff.disabled = modeBusy;
    ui.modeAuto.disabled = modeBusy;
    ui.modeRtl.disabled = modeBusy;
    ui.autoDefault.checked = autoDefault;
    ui.autoDefault.disabled = modeBusy;
  }

  if (phase === "idle" || phase === "loading") {
    ui.scan.disabled = phase === "loading";
    ui.scan.textContent = t(phase === "loading" ? "scanning" : "scan");
    ui.fix.disabled = true;
    ui.copy.disabled = true;
    ui.counts.hidden = true;
    ui.list.hidden = true;
    ui.empty.hidden = false;
    ui.empty.className = "empty";
    ui.empty.textContent = t("emptyInitial");
    setHint(t("hintInitial"), "info");
    return;
  }

  ui.scan.disabled = false;
  ui.scan.textContent = t("scan");

  if (phase === "error") {
    ui.fix.disabled = true;
    ui.copy.disabled = true;
    ui.counts.hidden = true;
    ui.list.hidden = true;
    ui.empty.hidden = false;
    ui.empty.className = "empty";
    ui.empty.textContent = t("scanFailed");
    setHint(errorInfo && errorInfo.key ? t(errorInfo.key) : (errorInfo && errorInfo.detail) || "", "error");
    return;
  }

  // done
  const findings = lastFindings || [];
  render(findings);
  ui.copy.disabled = false;

  const showCompare = !!lastFix && siteMode === "off";
  ui.compare.hidden = !showCompare;
  if (showCompare) {
    const view = lastFix.view === "before" ? "before" : "after";
    ui.viewBefore.setAttribute("aria-pressed", String(view === "before"));
    ui.viewAfter.setAttribute("aria-pressed", String(view === "after"));
    ui.viewBefore.disabled = viewBusy;
    ui.viewAfter.disabled = viewBusy;
  }

  // In the Before view the fixes are already applied in the After state;
  // the toggle re-applies them, so Fix page is not offered there.
  const inBefore = !!lastFix && lastFix.view === "before";
  ui.fix.disabled = inBefore || !findings.some((f) => f.fixable);

  if (lastFix) {
    setHint(buildFixHint(lastFix), "info");
  } else {
    setHint(findings.length ? t("hintFindings") : t("hintInitial"), "info");
  }
}

function applyLocale() {
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  if (phase === "done") buildReport();
  renderPhase();
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs[0] ? tabs[0] : null;
}

async function injectCore(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: CORE_FILES
  });
}

async function scan(tabId) {
  await injectCore(tabId);
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const dom = globalThis.BidiLens.dom;
      const findings = dom.scanPage();
      return { findings, fix: dom.getFixState ? dom.getFixState() : null };
    }
  });
  const value = result && result.result;
  if (Array.isArray(value)) return { findings: value, fix: null };
  return {
    findings: value && Array.isArray(value.findings) ? value.findings : [],
    fix: value && value.fix && value.fix.view ? value.fix : null
  };
}

async function runScan() {
  phase = "loading";
  lastFix = null;
  renderPhase();

  try {
    activeTab = activeTab || await getActiveTab();
    if (!activeTab || activeTab.id == null) {
      throw new Error("No active tab to scan.");
    }

    pageInfo = {
      title: activeTab.title || activeTab.url || "",
      url: activeTab.url || ""
    };
    siteBase = siteBaseFromUrl(pageInfo.url);
    const reconciled = await reconcileSite(siteBase);
    siteMode = reconciled.siteMode;
    autoDefault = reconciled.autoDefault;

    const scanned = await scan(activeTab.id);
    lastFindings = scanned.findings;
    lastFix = scanned.fix && siteMode === "off"
      ? { applied: scanned.fix.applied || 0, remaining: scanned.fix.remaining || 0, view: scanned.fix.view }
      : null;
    phase = "done";
    buildReport();
    renderPhase();
  } catch (err) {
    lastFindings = null;
    lastReport = null;
    siteBase = null;
    siteMode = "off";
    autoDefault = false;
    phase = "error";
    errorInfo = describeError(err);
    renderPhase();
  }
}

async function runFix() {
  if (!activeTab || phase !== "done") return;

  ui.fix.disabled = true;
  ui.fix.textContent = t("fixing");

  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: () => globalThis.BidiLens.dom.fixPage()
    });
    const value = result && result.result;
    if (!value || typeof value.applied !== "number") throw new Error("fix failed");

    lastFindings = Array.isArray(value.findings) ? value.findings : [];
    if (value.applied === 0) {
      if (lastFix) {
        lastFix.remaining = lastFindings.length;
        buildReport();
        renderPhase();
      } else {
        buildReport();
        renderPhase();
        setHint(t("fixNone"), "info");
      }
      return;
    }

    lastFix = { applied: value.applied, remaining: lastFindings.length, view: "after" };
    buildReport();
    renderPhase();
  } catch (err) {
    renderPhase();
    setHint(t("fixFailed"), "error");
  }
}

async function runFixFinding(id) {
  if (!activeTab || phase !== "done" || !id) return;
  if (lastFix && lastFix.view === "before") return;

  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: (findingId) => globalThis.BidiLens.dom.fixFinding(findingId),
      args: [id]
    });
    const value = result && result.result;
    if (!value || typeof value.applied !== "number") throw new Error("fix failed");

    lastFindings = Array.isArray(value.findings) ? value.findings : [];
    if (value.applied > 0) {
      const prev = lastFix && lastFix.view === "after" ? lastFix : null;
      lastFix = {
        applied: (prev ? prev.applied : 0) + value.applied,
        remaining: lastFindings.length,
        view: "after"
      };
    }
    buildReport();
    renderPhase();
  } catch (err) {
    setHint(t("fixFailed"), "error");
  }
}

async function onViewChange(view) {
  if (!activeTab || !lastFix || viewBusy || phase !== "done") return;
  const current = lastFix.view === "before" ? "before" : "after";
  if (view === current) return;

  viewBusy = true;
  renderPhase();

  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: (targetView) => globalThis.BidiLens.dom.setFixView(targetView),
      args: [view]
    });
    const value = result && result.result;
    if (!value || (value.view !== "before" && value.view !== "after")) {
      throw new Error("view switch failed");
    }
    lastFindings = Array.isArray(value.findings) ? value.findings : [];
    lastFix.view = value.view;
    if (value.view === "after") lastFix.remaining = lastFindings.length;
    viewBusy = false;
    buildReport();
    renderPhase();
  } catch (err) {
    viewBusy = false;
    renderPhase();
    setHint(t("fixViewFailed"), "error");
  }
}

// Injects the core + autofix scripts into the current tab (a no-op when the
// content script is already loaded) and switches its mode immediately.
async function applyTabMode(tabId, mode) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: AUTO_FILES
  });
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (nextMode) => {
      if (globalThis.BidiLens && globalThis.BidiLens.autofix && globalThis.BidiLens.autofix.setMode) {
        globalThis.BidiLens.autofix.setMode(nextMode);
      }
    },
    args: [mode]
  });
}

async function onSiteModeChange(mode) {
  if (!activeTab || !siteBase || modeBusy || phase !== "done") return;
  if (mode === siteMode) return;

  const base = siteBase;
  const pattern = base + "/*";
  modeBusy = true;
  renderPhase();

  try {
    if (mode !== "off") {
      const granted = await ensureOrigins([pattern]);
      if (!granted) {
        modeBusy = false;
        renderPhase();
        setHint(t("autoDenied"), "error");
        return;
      }
    }

    if (mode === "off") {
      if (autoDefault) {
        // Explicit Off overrides the global default on this site.
        await chrome.storage.sync.set({
          [autoStorageKey(base)]: { mode: "off", updatedAt: Date.now() }
        });
      } else {
        await chrome.storage.sync.remove(autoStorageKey(base));
      }
      await unregisterSite(base);
      if (!autoDefault) {
        try {
          await chrome.permissions.remove({ origins: [pattern] });
        } catch {
          // permission may be required by the host manifest (tests) or already gone
        }
      }
    } else {
      await chrome.storage.sync.set({
        [autoStorageKey(base)]: { mode, updatedAt: Date.now() }
      });
      await registerSite(base, mode);
    }

    // Apply to the page that is already open right away.
    await applyTabMode(activeTab.id, mode);
    modeBusy = false;
    lastFix = null;
    await runScan();
    setHint(
      t(mode === "auto" ? "autoOnHint" : mode === "rtl" ? "rtlOnHint" : "autoOffHint"),
      "info"
    );
  } catch (err) {
    modeBusy = false;
    const detail = err && err.message ? " (" + err.message + ")" : "";
    await runScan().catch(() => {});
    setHint(t("autoFailed") + detail, "error");
  }
}

async function onAutoDefaultToggle() {
  if (!activeTab || modeBusy || phase !== "done") return;
  const want = ui.autoDefault.checked;
  modeBusy = true;
  renderPhase();

  try {
    if (want) {
      const granted = await ensureOrigins(BROAD_ORIGINS);
      if (!granted) {
        modeBusy = false;
        renderPhase();
        setHint(t("autoDenied"), "error");
        return;
      }
      await chrome.storage.sync.set({ [SETTINGS_KEY]: { autoDefault: true } });
      await registerGlobalAuto();
      autoDefault = true;

      // Apply to the current tab when its effective mode is now Auto.
      const stored = siteBase ? await readSiteConfig(siteBase) : null;
      const effective = stored && stored.mode ? stored.mode : "auto";
      if (siteBase && stored && (stored.mode === "auto" || stored.mode === "rtl")) {
        // Explicit site modes keep their own registration.
        try {
          await registerSite(siteBase, stored.mode);
        } catch {
          // reconcile on the next scan repairs it
        }
      }
      if (effective === "auto" && activeTab && activeTab.id != null) {
        try {
          await applyTabMode(activeTab.id, "auto");
        } catch {
          // page may be gone
        }
      }
      modeBusy = false;
      await runScan();
      setHint(t("autoDefaultOnHint"), "info");
    } else {
      await chrome.storage.sync.set({ [SETTINGS_KEY]: { autoDefault: false } });
      await unregisterScript(GLOBAL_SCRIPT_ID);
      autoDefault = false;

      // Release the broad grant. Explicit per-site modes keep working when
      // their narrow origins survive (or are granted in the same gesture).
      try {
        await chrome.permissions.remove({ origins: BROAD_ORIGINS });
      } catch {
        // permission may be required by the host manifest (tests) or already gone
      }
      const sites = await explicitSites();
      const missing = [];
      for (const site of sites) {
        if (!(await originsGranted([site.base + "/*"]))) missing.push(site.base + "/*");
      }
      if (missing.length) {
        try {
          await chrome.permissions.request({ origins: missing });
        } catch {
          // denied or user activation expired
        }
      }
      await cleanupExplicitSites();

      // Stop the current tab if it was running on the default or lost access.
      if (activeTab && activeTab.id != null) {
        const stored = siteBase ? await readSiteConfig(siteBase) : null;
        const explicit = stored && (stored.mode === "auto" || stored.mode === "rtl");
        const permitted = explicit && siteBase ? await originsGranted([siteBase + "/*"]) : false;
        if (!(explicit && permitted)) {
          try {
            await applyTabMode(activeTab.id, "off");
          } catch {
            // page may be gone
          }
        }
      }
      modeBusy = false;
      await runScan();
      setHint(t("autoDefaultOffHint"), "info");
    }
  } catch (err) {
    modeBusy = false;
    const detail = err && err.message ? " (" + err.message + ")" : "";
    await runScan().catch(() => {});
    setHint(t("autoFailed") + detail, "error");
  }
}

async function exportSettings() {
  try {
    const all = await chrome.storage.sync.get(null);
    const settings = {};
    for (const [key, value] of Object.entries(all || {})) {
      if (key === SETTINGS_KEY) {
        if (value && typeof value.autoDefault === "boolean") {
          settings[key] = { autoDefault: value.autoDefault };
        }
      } else if (key.startsWith(AUTO_STORAGE_PREFIX)) {
        const base = key.slice(AUTO_STORAGE_PREFIX.length);
        if (!/^https?:\/\/[^/\s:]+$/.test(base)) continue;
        const mode = modeFromConfig(value);
        if (mode) settings[key] = { mode, updatedAt: Date.now() };
      }
    }
    const payload = {
      tool: "bidi-lens",
      kind: "settings",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "bidi-lens-settings.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setHint(t("settingsExported"), "info");
  } catch (err) {
    setHint(t("settingsImportFailed"), "error");
  }
}

async function importSettingsFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    setHint(t("settingsInvalid"), "error");
    return;
  }
  if (!data || data.tool !== "bidi-lens" || data.kind !== "settings" ||
      !data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) {
    setHint(t("settingsInvalid"), "error");
    return;
  }

  try {
    let skipped = 0;
    const imported = data.settings;

    if (imported[SETTINGS_KEY]) {
      const wantDefault = !!imported[SETTINGS_KEY].autoDefault;
      if (wantDefault) {
        if (await ensureOrigins(BROAD_ORIGINS)) {
          await chrome.storage.sync.set({ [SETTINGS_KEY]: { autoDefault: true } });
          await registerGlobalAuto();
          autoDefault = true;
        } else {
          skipped++;
        }
      } else {
        await chrome.storage.sync.set({ [SETTINGS_KEY]: { autoDefault: false } });
        await unregisterScript(GLOBAL_SCRIPT_ID);
        autoDefault = false;
      }
    }

    const updates = {};
    for (const [key, value] of Object.entries(imported)) {
      if (!key.startsWith(AUTO_STORAGE_PREFIX)) continue;
      const base = key.slice(AUTO_STORAGE_PREFIX.length);
      if (!/^https?:\/\/[^/\s:]+$/.test(base)) { skipped++; continue; }
      const mode = modeFromConfig(value);
      if (!mode) { skipped++; continue; }
      if (mode === "auto" || mode === "rtl") {
        if (!(await ensureOrigins([base + "/*"]))) { skipped++; continue; }
        updates[key] = { mode, updatedAt: Date.now() };
      } else if (autoDefault) {
        updates[key] = { mode: "off", updatedAt: Date.now() };
      } else {
        await chrome.storage.sync.remove(key).catch(() => {});
      }
    }
    if (Object.keys(updates).length) await chrome.storage.sync.set(updates);

    for (const [key, value] of Object.entries(updates)) {
      const base = key.slice(AUTO_STORAGE_PREFIX.length);
      if (value.mode === "auto" || value.mode === "rtl") {
        try {
          await registerSite(base, value.mode);
        } catch {
          // reconcile repairs missing registrations on the next scan
        }
      } else {
        await unregisterSite(base);
        if (!autoDefault) {
          try {
            await chrome.permissions.remove({ origins: [base + "/*"] });
          } catch {
            // permission may be required by the host manifest or already gone
          }
        }
      }
    }
    if (!autoDefault) await cleanupExplicitSites();
    await runScan();
    setHint(skipped ? t("settingsImportSkipped", { n: skipped }) : t("settingsImported"), skipped ? "error" : "info");
  } catch (err) {
    setHint(t("settingsImportFailed"), "error");
  }
}

async function copyReport() {
  if (!lastReport) return;
  const text = JSON.stringify(lastReport, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    ui.copy.textContent = t("copied");
    setTimeout(() => {
      if (phase === "done") ui.copy.textContent = t("copy");
    }, 1400);
  } catch {
    setHint(t("err.clipboard"), "error");
  }
}

ui.scan.addEventListener("click", runScan);
ui.fix.addEventListener("click", runFix);
ui.viewBefore.addEventListener("click", () => onViewChange("before"));
ui.viewAfter.addEventListener("click", () => onViewChange("after"));
ui.modeOff.addEventListener("click", () => onSiteModeChange("off"));
ui.modeAuto.addEventListener("click", () => onSiteModeChange("auto"));
ui.modeRtl.addEventListener("click", () => onSiteModeChange("rtl"));
ui.autoDefault.addEventListener("change", onAutoDefaultToggle);
ui.copy.addEventListener("click", copyReport);
ui.exportSettings.addEventListener("click", exportSettings);
ui.importSettings.addEventListener("click", () => {
  ui.importFile.value = "";
  ui.importFile.click();
});
ui.importFile.addEventListener("change", () => {
  const file = ui.importFile.files && ui.importFile.files[0];
  if (file) importSettingsFile(file);
});
ui.lang.addEventListener("click", () => {
  locale = locale === "ar" ? "en" : "ar";
  saveLocale();
  applyLocale();
});

applyLocale();
runScan();
