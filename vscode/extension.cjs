/* Bidi Lens ? VS Code extension host entry.
 *
 * CommonJS entry (VS Code loads it with require) that dynamically imports the
 * shared ESM core staged under vendor/ by scripts/pack-vscode.mjs. No
 * bundler, no runtime dependencies.
 *
 * Fixes are applied through TextEditor.edit when the document is the active
 * editor. VS Code's built-in HTML language features listen to document
 * changes and auto-close tags when the last change is a single-line insertion
 * ending in ">" (the shape WorkspaceEdit can produce when it splits a
 * replacement into pure insertions). TextEditor.edit reports one replacement
 * (rangeLength > 0), so that hook does not fire. Background documents use a
 * WorkspaceEdit; the HTML hook ignores changes to non-active documents.
 */
"use strict";

const path = require("node:path");
const { pathToFileURL } = require("node:url");
const vscode = require("vscode");
const adapter = require("./adapter.cjs");

const SOURCE = "Bidi Lens";
const DOCS_BASE = "https://ha-ni12.github.io/bidi-lens/";
const SUPPORTED_SCHEMES = new Set([
  "file", "untitled", "vscode-remote", "vscode-vfs", "vscode-userdata"
]);
const DEBOUNCE_MS = 150;

let core = null;
let diagnostics = null;
let output = null;
let statusBar = null;
let helpBar = null;
let workspaceScanUris = [];
const cache = new Map(); // uriString -> { version, ext, findings, config, text }
const timers = new Map(); // uriString -> timeout handle
const lintTokens = new Map(); // uriString -> sequence number
const configErrors = new Map(); // config uriString -> last reported message

async function loadCore() {
  const base = path.join(__dirname, "vendor", "src", "core");
  const url = (name) => pathToFileURL(path.join(base, name)).href;
  const [fix, config, browser] = await Promise.all([
    import(url("fix.js")),
    import(url("config.js")),
    import(url("browser.js"))
  ]);
  return {
    BidiLens: browser.BidiLens,
    lintByExt: fix.lintByExt,
    fixSource: fix.fixSource,
    parseConfigText: config.parseConfigText
  };
}

function isMissingFileError(err) {
  if (!err) return false;
  const code = err.code;
  if (code === "FileNotFound" || code === "ENOENT" || code === "EntryNotFound") return true;
  return /not found|no such file|enoent/i.test(String(err.message || ""));
}

function reportError(err) {
  if (output) output.appendLine("[error] " + (err && err.stack ? err.stack : String(err)));
}

function docsUrl(locale, rule) {
  const suffix = rule ? "#" + rule : "#rules";
  return DOCS_BASE + (locale === "ar" ? "ar/" : "") + "rules.html" + suffix;
}

function docsHomeUrl(locale) {
  return DOCS_BASE + (locale === "ar" ? "ar/" : "");
}

function plainToVsRange(r) {
  return new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character);
}

function diagnosticCodeValue(diagnostic) {
  if (!diagnostic || diagnostic.code == null) return null;
  return typeof diagnostic.code === "object" ? diagnostic.code.value : diagnostic.code;
}

function toVsDiagnostic(document, finding, config) {
  const data = adapter.diagnosticFor(document, finding, {
    locale: config.locale,
    i18n: core.BidiLens.i18n
  });
  const diagnostic = new vscode.Diagnostic(
    plainToVsRange(data.range),
    data.message,
    data.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
  );
  diagnostic.source = SOURCE;
  diagnostic.code = { value: data.code, target: vscode.Uri.parse(docsUrl(config.locale, data.code)) };
  return diagnostic;
}

