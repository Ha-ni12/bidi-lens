/* Bidi Lens — minimal Language Server Protocol server (stdio, zero deps).
 *
 * Gives any LSP client (Neovim, Helix, Zed, Emacs, JetBrains, ...) diagnostics
 * and quick fixes for HTML, CSS, Markdown, Vue, Svelte and JSX/TSX using the
 * same static core as the CLI and VS Code extension.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { BidiLens } from "./core/browser.js";
import { lintByExt, fixSource } from "./core/fix.js";
import { parseConfigText } from "./core/config.js";

const i18n = BidiLens.i18n;
const VERSION = JSON.parse(
  fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")
).version;
const DOCS_BASE = "https://ha-ni12.github.io/bidi-lens/rules.html#";

function extFor(uri, languageId) {
  let filePath = uri;
  if (uri.startsWith("file://")) {
    try {
      filePath = fileURLToPath(uri);
    } catch {
      filePath = uri;
    }
  }
  const suffix = path.extname(filePath).toLowerCase();
  const map = {
    ".html": ".html", ".htm": ".html", ".xhtml": ".html",
    ".vue": ".vue", ".svelte": ".svelte", ".css": ".css",
    ".md": ".md", ".mdx": ".md", ".jsx": ".jsx", ".tsx": ".jsx"
  };
  if (map[suffix]) return map[suffix];
  if (languageId === "css") return ".css";
  if (languageId === "markdown" || languageId === "mdx") return ".md";
  if (languageId === "vue") return ".vue";
  if (languageId === "svelte") return ".svelte";
  if (languageId === "javascriptreact" || languageId === "typescriptreact") return ".jsx";
  if (languageId === "html") return ".html";
  return null;
}

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 10) starts.push(i + 1);
    else if (ch === 13) {
      if (text.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    }
  }
  return starts;
}

function positionAt(text, offset, starts) {
  const list = starts || lineStarts(text);
  const off = Math.max(0, Math.min(offset, text.length));
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid] <= off) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo, character: off - list[lo] };
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function lineBounds(text, line) {
  const starts = lineStarts(text);
  const idx = clamp(line, 0, starts.length - 1);
  const start = starts[idx];
  const end = idx + 1 < starts.length ? starts[idx + 1] : text.length;
  let contentEnd = end;
  if (contentEnd > start && text[contentEnd - 1] === "\n") contentEnd--;
  if (contentEnd > start && text[contentEnd - 1] === "\r") contentEnd--;
  return { start, contentEnd };
}

function rangeFromOffsets(text, start, end) {
  return { start: positionAt(text, start), end: positionAt(text, end) };
}

function findingRange(text, finding) {
  const fix = finding._fix;
  if (fix && fix.end > fix.start) {
    let s = clamp(fix.start, 0, text.length);
    let e = clamp(fix.end, 0, text.length);
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) return rangeFromOffsets(text, s, e);
  }
  const line = Math.max(0, (finding.line || 1) - 1);
  const bounds = lineBounds(text, line);
  const length = bounds.contentEnd - bounds.start;
  const col = clamp((finding.column || 1) - 1, 0, length);
  const rawEnd = finding.endColumn;
  const endCol = clamp((rawEnd || finding.column || 1) - 1, col, length);
  let start = bounds.start + col;
  let end = bounds.start + endCol;
  if (end <= start) {
    const lineText = text.slice(bounds.start, bounds.contentEnd);
    const rel = clamp(start - bounds.start, 0, lineText.length);
    const tag = /^<\/?[A-Za-z][\w:-]*/.exec(lineText.slice(rel));
    if (tag) {
      end = start + tag[0].length;
    } else {
      const isWord = (ch) => !!ch && !/[\s<>"'=;:,(){}[\]]/.test(ch);
      let s = rel;
      let e = rel;
      while (s > 0 && isWord(lineText[s - 1])) s--;
      while (e < lineText.length && isWord(lineText[e])) e++;
      if (e > s) {
        start = bounds.start + s;
        end = bounds.start + e;
      } else if (lineText.length) {
        const at = Math.min(rel, lineText.length - 1);
        start = bounds.start + at;
        end = start + 1;
      }
    }
  }
  return rangeFromOffsets(text, start, end);
}

function comparePos(a, b) {
  return a.line - b.line || a.character - b.character;
}

