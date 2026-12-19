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