async function resolveConfig(uri, cfg) {
  const i18n = core.BidiLens.i18n;
  const envLocale = vscode.env.language || "en";
  const settingLocale = cfg.get("language", "auto");
  let fileRules = {};
  let fileLanguage = null;

  if (cfg.get("useConfigFile", true)) {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (folder) {
      const uri = vscode.Uri.joinPath(folder.uri, "bidi-lens.config.json");
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const parsed = core.parseConfigText(new TextDecoder("utf-8").decode(bytes));
        fileRules = parsed.rules;
        fileLanguage = parsed.language;
        configErrors.delete(uri.toString());
      } catch (err) {
        if (!isMissingFileError(err)) {
          const message = err && err.message ? err.message : String(err);
          const key = uri.toString();
          if (configErrors.get(key) !== message) {
            configErrors.set(key, message);
            const name = vscode.workspace.asRelativePath(uri, false);
            output.appendLine("[config] " + name + ": " + message);
            const locale = adapter.resolveLocale(settingLocale, envLocale, null);
            vscode.window.showWarningMessage(
              adapter.configErrorNotice(locale, i18n, name, message)
            );
          }
        }
      }
    }
  }

  const rules = adapter.mergeRuleConfig(fileRules, cfg.get("rules", {}));
  const locale = adapter.resolveLocale(settingLocale, envLocale, fileLanguage);
  return { rules: rules, locale: locale, fixRanges: !!cfg.get("fixRanges", false) };
}

async function lintDocument(document) {
  if (!core || !diagnostics) return null;
  const key = document.uri.toString();

  if (!SUPPORTED_SCHEMES.has(document.uri.scheme)) {
    diagnostics.delete(document.uri);
    cache.delete(key);
    return null;
  }
  const ext = adapter.extensionForDocument(document.fileName || "", document.languageId);
  if (!ext) {
    diagnostics.delete(document.uri);
    cache.delete(key);
    return null;
  }

  const cfg = vscode.workspace.getConfiguration("bidiLens", document.uri);
  if (!cfg.get("enable", true)) {
    diagnostics.delete(document.uri);
    cache.delete(key);
    return null;
  }

  const token = (lintTokens.get(key) || 0) + 1;
  lintTokens.set(key, token);
  const version = document.version;
  const text = document.getText();
  const config = await resolveConfig(document.uri, cfg);
  if (lintTokens.get(key) !== token) return null;
  if (document.isClosed || document.version !== version) return null;

  const findings = core.lintByExt(text, ext, config.rules, {
    file: document.fileName || "",
    fixRanges: config.fixRanges
  });
  const items = findings.map((finding) => toVsDiagnostic(document, finding, config));
  const entry = { version: version, ext: ext, findings: findings, config: config, text: text };
  cache.set(key, entry);
  diagnostics.set(document.uri, items);
  updateStatusBar(document);
  return entry;
}

function schedule(document, delay) {
  if (!document) return;
  const key = document.uri.toString();
  const existing = timers.get(key);
  if (existing) clearTimeout(existing);
  const handle = setTimeout(() => {
    timers.delete(key);
    lintDocument(document).catch(reportError);
  }, delay);
  timers.set(key, handle);
}

function relintAll(delay) {
  for (const document of vscode.workspace.textDocuments) schedule(document, delay);
}

function onCloseDocument(document) {
  const key = document.uri.toString();
  const existing = timers.get(key);
  if (existing) {
    clearTimeout(existing);
    timers.delete(key);
  }
  cache.delete(key);
  lintTokens.delete(key);
  if (diagnostics) diagnostics.delete(document.uri);
  if (vscode.window.activeTextEditor) updateStatusBar(vscode.window.activeTextEditor.document);
}

async function ensureEntry(document) {
  const key = document.uri.toString();
  let entry = cache.get(key);
  if (!entry || entry.version !== document.version || entry.text !== document.getText()) {
    const fresh = await lintDocument(document);
    if (fresh) return fresh;
    entry = cache.get(key);
  }
  return entry || null;
}

function computeFixAll(document, entry) {
  const text = document.getText();
  const fixed = core.fixSource(text, entry.ext, entry.config.rules, {
    file: document.fileName || "",
    fixRanges: entry.config.fixRanges
  });
  if (!fixed.applied.length || fixed.source === text) return null;
  return { source: fixed.source, applied: fixed.applied, remaining: fixed.remaining };
}

