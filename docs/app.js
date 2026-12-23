"use strict";

// Progressive enhancement only: every page works without JavaScript.
// Copy buttons for command snippets.
async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to the legacy path (permissions, unfocused document)
    }
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target instanceof Element ? event.target.closest(".copy-btn") : null;
  if (!button) return;

  const block = button.closest(".code-block");
  const code = block ? block.querySelector("code") : null;
  if (!code) return;

  if (!button.dataset.label) button.dataset.label = button.textContent;
  const label = button.dataset.label;
  const copied = button.dataset.copied || "Copied";
  const failed = button.dataset.failed || "Copy failed";

  const ok = await copyText(code.textContent);
  button.textContent = ok ? copied : failed;
  button.classList.toggle("is-done", ok);

  clearTimeout(button._timer);
  button._timer = setTimeout(() => {
    button.textContent = label;
    button.classList.remove("is-done");
  }, 1600);
});

// Live playground on the home pages. It calls the generated docs/playground.js
// bundle (the real lintHtml + fixSource engine) and writes every result with
// textContent, so pasted markup is shown as text and never executed.
function initPlayground() {
  const root = document.getElementById("playground");
  const input = document.getElementById("pg-input");
  const output = document.getElementById("pg-output");
  const list = document.getElementById("pg-findings");
  const count = document.getElementById("pg-count");
  const outputCount = document.getElementById("pg-output-count");
  const status = document.getElementById("pg-status");
  const reset = document.getElementById("pg-reset");
  const api = window.BidiLensPlayground;
  const i18n = window.BidiLens && window.BidiLens.i18n;
  if (!root || !api || !input || !output || !list) return;

  const MAX = 100000;
  const locale = document.documentElement.lang === "ar" ? "ar" : "en";
  const TEXT = {
    en: {
      error: "error",
      warning: "warning",
      fixable: "auto-fix",
      empty: "Paste some HTML to check.",
      tooLong: "This demo checks up to " + MAX + " characters at a time. Use the CLI for larger files: npx bidi-lens path/to/site",
      failed: "Could not check that input. Try smaller or simpler HTML.",
      clean: "No findings. Nothing to fix.",
      noChange: "no change",
      cleanStatus: "No findings. The fixed output matches your input.",
      allFixed: (n) => amount("fix", n) + " applied. Nothing left for manual review.",
      remainingOnly: (n) => "No safe automatic fixes here. " + amount("finding", n) + " left for manual review.",
      partial: (n) => "Safe fixes applied; " + amount("finding", n) + " left for manual review."
    },
    ar: {
      error: "خطأ",
      warning: "تحذير",
      fixable: "إصلاح تلقائي",
      empty: "الصق بعض كود HTML للفحص.",
      tooLong: "يفحص هذا العرض حتى " + MAX + " حرفاً في المرة. استخدم CLI للملفات الأكبر: npx bidi-lens path/to/site",
      failed: "تعذّر فحص هذا الإدخال. جرّب كوداً أصغر أو أبسط.",
      clean: "لا توجد ملاحظات. لا شيء لإصلاحه.",
      noChange: "بلا تغيير",
      cleanStatus: "لا توجد ملاحظات. الناتج المُصلَح مطابق للمدخل.",
      allFixed: (n) => "طُبّقت الإصلاحات الآمنة (" + amount("fix", n) + ")، ولم يبقَ شيء للمراجعة اليدوية.",
      remainingOnly: (n) => "لا توجد إصلاحات تلقائية هنا. المتبقي للمراجعة اليدوية: " + amount("finding", n) + ".",
      partial: (n) => "طُبّقت الإصلاحات الآمنة. المتبقي للمراجعة اليدوية: " + amount("finding", n) + "."
    }
  }[locale];

  function amount(kind, n) {
    if (i18n && typeof i18n.count === "function") return i18n.count(locale, kind, n);
    return n + " " + kind + (n === 1 ? "" : "s");
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  // Mirrors the popup's setIsolatedText: in Arabic prose, literal tags, code and
  // U+XXXX names (plus the finding's own token/control) are wrapped in
  // <bdi dir="ltr"> text nodes so their punctuation keeps its order. It never
  // uses innerHTML, so pasted markup stays text.
  const ISOLATE_SOURCE = "<bdi\\b[^>]*>[\\s\\S]*?<\\/bdi>|<[a-zA-Z][^>]*>|<\\/[a-zA-Z][^>]*>|`[^`]+`|dir=\"[^\"]*\"|U\\+[0-9A-Fa-f]{4}";
  function fillProse(el, text, extra) {
    const value = String(text == null ? "" : text);
    if (locale !== "ar") {
      el.textContent = value;
      return;
    }
    const parts = [ISOLATE_SOURCE];
    for (const piece of extra || []) {
      if (piece) parts.push(String(piece).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    }
    const re = new RegExp(parts.join("|"), "g");
    let last = 0;
    let match;
    while ((match = re.exec(value))) {
      if (!match[0]) {
        re.lastIndex++;
        continue;
      }
      if (match.index > last) el.appendChild(document.createTextNode(value.slice(last, match.index)));
      const bdi = document.createElement("bdi");
      bdi.setAttribute("dir", "ltr");
      bdi.textContent = match[0];
      el.appendChild(bdi);
      last = match.index + match[0].length;
    }
    if (last < value.length) el.appendChild(document.createTextNode(value.slice(last)));
  }

  function localizedFinding(finding) {
    if (i18n && typeof i18n.finding === "function") {
      try {
        return i18n.finding(finding, locale);
      } catch {
        // fall through to the engine's own fields
      }
    }
    return { message: finding.message || "", suggestion: finding.suggestion || "" };
  }

  function render() {
    const source = input.value;
    clear(list);
    if (source.length > MAX) {
      output.textContent = "";
      count.textContent = "";
      outputCount.textContent = "";
      status.textContent = TEXT.tooLong;
      return;
    }
    if (!source.trim()) {
      output.textContent = "";
      count.textContent = "";
      outputCount.textContent = "";
      status.textContent = TEXT.empty;
      return;
    }

    let findings;
    let fixed;
    try {
      findings = Array.from(api.lintHtml(source));
      fixed = api.fixHtml(source);
    } catch {
      output.textContent = "";
      count.textContent = "";
      outputCount.textContent = "";
      status.textContent = TEXT.failed;
      return;
    }

    if (!findings.length) {
      const empty = document.createElement("li");
      empty.className = "pg-empty";
      empty.textContent = TEXT.clean;
      list.appendChild(empty);
    }

    for (const finding of findings) {
      const isError = finding.severity === "error";
      const item = document.createElement("li");
      item.className = "pg-item " + (isError ? "sev-error" : "sev-warning");

      const head = document.createElement("div");
      head.className = "pg-item-head";

      const severity = document.createElement("span");
      severity.className = "tag " + (isError ? "tag-red" : "tag-amber");
      severity.textContent = isError ? TEXT.error : TEXT.warning;
      head.appendChild(severity);

      const rule = document.createElement("code");
      rule.textContent = finding.rule || "";
      head.appendChild(rule);

      const position = document.createElement("span");
      position.className = "pg-pos";
      position.textContent = (finding.line || 1) + ":" + (finding.column || 1);
      head.appendChild(position);

      if (finding._fix) {
        const fixable = document.createElement("span");
        fixable.className = "tag tag-green";
        fixable.textContent = TEXT.fixable;
        head.appendChild(fixable);
      }
      item.appendChild(head);

      const text = localizedFinding(finding);
      const extra = [finding.token, finding.control];
      const message = document.createElement("p");
      fillProse(message, text.message || "", extra);
      item.appendChild(message);

      if (text.suggestion) {
        const suggestion = document.createElement("p");
        suggestion.className = "pg-suggest";
        fillProse(suggestion, text.suggestion, extra);
        item.appendChild(suggestion);
      }

      list.appendChild(item);
    }

    const applied = fixed.applied.length;
    const remaining = fixed.remaining.length;
    output.textContent = fixed.source;
    count.textContent = amount("finding", findings.length);
    outputCount.textContent = applied ? amount("fix", applied) : TEXT.noChange;
    status.textContent = remaining
      ? (applied ? TEXT.partial(remaining) : TEXT.remainingOnly(remaining))
      : (applied ? TEXT.allFixed(applied) : TEXT.cleanStatus);
  }

  const initial = input.value;
  let timer = 0;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(render, 140);
  });
  if (reset) {
    reset.addEventListener("click", () => {
      input.value = initial;
      clearTimeout(timer);
      render();
      input.focus();
    });
  }
  render();
}

if (document.readyState === "complete") {
  initPlayground();
} else {
  document.addEventListener("DOMContentLoaded", initPlayground, { once: true });
}
