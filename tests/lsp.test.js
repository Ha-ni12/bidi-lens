import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = path.join(root, "bin", "bidi-lens-lsp.js");
const fixture = fs.readFileSync(path.join(root, "tests", "fixtures", "rtl-tokens.html"), "utf8");

function frame(message) {
  const json = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}`;
}

test("LSP server publishes diagnostics, quick fixes and fix-all", async () => {
  const child = spawn(process.execPath, [bin], { stdio: ["pipe", "pipe", "pipe"] });
  let buffer = Buffer.alloc(0);
  const messages = [];
  const waiters = [];

  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;
      const header = buffer.slice(0, headerEnd).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) break;
      const length = Number(match[1]);
      const total = headerEnd + 4 + length;
      if (buffer.length < total) break;
      const message = JSON.parse(buffer.slice(headerEnd + 4, total).toString("utf8"));
      buffer = buffer.slice(total);
      messages.push(message);
      for (const waiter of waiters.slice()) {
        if (waiter.predicate(message)) {
          waiters.splice(waiters.indexOf(waiter), 1);
          clearTimeout(waiter.timer);
          waiter.resolve(message);
        }
      }
    }
  });

  function waitFor(predicate, label, timeout = 5000) {
    const existing = messages.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          const idx = waiters.indexOf(waiter);
          if (idx !== -1) waiters.splice(idx, 1);
          reject(new Error("Timed out waiting for " + label));
        }, timeout)
      };
      waiters.push(waiter);
    });
  }

  function send(message) {
    child.stdin.write(frame(message));
  }

  const uri = "file:///tmp/bidi-lens-lsp-page.html";
  try {
    send({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { processId: null, rootUri: null, capabilities: {} }
    });
    const init = await waitFor((m) => m.id === 1, "initialize response");
    assert.equal(init.result.capabilities.textDocumentSync, 1);
    assert.equal(init.result.capabilities.codeActionProvider, true);
    assert.equal(init.result.serverInfo.name, "bidi-lens-lsp");
    send({ jsonrpc: "2.0", method: "initialized", params: {} });

    send({
      jsonrpc: "2.0", method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "html", version: 1, text: fixture } }
    });
    const published = await waitFor(
      (m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === uri,
      "diagnostics"
    );
    const diagnostics = published.params.diagnostics;
    assert.equal(diagnostics.length, 6);
    const rangeDiag = diagnostics.find((d) => d.code === "flipped-range");
    assert.ok(rangeDiag);
    assert.equal(rangeDiag.severity, 2);
    assert.equal(rangeDiag.source, "Bidi Lens");
    assert.equal(rangeDiag.range.start.line, 4);
    assert.match(rangeDiag.message, /neutral dash/);
    assert.match(rangeDiag.codeDescription.href, /rules\.html#flipped-range$/);
    const emailDiag = diagnostics.find((d) => d.code === "unisolated-token" && d.message.includes("user@example.com"));
    assert.ok(emailDiag);

    // Quick fix for the email diagnostic.
    send({
      jsonrpc: "2.0", id: 2, method: "textDocument/codeAction",
      params: {
        textDocument: { uri },
        range: emailDiag.range,
        context: { diagnostics: [emailDiag] }
      }
    });
    const actions = (await waitFor((m) => m.id === 2, "email code actions")).result;
    const emailFix = actions.find((a) => a.title === 'Bidi Lens: wrap user@example.com in <bdi dir="ltr">');
    assert.ok(emailFix, "email quick fix offered: " + actions.map((a) => a.title).join(" | "));
    assert.equal(emailFix.kind, "quickfix");
    assert.equal(emailFix.isPreferred, true);
    const edit = emailFix.edit.changes[uri][0];
    assert.equal(edit.newText, '<bdi dir="ltr">user@example.com</bdi>');
    assert.equal(edit.range.start.line, 4);
    assert.ok(actions.some((a) => a.title === "Bidi Lens: Fix all safe issues in this file"));

    // Range diagnostic: explicit non-preferred convention fix.
    send({
      jsonrpc: "2.0", id: 3, method: "textDocument/codeAction",
      params: {
        textDocument: { uri },
        range: rangeDiag.range,
        context: { diagnostics: [rangeDiag] }
      }
    });
    const rangeActions = (await waitFor((m) => m.id === 3, "range code actions")).result;
    const rangeFix = rangeActions.find((a) => a.title === 'Bidi Lens: wrap 1–9 in <bdi dir="ltr">');
    assert.ok(rangeFix, "range convention fix offered");
    assert.equal(rangeFix.isPreferred, false);

    // Fix-all source action.
    send({
      jsonrpc: "2.0", id: 4, method: "textDocument/codeAction",
      params: {
        textDocument: { uri },
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        context: { diagnostics: [], only: ["source.fixAll.bidiLens"] }
      }
    });
    const sourceActions = (await waitFor((m) => m.id === 4, "source fix-all")).result;
    assert.equal(sourceActions.length, 1);
    assert.equal(sourceActions[0].kind, "source.fixAll.bidiLens");
    const fixedText = sourceActions[0].edit.changes[uri][0].newText;
    assert.match(fixedText, /<bdi dir="ltr">user@example\.com<\/bdi>/);
    assert.equal(fixedText.includes('<bdi dir="ltr">10–20</bdi>'), false);

    // didChange with a clean document clears the diagnostics.
    send({
      jsonrpc: "2.0", method: "textDocument/didChange",
      params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: "<html lang=\"ar\" dir=\"rtl\"><body>نص عربي.</body></html>" }] }
    });
    const cleared = await waitFor(
      (m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === uri && m.params.diagnostics.length === 0,
      "cleared diagnostics"
    );
    assert.equal(cleared.params.diagnostics.length, 0);

    send({ jsonrpc: "2.0", id: 5, method: "shutdown", params: {} });
    const shutdown = await waitFor((m) => m.id === 5, "shutdown");
    assert.equal(shutdown.result, null);
    send({ jsonrpc: "2.0", method: "exit", params: {} });
    const exitCode = await new Promise((resolve) => child.on("exit", resolve));
    assert.equal(exitCode, 0);
  } finally {
    if (!child.killed) child.kill();
  }
});