function rangesIntersect(a, b) {
  return comparePos(a.start, b.end) <= 0 && comparePos(b.start, a.end) <= 0;
}

function sameRange(a, b) {
  return comparePos(a.start, b.start) === 0 && comparePos(a.end, b.end) === 0;
}

function readRootConfig(rootPath) {
  if (!rootPath) return {};
  const file = path.join(rootPath, "bidi-lens.config.json");
  try {
    return parseConfigText(fs.readFileSync(file, "utf8")).rules;
  } catch {
    return {};
  }
}

function startLsp(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const documents = new Map(); // uri -> { text, version, languageId, ext }
  let rootPath = null;
  let shutdownRequested = false;
  let buffer = Buffer.alloc(0);

  function send(message) {
    const json = JSON.stringify(message);
    output.write(`Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}`);
  }

  function respond(id, result) {
    send({ jsonrpc: "2.0", id: id, result: result === undefined ? null : result });
  }

  function rulesFor() {
    return readRootConfig(rootPath);
  }

  function lintText(doc, lintOptions) {
    if (!doc.ext) return [];
    const opts = Object.assign({ fixRanges: false }, lintOptions || {});
    return lintByExt(doc.text, doc.ext, rulesFor(), opts);
  }

  function toDiagnostic(doc, finding) {
    const loc = i18n.finding(finding, "en");
    return {
      range: findingRange(doc.text, finding),
      severity: finding.severity === "error" ? 1 : 2,
      code: finding.rule,
      codeDescription: { href: DOCS_BASE + finding.rule },
      source: "Bidi Lens",
      message: loc.message + (loc.suggestion ? "\n" + loc.suggestion : "")
    };
  }

  function publish(uri) {
    const doc = documents.get(uri);
    if (!doc) {
      send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: [] } });
      return;
    }
    const diagnostics = lintText(doc).map((finding) => toDiagnostic(doc, finding));
    send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: diagnostics } });
  }

  function makeEdit(uri, text, fix) {
    const range = rangeFromOffsets(text, clamp(fix.start, 0, text.length), clamp(fix.end, 0, text.length));
    return { changes: { [uri]: [{ range: range, newText: fix.replacement }] } };
  }

  function codeActions(params) {
    const uri = params.textDocument.uri;
    const doc = documents.get(uri);
    if (!doc || !doc.ext) return [];
    const text = doc.text;
    const findings = lintText(doc);
    const requestRange = params.range;
    const context = params.context || {};
    const only = Array.isArray(context.only) ? context.only : [];
    const wantsSourceOnly = only.length > 0 && only.some((kind) => String(kind).startsWith("source")) &&
      !only.some((kind) => String(kind).startsWith("quickfix"));
    const fixAll = fixSource(text, doc.ext, rulesFor(), { fixRanges: false });

    const actions = [];
    if (wantsSourceOnly) {
      if (!fixAll.applied.length || fixAll.source === text) return [];
      actions.push({
        title: "Bidi Lens: Fix all safe issues in this file",
        kind: "source.fixAll.bidiLens",
        edit: {
          changes: {
            [uri]: [{
              range: rangeFromOffsets(text, 0, text.length),
              newText: fixAll.source
            }]
          }
        }
      });
      return actions;
    }

    const diagnosticHits = Array.isArray(context.diagnostics) ? context.diagnostics : [];
    const withRanges = findings.some((f) => f.rule === "flipped-range" && !f._fix)
      ? lintText(doc, { fixRanges: true })
      : null;

    for (const finding of findings) {
      const fRange = findingRange(text, finding);
      let fix = finding._fix || null;
      let preferred = !!fix;
      if (!fix && finding.rule === "flipped-range" && withRanges) {
        const match = withRanges.find((item) =>
          item.rule === "flipped-range" && item.line === finding.line &&
          item.column === finding.column && item.token === finding.token
        );
        fix = match && match._fix ? match._fix : null;
        preferred = false;
      }
      if (!fix) continue;

      const hitDiag = diagnosticHits.some((d) => d.code === finding.rule && sameRange(d.range, fRange));
      const hitRange = rangesIntersect(fRange, requestRange) ||
        (requestRange.start.line === requestRange.end.line &&
          requestRange.start.character === requestRange.end.character &&
          fRange.start.line <= requestRange.start.line &&
          fRange.end.line >= requestRange.start.line);
      if (!hitDiag && !hitRange) continue;

      const description = i18n.fix(fix, "en");
      actions.push({
        title: "Bidi Lens: " + description,
        kind: "quickfix",
        isPreferred: preferred,
        diagnostics: diagnosticHits.filter((d) => d.code === finding.rule && sameRange(d.range, fRange)),
        edit: makeEdit(uri, text, fix)
      });
    }

    if (fixAll.applied.length && fixAll.source !== text) {
      actions.push({
        title: "Bidi Lens: Fix all safe issues in this file",
        kind: "quickfix",
        edit: {
          changes: {
            [uri]: [{
              range: rangeFromOffsets(text, 0, text.length),
              newText: fixAll.source
            }]
          }
        }
      });
    }
    return actions;
  }

  function handleMessage(message) {
    const method = message.method;
    const params = message.params || {};
    if (method === "initialize") {
      if (params.rootUri && String(params.rootUri).startsWith("file://")) {
        try {
          rootPath = fileURLToPath(params.rootUri);
        } catch {
          rootPath = null;
        }
      } else if (params.rootPath) {
        rootPath = params.rootPath;
      }
      if (!rootPath && Array.isArray(params.workspaceFolders) && params.workspaceFolders[0]) {
        try {
          rootPath = fileURLToPath(params.workspaceFolders[0].uri);
        } catch {
          rootPath = null;
        }
      }
      respond(message.id, {
        capabilities: {
          textDocumentSync: 1,
          codeActionProvider: true
        },
        serverInfo: { name: "bidi-lens-lsp", version: VERSION }
      });
      return;
    }
    if (method === "initialized") return;
    if (method === "shutdown") {
      shutdownRequested = true;
      respond(message.id, null);
      return;
    }
    if (method === "exit") {
      process.exitCode = shutdownRequested ? 0 : 1;
      if (input === process.stdin) process.exit(shutdownRequested ? 0 : 1);
      return;
    }
    if (method === "textDocument/didOpen") {
      const td = params.textDocument || {};
      const uri = td.uri;
      if (!uri) return;
      documents.set(uri, {
        text: td.text || "",
        version: td.version,
        languageId: td.languageId,
        ext: extFor(uri, td.languageId)
      });
      publish(uri);
      return;
    }
    if (method === "textDocument/didChange") {
      const uri = params.textDocument && params.textDocument.uri;
      const doc = uri && documents.get(uri);
      if (!doc) return;
      const changes = params.contentChanges || [];
      if (changes.length && typeof changes[changes.length - 1].text === "string") {
        // Full sync (textDocumentSync: 1): last change carries the whole text.
        doc.text = changes[changes.length - 1].text;
      }
      doc.version = params.textDocument.version;
      publish(uri);
      return;
    }
    if (method === "textDocument/didSave") {
      const uri = params.textDocument && params.textDocument.uri;
      if (uri && documents.has(uri)) publish(uri);
      return;
    }
    if (method === "textDocument/didClose") {
      const uri = params.textDocument && params.textDocument.uri;
      if (uri) {
        documents.delete(uri);
        send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: [] } });
      }
      return;
    }
    if (method === "textDocument/codeAction") {
      try {
        respond(message.id, codeActions(params));
      } catch (err) {
        respond(message.id, []);
      }
      return;
    }
    if (message.id !== undefined && method) {
      // Unknown request: respond null so the client does not hang.
      respond(message.id, null);
    }
  }

  function processBuffer() {
    for (;;) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const header = buffer.slice(0, headerEnd).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        buffer = buffer.slice(headerEnd + 4);
        continue;
      }
      const length = Number(match[1]);
      const total = headerEnd + 4 + length;
      if (buffer.length < total) return;
      const body = buffer.slice(headerEnd + 4, total).toString("utf8");
      buffer = buffer.slice(total);
      let message;
      try {
        message = JSON.parse(body);
      } catch {
        continue;
      }
      handleMessage(message);
    }
  }

  input.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    processBuffer();
  });
  input.on("end", () => {
    if (input !== process.stdin) process.exitCode = shutdownRequested ? 0 : 1;
  });
  if (input.resume) input.resume();
}

export { startLsp };