function activeEditorFor(document) {
  const editor = vscode.window.activeTextEditor;
  if (editor && editor.document.uri.toString() === document.uri.toString()) return editor;
  return null;
}

async function applyTextReplacement(document, range, newText) {
  const editor = activeEditorFor(document);
  if (editor) {
    return editor.edit((builder) => builder.replace(range, newText));
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, range, newText);
  return vscode.workspace.applyEdit(edit);
}

function findOpenDocument(uriString) {
  for (const document of vscode.workspace.textDocuments) {
    if (document.uri.toString() === uriString) return document;
  }
  return null;
}

async function applyFixCommand(arg) {
  if (!core || !arg || typeof arg.uri !== "string") return false;
  let document = findOpenDocument(arg.uri);
  if (!document) {
    try {
      document = await vscode.workspace.openTextDocument(vscode.Uri.parse(arg.uri));
    } catch (err) {
      reportError(err);
      return false;
    }
  }
  const ext = adapter.extensionForDocument(document.fileName || "", document.languageId);
  if (!ext) return false;

  let fix = { start: arg.start, end: arg.end, replacement: arg.replacement };
  if (document.version !== arg.version) {
    // The document changed since the action was offered; find the matching
    // fix again on the current version instead of applying stale offsets.
    const entry = await ensureEntry(document);
    if (!entry) return false;
    const finding = entry.findings.find((item) =>
      item._fix && item.rule === arg.rule && (!arg.token || item.token === arg.token)
    );
    if (!finding) return false;
    fix = finding._fix;
  }

  const text = document.getText();
  const start = Math.max(0, Math.min(fix.start, text.length));
  const end = Math.max(start, Math.min(fix.end, text.length));
  const range = new vscode.Range(document.positionAt(start), document.positionAt(end));
  return applyTextReplacement(document, range, fix.replacement);
}

async function applyFixAll(document, options) {
  const notify = !!(options && options.notify);
  const ext = adapter.extensionForDocument(document.fileName || "", document.languageId);
  if (!ext) return { applied: 0, ok: false };
  const entry = await ensureEntry(document);
  if (!entry) return { applied: 0, ok: false };
  const i18n = core.BidiLens.i18n;
  const fixAll = computeFixAll(document, entry);
  if (!fixAll) {
    if (notify) {
      vscode.window.showInformationMessage(adapter.noFixesNotice(entry.config.locale, i18n));
    }
    return { applied: 0, ok: false };
  }
  const text = document.getText();
  const range = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
  const ok = await applyTextReplacement(document, range, fixAll.source);
  if (ok && notify) {
    vscode.window.showInformationMessage(
      adapter.fixedNotice(entry.config.locale, i18n, fixAll.applied.length)
    );
  }
  return { applied: ok ? fixAll.applied.length : 0, ok: ok };
}

async function fixAllCommand(arg) {
  if (!core) return;
  let document = null;
  let notify = true;
  if (typeof arg === "string") {
    document = findOpenDocument(arg);
    notify = false;
  } else if (arg && typeof arg === "object" && typeof arg.uri === "string") {
    document = findOpenDocument(arg.uri);
    notify = arg.notify !== false;
  } else if (vscode.window.activeTextEditor) {
    document = vscode.window.activeTextEditor.document;
  }
  if (!document) return;
  await applyFixAll(document, { notify: notify });
}

function makeFixAllAction(document, config, kind) {
  const i18n = core.BidiLens.i18n;
  const title = adapter.fixAllTitle(config.locale, i18n);
  const action = new vscode.CodeAction(title, kind);
  action.command = {
    command: "bidiLens.fixAll",
    title: title,
    arguments: [{
      uri: document.uri.toString(),
      notify: !String(kind.value || "").startsWith("source.")
    }]
  };
  return action;
}

