"use strict";

const i18n = globalThis.BidiLens.i18n;

const CORE_FILES = [
  "core/chars.js",
  "core/tokens.js",
  "core/controls.js",
  "core/rules.js",
  "core/dom.js"
];

const ui = {
  scan: document.getElementById("scan"),
  fix: document.getElementById("fix"),
  copy: document.getElementById("copy"),
  lang: document.getElementById("lang"),
  title: document.getElementById("pageTitle"),
  counts: document.getElementById("counts"),
  errors: document.getElementById("errorCount"),
  warnings: document.getElementById("warningCount"),
  empty: document.getElementById("empty"),
  list: document.getElementById("findings"),
  hint: document.getElementById("hint")
};

let locale = loadLocale();
let activeTab = null;
let lastFindings = null;
let lastReport = null;
let lastFix = null; // { applied, remaining }
let pageInfo = { title: "", url: "" };
let phase = "idle"; // idle | loading | done | error
let errorInfo = null; // { key } or { detail }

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
  ui.hint.textContent = text;
  ui.hint.style.color = tone === "error" ? "#ff8f8f" : "";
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
  ui.warnings.textContent = count("warning", warnings);
  ui.warnings.dataset.count = String(warnings);
  ui.counts.hidden = false;

  ui.list.textContent = "";
  ui.list.hidden = findings.length === 0;

  if (!findings.length) {
    ui.empty.hidden = false;
    ui.empty.className = "clean";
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
    message.textContent = loc.message;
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
      fix.textContent = t("fixPrefix") + loc.suggestion;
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
  let hint = t("fixDone", { n: info.applied, fixed: count("issue", info.applied) });
  if (info.remaining > 0) {
    hint += " " + t("fixRemaining", { n: info.remaining, remaining: count("finding", info.remaining) });
  }
  hint += " " + t("fixReload");
  return hint;
}

function renderPhase() {
  ui.lang.textContent = locale === "ar" ? "EN" : "ع";
  ui.lang.title = t("langSwitch");
  ui.lang.setAttribute("aria-label", t("langSwitch"));
  ui.copy.textContent = t("copy");
  ui.fix.textContent = t("fixButton");
  ui.title.textContent = pageInfo.title || t(phase === "idle" || phase === "loading" ? "checkingTab" : "thisTab");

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
  ui.fix.disabled = !findings.some((f) => f.fixable);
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
    func: () => globalThis.BidiLens.dom.scanPage()
  });
  return Array.isArray(result && result.result) ? result.result : [];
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

    const findings = await scan(activeTab.id);
    lastFindings = findings;
    phase = "done";
    buildReport();
    renderPhase();
  } catch (err) {
    lastFindings = null;
    lastReport = null;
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
      lastFix = null;
      buildReport();
      renderPhase();
      setHint(t("fixNone"), "info");
      return;
    }

    lastFix = { applied: value.applied, remaining: lastFindings.length };
    buildReport();
    renderPhase();
  } catch (err) {
    lastFix = null;
    renderPhase();
    setHint(t("fixFailed"), "error");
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
ui.copy.addEventListener("click", copyReport);
ui.lang.addEventListener("click", () => {
  locale = locale === "ar" ? "en" : "ar";
  saveLocale();
  applyLocale();
});

applyLocale();
runScan();
