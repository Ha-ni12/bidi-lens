"use strict";

const CORE_FILES = [
  "core/chars.js",
  "core/tokens.js",
  "core/controls.js",
  "core/rules.js",
  "core/dom.js"
];

const ui = {
  scan: document.getElementById("scan"),
  copy: document.getElementById("copy"),
  title: document.getElementById("pageTitle"),
  counts: document.getElementById("counts"),
  errors: document.getElementById("errorCount"),
  warnings: document.getElementById("warningCount"),
  empty: document.getElementById("empty"),
  list: document.getElementById("findings"),
  hint: document.getElementById("hint")
};

let activeTab = null;
let lastReport = null;

function setHint(text, tone) {
  ui.hint.textContent = text;
  ui.hint.style.color = tone === "error" ? "#ff8f8f" : "";
}

function describeError(err) {
  const message = String(err && err.message ? err.message : err);
  if (/cannot access|Cannot access|chrome:\/\/|edge:\/\/|extension:\/\//i.test(message)) {
    return "This page is off limits to extensions. Try a normal http(s) page.";
  }
  if (/No tab|no tab/i.test(message)) return "No active tab to scan.";
  return message;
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

function render(findings) {
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;

  ui.errors.textContent = String(errors);
  ui.warnings.textContent = String(warnings);
  ui.counts.hidden = false;

  ui.list.textContent = "";
  ui.list.hidden = findings.length === 0;

  if (!findings.length) {
    ui.empty.hidden = false;
    ui.empty.className = "clean";
    ui.empty.textContent = "No bidi issues found on this page.";
    return;
  }

  ui.empty.hidden = true;

  for (const finding of findings) {
    const item = document.createElement("li");
    item.className = "finding";
    item.dataset.id = finding.id;
    item.title = "Click to scroll to it";
    item.tabIndex = 0;
    item.setAttribute("role", "button");

    const top = document.createElement("div");
    top.className = "finding-top";

    const sev = document.createElement("span");
    sev.className = "sev sev-" + finding.severity;
    sev.textContent = finding.severity;

    const rule = document.createElement("span");
    rule.className = "rule";
    rule.textContent = finding.rule;

    top.append(sev, rule);
    item.append(top);

    const message = document.createElement("p");
    message.className = "finding-msg";
    message.textContent = finding.message;
    item.append(message);

    if (finding.selector) {
      const meta = document.createElement("p");
      meta.className = "finding-meta";
      meta.textContent = finding.selector;
      item.append(meta);
    }

    if (finding.suggestion) {
      const fix = document.createElement("p");
      fix.className = "finding-fix";
      fix.textContent = "fix: " + finding.suggestion;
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

async function runScan() {
  ui.scan.disabled = true;
  ui.scan.textContent = "Scanning…";
  setHint("No data leaves the browser.", "info");

  try {
    activeTab = activeTab || await getActiveTab();
    if (!activeTab || activeTab.id == null) {
      throw new Error("No active tab to scan.");
    }

    ui.title.textContent = activeTab.title || activeTab.url || "This tab";

    const findings = await scan(activeTab.id);
    lastReport = {
      page: {
        title: activeTab.title || "",
        url: activeTab.url || ""
      },
      findings
    };
    render(findings);
    ui.copy.disabled = false;
    setHint(
      findings.length
        ? "Highlighted in the page. Click a finding to scroll to it."
        : "No data leaves the browser.",
      "info"
    );
  } catch (err) {
    lastReport = null;
    ui.copy.disabled = true;
    ui.counts.hidden = true;
    ui.list.hidden = true;
    ui.empty.hidden = false;
    ui.empty.className = "empty";
    ui.empty.textContent = "Scan failed.";
    setHint(describeError(err), "error");
  } finally {
    ui.scan.disabled = false;
    ui.scan.textContent = "Scan page";
  }
}

async function copyReport() {
  if (!lastReport) return;
  const text = JSON.stringify(lastReport, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    ui.copy.textContent = "Copied";
    setTimeout(() => { ui.copy.textContent = "Copy JSON"; }, 1400);
  } catch {
    setHint("Clipboard is blocked. Select the popup text instead.", "error");
  }
}

ui.scan.addEventListener("click", runScan);
ui.copy.addEventListener("click", copyReport);

runScan();