function findMatchingDiagnostic(document, finding, range) {
  const list = diagnostics.get(document.uri) || [];
  for (const diagnostic of list) {
    if (diagnosticCodeValue(diagnostic) === finding.rule && diagnostic.range.isEqual(range)) {
      return diagnostic;
    }
  }
  return null;
}

function rangeFixFor(document, finding, entry) {
  if (finding._fix) return finding._fix;
  if (finding.rule !== "flipped-range") return null;
  const text = document.getText();
  const withRanges = core.lintByExt(text, entry.ext, entry.config.rules, {
    file: document.fileName || "",
    fixRanges: true
  });
  const match = withRanges.find((item) =>
    item.rule === "flipped-range" && item.line === finding.line &&
    item.column === finding.column && item.token === finding.token
  );
  return match && match._fix ? match._fix : null;
}

async function provideCodeActions(document, range, context) {
  if (!core) return [];
  const ext = adapter.extensionForDocument(document.fileName || "", document.languageId);
  if (!ext) return [];
  const cfg = vscode.workspace.getConfiguration("bidiLens", document.uri);
  if (!cfg.get("enable", true)) return [];

  const entry = await ensureEntry(document);
  if (!entry) return [];

  const i18n = core.BidiLens.i18n;
  const only = context && context.only;
  const onlyValue = only ? String(only.value || "") : "";
  const fixAll = computeFixAll(document, entry);

  // Explicit source/fix-all request (e.g. editor.codeActionsOnSave).
  if (onlyValue && onlyValue !== "quickfix" && !onlyValue.startsWith("quickfix.")) {
    const wantsFixAll = onlyValue === "source" ||
      onlyValue === "source.fixAll" ||
      onlyValue.startsWith("source.fixAll");
    if (!wantsFixAll || !fixAll) return [];
    return [makeFixAllAction(
      document,
      entry.config,
      vscode.CodeActionKind.SourceFixAll.append("bidiLens")
    )];
  }

  const actions = [];
  const contextDiagnostics = (context && context.diagnostics) || [];
  const matched = [];

  for (const finding of entry.findings) {
    const plain = adapter.rangeForFinding(document, finding);
    const vsRange = plainToVsRange(plain);
    let hitDiagnostic = null;
    for (const diagnostic of contextDiagnostics) {
      if (
        diagnostic.source === SOURCE &&
        diagnosticCodeValue(diagnostic) === finding.rule &&
        diagnostic.range.isEqual(vsRange)
      ) {
        hitDiagnostic = diagnostic;
        break;
      }
    }
    let hit = !!hitDiagnostic;
    if (!hit) {
      if (vsRange.intersection(range)) {
        hit = true;
      } else if (
        range.isEmpty &&
        vsRange.start.line <= range.start.line &&
        vsRange.end.line >= range.start.line
      ) {
        hit = true;
      }
    }
    if (hit) {
      matched.push({
        finding: finding,
        diagnostic: hitDiagnostic || findMatchingDiagnostic(document, finding, vsRange)
      });
    }
  }

  for (const item of matched) {
    let fix = item.finding._fix || null;
    let preferred = !!fix;
    if (!fix && item.finding.rule === "flipped-range") {
      // Explicit, non-preferred convention fix: ranges stay report-only in
      // fix-all unless bidiLens.fixRanges is enabled, but a user who wants
      // LTR order can apply the isolate deliberately.
      fix = rangeFixFor(document, item.finding, entry);
      preferred = false;
    }
    if (!fix) continue;
    const description = i18n.fix(fix, entry.config.locale);
    const title = "Bidi Lens: " + description;
    const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
    action.isPreferred = preferred;
    if (item.diagnostic) action.diagnostics = [item.diagnostic];
    action.command = {
      command: "bidiLens.applyFix",
      title: title,
      arguments: [{
        uri: document.uri.toString(),
        version: document.version,
        rule: item.finding.rule,
        token: item.finding.token || null,
        start: fix.start,
        end: fix.end,
        replacement: fix.replacement
      }]
    };
    actions.push(action);
  }

  if (fixAll) {
    actions.push(makeFixAllAction(document, entry.config, vscode.CodeActionKind.QuickFix));
  }
  return actions;
}

