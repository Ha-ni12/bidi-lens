"use strict";

const i18n = globalThis.BidiLens.i18n;

const CORE_FILES = [
  "core/chars.js",
  "core/tokens.js",
  "core/controls.js",
  "core/rules.js",
  "core/dom.js"
];

const AUTO_FILES = [...CORE_FILES, "autofix.js"];
const AUTO_STORAGE_PREFIX = "bidi-lens:site:";

const ui = {
  scan: document.getElementById("scan"),
  fix: document.getElementById("fix"),
  copy: document.getElementById("copy"),
  lang: document.getElementById("lang"),
  title: document.getElementById("pageTitle"),
  counts: document.getElementById("counts"),
  errors: document.getElementById("errorCount"),
  warnings: document.getElementById("warningCount"),
  compare: document.getElementById("compare"),
  viewBefore: document.getElementById("viewBefore"),
  viewAfter: document.getElementById("viewAfter"),
  siteBar: document.getElementById("siteBar"),
  auto: document.getElementById("auto"),
  autoLabel: document.getElementById("autoLabel"),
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
let autoEnabled = false;
let autoBusy = false;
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
    item.setAttribute("role", "button");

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

async function readAutoEnabled(base) {
  if (!base) return false;
  try {
    const key = autoStorageKey(base);
    const data = await chrome.storage.sync.get(key);
    return !!(data && data[key] && data[key].auto);
  } catch {
    return false;
  }
}

async function unregisterAuto(base) {
  if (!base) return;
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [autoScriptId(base)] });
  } catch {
    // not registered
  }
}

async function registerAuto(base) {
  const id = autoScriptId(base);
  // Replace any stale registration so files and matches are always current.
  await unregisterAuto(base);
  await chrome.scripting.registerContentScripts([{
    id,
    matches: [base + "/*"],
    js: AUTO_FILES,
    runAt: "document_idle",
    persistAcrossSessions: true
  }]);
}

// Storage can say "auto" while the host permission was revoked from Chrome's
// settings, or the script registration was lost. Reconcile so the checkbox
// never lies, and repair a missing registration when access is still granted.
async function reconcileAuto(base) {
  if (!base) return false;
  const enabled = await readAutoEnabled(base);
  if (!enabled) return false;
  let permitted = false;
  try {
    permitted = await chrome.permissions.contains({ origins: [base + "/*"] });
  } catch {
    permitted = false;
  }
  if (!permitted) {
    try {
      await chrome.storage.sync.remove(autoStorageKey(base));
    } catch {
      // ignore
    }
    await unregisterAuto(base);
    return false;
  }
  let registered = false;
  try {
    const regs = await chrome.scripting.getRegisteredContentScripts({ ids: [autoScriptId(base)] });
    registered = !!(regs && regs.length);
  } catch {
    registered = false;
  }
  if (!registered) {
    try {
      await registerAuto(base);
    } catch {
      // If repair fails the switch still reflects the stored choice; the
      // next toggle attempt will surface any real error.
    }
  }
  return true;
}

function renderPhase() {
  ui.lang.textContent = locale === "ar" ? "EN" : "ع";
  ui.lang.title = t("langSwitch");
  ui.lang.setAttribute("aria-label", t("langSwitch"));
  ui.copy.textContent = t("copy");
  ui.fix.textContent = t("fixButton");
  ui.autoLabel.textContent = t("autoLabel");
  ui.viewBefore.textContent = t("before");
  ui.viewAfter.textContent = t("after");
  ui.compare.setAttribute("aria-label", t("compareLabel"));
  ui.compare.hidden = true;
  ui.title.textContent = pageInfo.title || t(phase === "idle" || phase === "loading" ? "checkingTab" : "thisTab");

  const showSiteBar = phase === "done" && !!siteBase;
  ui.siteBar.hidden = !showSiteBar;
  if (showSiteBar) {
    ui.auto.checked = autoEnabled;
    ui.auto.disabled = autoBusy;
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

  const showCompare = !!lastFix;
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
    autoEnabled = await reconcileAuto(siteBase);

    const scanned = await scan(activeTab.id);
    lastFindings = scanned.findings;
    lastFix = scanned.fix && !autoEnabled
      ? { applied: scanned.fix.applied || 0, remaining: scanned.fix.remaining || 0, view: scanned.fix.view }
      : null;
    phase = "done";
    buildReport();
    renderPhase();
  } catch (err) {
    lastFindings = null;
    lastReport = null;
    siteBase = null;
    autoEnabled = false;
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

async function onAutoToggle() {
  if (!activeTab || !siteBase || autoBusy || phase !== "done") return;

  const want = ui.auto.checked;
  const base = siteBase;
  const pattern = base + "/*";
  autoBusy = true;
  ui.auto.disabled = true;

  try {
    if (want) {
      let granted = false;
      try {
        granted = await chrome.permissions.contains({ origins: [pattern] });
      } catch {
        granted = false;
      }
      if (!granted) {
        granted = await chrome.permissions.request({ origins: [pattern] });
      }
      if (!granted) {
        ui.auto.checked = false;
        autoEnabled = false;
        setHint(t("autoDenied"), "error");
        return;
      }

      await registerAuto(base);
      try {
        await chrome.storage.sync.set({
          [autoStorageKey(base)]: { auto: true, updatedAt: Date.now() }
        });
      } catch (err) {
        await unregisterAuto(base);
        throw err;
      }

      autoEnabled = true;
      // Fix the page that is already open and start the observer right away.
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: AUTO_FILES
      });
      lastFix = null;
      await runScan();
      setHint(t("autoOnHint"), "info");
    } else {
      autoEnabled = false;
      try {
        await chrome.storage.sync.remove(autoStorageKey(base));
      } catch {
        // ignore
      }
      await unregisterAuto(base);
      try {
        await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          func: () => {
            if (globalThis.BidiLens && globalThis.BidiLens.autofix) {
              globalThis.BidiLens.autofix.stop();
            }
          }
        });
      } catch {
        // page may be gone
      }
      try {
        await chrome.permissions.remove({ origins: [pattern] });
      } catch {
        // permission may be required by the host manifest (tests) or already gone
      }
      lastFix = null;
      await runScan();
      setHint(t("autoOffHint"), "info");
    }
  } catch (err) {
    ui.auto.checked = autoEnabled;
    if (want && !autoEnabled) {
      // Roll back partial enable: no stale registration or site access.
      await unregisterAuto(base);
      try {
        await chrome.permissions.remove({ origins: [pattern] });
      } catch {
        // ignore
      }
    }
    const detail = err && err.message ? " (" + err.message + ")" : "";
    setHint(t("autoFailed") + detail, "error");
  } finally {
    autoBusy = false;
    ui.auto.disabled = false;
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
ui.auto.addEventListener("change", onAutoToggle);
ui.copy.addEventListener("click", copyReport);
ui.lang.addEventListener("click", () => {
  locale = locale === "ar" ? "en" : "ar";
  saveLocale();
  applyLocale();
});

applyLocale();
runScan();