function pseudoDocument(uri, text) {
  return {
    uri: uri,
    fileName: uri.fsPath || uri.path,
    languageId: "",
    getText: () => text,
    positionAt: (offset) => adapter.positionAtText(text, offset)
  };
}

function updateStatusBar(document) {
  if (!statusBar) return;
  if (!document || !diagnostics || !core) {
    statusBar.hide();
    return;
  }
  const ext = adapter.extensionForDocument(document.fileName || "", document.languageId);
  const cfg = vscode.workspace.getConfiguration("bidiLens", document.uri);
  if (!ext || !SUPPORTED_SCHEMES.has(document.uri.scheme) || !cfg.get("enable", true)) {
    statusBar.hide();
    return;
  }
  const i18n = core.BidiLens.i18n;
  const locale = adapter.resolveLocale(cfg.get("language", "auto"), vscode.env.language || "en", null);
  const count = (diagnostics.get(document.uri) || []).length;
  statusBar.text = count > 0
    ? "$(warning) " + i18n.t(locale, "vscode.statusCount", { n: count })
    : "$(check) " + i18n.t(locale, "vscode.statusClean");
  statusBar.tooltip = i18n.t(locale, "vscode.statusTooltip");
  statusBar.command = "workbench.actions.view.problems";
  statusBar.show();
}

function updateHelpBar() {
  if (!helpBar || !core) return;
  const cfg = vscode.workspace.getConfiguration("bidiLens");
  const locale = adapter.resolveLocale(cfg.get("language", "auto"), vscode.env.language || "en", null);
  const i18n = core.BidiLens.i18n;
  helpBar.text = i18n.t(locale, "vscode.helpLabel");
  helpBar.tooltip = i18n.t(locale, "vscode.helpTooltip");
  helpBar.command = "bidiLens.openDocs";
  helpBar.show();
}

async function openDocsCommand() {
  const cfg = vscode.workspace.getConfiguration("bidiLens");
  const locale = adapter.resolveLocale(cfg.get("language", "auto"), vscode.env.language || "en", null);
  return vscode.env.openExternal(vscode.Uri.parse(docsHomeUrl(locale)));
}

async function scanWorkspaceCommand() {
  if (!core) return;
  const uris = await vscode.workspace.findFiles(
    "**/*.{html,htm,xhtml,css,md,mdx,vue,svelte,jsx,tsx}",
    "**/{node_modules,.git,.hg,.svn,dist,build,.next,out,coverage,.cache,.turbo,.parcel-cache,vendor}/**",
    5000
  );
  const nextScanned = [];
  let total = 0;
  let filesScanned = 0;

  await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: "Bidi Lens: scanning workspace",
    cancellable: true
  }, async (progress, token) => {
    for (let i = 0; i < uris.length; i++) {
      if (token.isCancellationRequested) break;
      const uri = uris[i];
      const openDoc = findOpenDocument(uri.toString());
      let text;
      let fileName;
      let languageId;
      if (openDoc) {
        text = openDoc.getText();
        fileName = openDoc.fileName || "";
        languageId = openDoc.languageId;
      } else {
        try {
          const bytes = await vscode.workspace.fs.readFile(uri);
          text = new TextDecoder("utf-8").decode(bytes);
        } catch (err) {
          continue;
        }
        fileName = uri.fsPath || uri.path;
        languageId = "";
      }
      const ext = adapter.extensionForDocument(fileName, languageId);
      if (!ext) continue;
      const cfg = vscode.workspace.getConfiguration("bidiLens", uri);
      if (!cfg.get("enable", true)) continue;
      const config = await resolveConfig(uri, cfg);
      const findings = core.lintByExt(text, ext, config.rules, {
        file: fileName,
        fixRanges: config.fixRanges
      });
      const doc = openDoc || pseudoDocument(uri, text);
      diagnostics.set(uri, findings.map((finding) => toVsDiagnostic(doc, finding, config)));
      nextScanned.push(uri);
      filesScanned++;
      total += findings.length;
      if (i % 25 === 0) progress.report({ message: (i + 1) + "/" + uris.length });
    }
  });

  for (const oldUri of workspaceScanUris) {
    if (!nextScanned.some((uri) => uri.toString() === oldUri.toString()) &&
        !findOpenDocument(oldUri.toString())) {
      diagnostics.delete(oldUri);
    }
  }
  workspaceScanUris = nextScanned;

  const cfg = vscode.workspace.getConfiguration("bidiLens");
  const i18n = core.BidiLens.i18n;
  const locale = adapter.resolveLocale(cfg.get("language", "auto"), vscode.env.language || "en", null);
  vscode.window.showInformationMessage(
    i18n.t(locale, "vscode.workspaceScanned", { files: filesScanned, findings: total })
  );
}

async function activate(context) {
  core = await loadCore();
  diagnostics = vscode.languages.createDiagnosticCollection("bidiLens");
  output = vscode.window.createOutputChannel("Bidi Lens");
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "workbench.actions.view.problems";
  helpBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  helpBar.command = "bidiLens.openDocs";
  context.subscriptions.push(diagnostics, output, statusBar, helpBar);

  const selector = [
    { language: "html" },
    { language: "css" },
    { language: "markdown" },
    { language: "vue" },
    { language: "svelte" },
    { language: "javascriptreact" },
    { language: "typescriptreact" },
    { pattern: "**/*.{html,htm,xhtml,css,md,mdx,vue,svelte,jsx,tsx}" }
  ];
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      selector,
      { provideCodeActions: provideCodeActions },
      {
        providedCodeActionKinds: [
          vscode.CodeActionKind.QuickFix,
          vscode.CodeActionKind.SourceFixAll.append("bidiLens")
        ]
      }
    ),
    vscode.commands.registerCommand("bidiLens.fixAll", fixAllCommand),
    vscode.commands.registerCommand("bidiLens.applyFix", applyFixCommand),
    vscode.commands.registerCommand("bidiLens.scanWorkspace", scanWorkspaceCommand),
    vscode.commands.registerCommand("bidiLens.openDocs", openDocsCommand),
    vscode.workspace.onDidOpenTextDocument((document) => schedule(document, 0)),
    vscode.workspace.onDidChangeTextDocument((event) => schedule(event.document, DEBOUNCE_MS)),
    vscode.workspace.onDidSaveTextDocument((document) => schedule(document, 0)),
    vscode.workspace.onDidCloseTextDocument(onCloseDocument),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      updateStatusBar(editor && editor.document);
      updateHelpBar();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("bidiLens")) {
        relintAll(0);
        if (vscode.window.activeTextEditor) updateStatusBar(vscode.window.activeTextEditor.document);
        updateHelpBar();
      }
    })
  );

  const watcher = vscode.workspace.createFileSystemWatcher("**/bidi-lens.config.json");
  const onConfigFile = () => {
    configErrors.clear();
    relintAll(50);
  };
  context.subscriptions.push(
    watcher,
    watcher.onDidChange(onConfigFile),
    watcher.onDidCreate(onConfigFile),
    watcher.onDidDelete(onConfigFile)
  );

  for (const document of vscode.workspace.textDocuments) schedule(document, 0);
  if (vscode.window.activeTextEditor) updateStatusBar(vscode.window.activeTextEditor.document);
  updateHelpBar();
}

function deactivate() {
  for (const handle of timers.values()) clearTimeout(handle);
  timers.clear();
  workspaceScanUris = [];
  statusBar = null;
  helpBar = null;
  core = null;
  diagnostics = null;
  output = null;
}

module.exports = { activate, deactivate };
