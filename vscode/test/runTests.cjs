/* Bidi Lens ? integration tests that run inside the real VS Code extension
 * host (launched by scripts/test-vscode.mjs with temporary profile dirs).
 */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vscode = require("vscode");

const EXT_ID = process.env.BIDI_LENS_TEST_EXT_ID || "ha-ni12.bidi-lens";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const reportPath = process.env.BIDI_LENS_TEST_REPORT || "";

function report(data) {
  if (!reportPath) return;
  try {
    fs.appendFileSync(reportPath, JSON.stringify(data) + "\n");
  } catch {
    // The report file is diagnostic only; never fail a test over it.
  }
}

function ok(name) {
  console.log("  ok  " + name);
  report({ event: "step", name: name });
}

async function waitFor(fn, message, timeout = 15000, interval = 100, snapshot = null) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(interval);
  }
  let snapshotValue = null;
  if (snapshot) {
    try {
      snapshotValue = await snapshot();
    } catch (err) {
      snapshotValue = { error: String(err) };
    }
    report({ event: "debug", message: message, snapshot: snapshotValue });
  }
  throw new Error(
    "Timed out waiting for " + message + (lastError ? ": " + lastError.message : "") +
    (snapshotValue ? " snapshot=" + JSON.stringify(snapshotValue) : "")
  );
}

function codeValue(diagnostic) {
  if (!diagnostic || diagnostic.code == null) return null;
  return typeof diagnostic.code === "object" ? diagnostic.code.value : diagnostic.code;
}

function codesOf(diagnostics) {
  return diagnostics.map(codeValue);
}

function fullRange(doc) {
  const lastLine = Math.max(0, doc.lineCount - 1);
  return new vscode.Range(0, 0, lastLine, doc.lineAt(lastLine).text.length);
}

function assertNoStrayTags(text, label) {
  assert.equal(text.includes('<bdi dir="ltr"></bdi>'), false, label + ": no empty <bdi> pair");
  assert.equal(text.includes("</bdi></bdi>"), false, label + ": no doubled closing tag");
}

async function runChecks() {
  const ext = vscode.extensions.getExtension(EXT_ID);
  assert.ok(ext, "extension " + EXT_ID + " should be loaded");
  await ext.activate();
  const registered = await vscode.commands.getCommands(true);
  assert.ok(registered.includes("bidiLens.openDocs"), "documentation command is registered");

  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  assert.ok(folder, "test workspace folder should be open");
  const uriOf = (name) => vscode.Uri.joinPath(folder.uri, name);
  const pageUri = uriOf("page.html");
  const page2Uri = uriOf("page2.html");
  const settingsUri = uriOf("settings.html");
  const configUri = uriOf("config.html");
  const cssUri = uriOf("styles.css");
  const notesUri = uriOf("notes.txt");

  const cfg = vscode.workspace.getConfiguration("bidiLens");
  await cfg.update("language", "en", vscode.ConfigurationTarget.Global);

  /* 1. Diagnostics on page.html ------------------------------------------ */
  const pageDoc = await vscode.workspace.openTextDocument(pageUri);
  await vscode.window.showTextDocument(pageDoc);
  const diags = await waitFor(() => {
    const list = vscode.languages.getDiagnostics(pageUri);
    return list.length === 6 ? list : null;
  }, "6 diagnostics on page.html");
  assert.deepEqual(codesOf(diags).sort(), [
    "flipped-number",
    "flipped-range",
    "flipped-range",
    "unisolated-token",
    "unisolated-token",
    "unisolated-token"
  ]);
  for (const diagnostic of diags) {
    assert.equal(diagnostic.source, "Bidi Lens");
    assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Warning);
    assert.equal(diagnostic.range.isEmpty, false, "diagnostic range should not be empty");
    assert.equal(typeof diagnostic.code, "object");
    assert.match(diagnostic.code.target.toString(), /ha-ni12\.github\.io\/bidi-lens\/rules\.html#[a-z-]+$/);
    assert.equal(/undefined|\{token\}/.test(diagnostic.message), false, diagnostic.message);
  }
  const rangeDiag = diags.find((d) => codeValue(d) === "flipped-range");
  assert.match(rangeDiag.message, /uses a neutral dash/);
  assert.match(rangeDiag.message, /<bdi dir="ltr">/);
  ok("diagnostics on page.html (6 findings, ranges report-only)");

  /* 2. Quick Fix for the email; none for flipped-range ------------------- */
  const emailDiag = diags.find(
    (d) => codeValue(d) === "unisolated-token" && d.message.includes("user@example.com")
  );
  assert.ok(emailDiag, "email diagnostic exists");
  const actions = await vscode.commands.executeCommand(
    "vscode.executeCodeActionProvider", pageUri, emailDiag.range
  );
  const emailFix = actions.find(
    (a) => a.title === 'Bidi Lens: wrap user@example.com in <bdi dir="ltr">'
  );
  assert.ok(
    emailFix,
    "quick fix action for the email is offered; got: " + actions.map((a) => a.title).join(" | ")
  );
  assert.equal(emailFix.isPreferred, true);
  assert.equal(emailFix.command.command, "bidiLens.applyFix");
  assert.equal(
    await vscode.commands.executeCommand(emailFix.command.command, ...emailFix.command.arguments),
    true,
    "quick fix command applies"
  );
  await waitFor(
    () => pageDoc.getText().includes('<bdi dir="ltr">user@example.com</bdi>'),
    "email wrapped in <bdi>",
    15000, 100,
    () => ({ text: pageDoc.getText(), diags: codesOf(vscode.languages.getDiagnostics(pageUri)) })
  );
  await waitFor(
    () => vscode.languages.getDiagnostics(pageUri).length === 5,
    "5 diagnostics after the email quick fix",
    15000, 100,
    () => ({ text: pageDoc.getText(), diags: codesOf(vscode.languages.getDiagnostics(pageUri)) })
  );
  // Regression: VS Code's HTML auto-closing-tags hook must not inject a
  // stray </bdi> after the opening tag (TextEditor.edit avoids that shape).
  await sleep(500);
  assertNoStrayTags(pageDoc.getText(), "quick fix");
  assert.equal(vscode.languages.getDiagnostics(pageUri).length, 5, "no stray finding after the quick fix");

  const rangeActions = await vscode.commands.executeCommand(
    "vscode.executeCodeActionProvider", pageUri, rangeDiag.range
  );
  const rangeQuick = rangeActions.find((a) => a.title === 'Bidi Lens: wrap 1–9 in <bdi dir="ltr">');
  assert.ok(rangeQuick, "flipped-range offers an explicit convention quick fix");
  assert.notEqual(rangeQuick.isPreferred, true, "the range convention fix is not preferred");
  assert.equal(rangeQuick.command.command, "bidiLens.applyFix");
  const quickFixAll = rangeActions.find((a) => /Fix all safe issues/.test(a.title));
  assert.ok(quickFixAll, "fix-all action is offered alongside diagnostics");
  assert.equal(quickFixAll.command.command, "bidiLens.fixAll");
  ok("quick fix applies; flipped-range offers only a non-preferred convention fix");

  /* 3. Fix-all command --------------------------------------------------- */
  await vscode.window.showTextDocument(pageDoc);
  await vscode.commands.executeCommand("bidiLens.fixAll");
  const afterFixAll = await waitFor(() => {
    const text = pageDoc.getText();
    const remaining = vscode.languages.getDiagnostics(pageUri);
    if (text.includes('<bdi dir="ltr">+90 555 123 4567</bdi>') && remaining.length === 2) {
      return { text, remaining };
    }
    return null;
  }, "fix-all leaves only the two report-only ranges", 15000, 100, () => ({
    text: pageDoc.getText(),
    diags: codesOf(vscode.languages.getDiagnostics(pageUri))
  }));
  await sleep(500);
  const fixedText = pageDoc.getText();
  assert.equal(fixedText, afterFixAll.text, "fix-all text is stable after the HTML hook window");
  assertNoStrayTags(fixedText, "fix-all");
  assert.equal(fixedText.includes('<bdi dir="ltr">10–20</bdi>'), false, "ranges are not auto-fixed");
  assert.equal(
    (fixedText.match(/<bdi dir="ltr">1–9<\/bdi>/g) || []).length,
    1,
    "only the fixture's pre-isolated range remains"
  );
  assert.ok(codesOf(vscode.languages.getDiagnostics(pageUri)).every((c) => c === "flipped-range"));
  ok("fix-all command wraps tokens and leaves ranges alone");

  /* 4. Fix on save via source.fixAll.bidiLens ---------------------------- */
  const editorCfg = vscode.workspace.getConfiguration("editor");
  await editorCfg.update(
    "codeActionsOnSave",
    { "source.fixAll.bidiLens": "explicit" },
    vscode.ConfigurationTarget.Global
  );
  const page2Doc = await vscode.workspace.openTextDocument(page2Uri);
  await vscode.window.showTextDocument(page2Doc);
  await waitFor(
    () => vscode.languages.getDiagnostics(page2Uri).length === 6,
    "6 diagnostics on page2.html"
  );
  const sourceActions = await vscode.commands.executeCommand(
    "vscode.executeCodeActionProvider",
    page2Uri,
    fullRange(page2Doc),
    "source.fixAll.bidiLens"
  );
  const sourceFix = sourceActions.find(
    (a) => a.title === "Bidi Lens: Fix all safe issues in this file"
  );
  assert.ok(sourceFix, "source.fixAll.bidiLens action is offered");
  assert.equal(sourceFix.kind.value, "source.fixAll.bidiLens");
  assert.equal(sourceFix.command.command, "bidiLens.fixAll");
  const page2Editor = await vscode.window.showTextDocument(page2Doc);
  await page2Editor.edit((b) => b.insert(new vscode.Position(0, 0), " "));
  assert.equal(await page2Doc.save(), true, "saving page2.html succeeds");
  await waitFor(() => {
    const text = page2Doc.getText();
    const remaining = vscode.languages.getDiagnostics(page2Uri);
    return text.includes('<bdi dir="ltr">example.org</bdi>') && remaining.length === 2;
  }, "fix on save applies source.fixAll.bidiLens", 15000, 100, () => ({
    text: page2Doc.getText(),
    diags: codesOf(vscode.languages.getDiagnostics(page2Uri))
  }));
  await sleep(500);
  assertNoStrayTags(page2Doc.getText(), "fix on save");
  assert.equal(vscode.languages.getDiagnostics(page2Uri).length, 2, "fix on save is stable");
  const diskText = new TextDecoder("utf-8").decode(await vscode.workspace.fs.readFile(page2Uri));
  assert.ok(diskText.includes('<bdi dir="ltr">example.org</bdi>'), "fix on save is written to disk");
  assertNoStrayTags(diskText, "fix on save (disk)");
  assert.equal(page2Doc.isDirty, false, "fix on save leaves the document saved");
  await editorCfg.update("codeActionsOnSave", {}, vscode.ConfigurationTarget.Global);
  ok("source.fixAll.bidiLens action works on save");

  /* 5. Settings: per-rule severity and enable toggle --------------------- */
  const settingsDoc = await vscode.workspace.openTextDocument(settingsUri);
  await vscode.window.showTextDocument(settingsDoc);
  await waitFor(
    () => vscode.languages.getDiagnostics(settingsUri).length === 6,
    "6 diagnostics on settings.html"
  );
  await cfg.update(
    "rules",
    { "flipped-range": "off", "unisolated-token": "error" },
    vscode.ConfigurationTarget.Global
  );
  const filtered = await waitFor(() => {
    const list = vscode.languages.getDiagnostics(settingsUri);
    return list.length === 4 ? list : null;
  }, "4 diagnostics after rule settings");
  assert.equal(filtered.some((d) => codeValue(d) === "flipped-range"), false);
  assert.ok(
    filtered
      .filter((d) => codeValue(d) === "unisolated-token")
      .every((d) => d.severity === vscode.DiagnosticSeverity.Error),
    "unisolated-token is promoted to error"
  );
  await cfg.update("enable", false, vscode.ConfigurationTarget.Global);
  await waitFor(
    () => vscode.languages.getDiagnostics(settingsUri).length === 0,
    "0 diagnostics when disabled"
  );
  await cfg.update("enable", true, vscode.ConfigurationTarget.Global);
  await waitFor(
    () => vscode.languages.getDiagnostics(settingsUri).length === 4,
    "diagnostics return when re-enabled"
  );
  await cfg.update("rules", {}, vscode.ConfigurationTarget.Global);
  await waitFor(
    () => vscode.languages.getDiagnostics(settingsUri).length === 6,
    "6 diagnostics after resetting rules"
  );
  ok("settings: rules off/error and enable toggle");

  /* 6. Arabic localization ----------------------------------------------- */
  await cfg.update("language", "ar", vscode.ConfigurationTarget.Global);
  const arabic = await waitFor(() => {
    const list = vscode.languages.getDiagnostics(settingsUri);
    return list.length === 6 && /[\u0600-\u06FF]/.test(list[0].message) ? list : null;
  }, "Arabic diagnostics");
  assert.match(arabic[0].message, /1–9/);
  const arabicEmailDiag = arabic.find(
    (d) => codeValue(d) === "unisolated-token" && d.message.includes("user@example.com")
  );
  assert.ok(arabicEmailDiag, "Arabic email diagnostic exists");
  const arabicActions = await vscode.commands.executeCommand(
    "vscode.executeCodeActionProvider", settingsUri, arabicEmailDiag.range
  );
  assert.ok(
    arabicActions.some((a) => /[\u0600-\u06FF]/.test(a.title) && a.title.includes("user@example.com")),
    "Arabic quick-fix title"
  );
  await cfg.update("language", "en", vscode.ConfigurationTarget.Global);
  await waitFor(() => {
    const list = vscode.languages.getDiagnostics(settingsUri);
    return list.length === 6 && /uses a neutral dash/.test(list[0].message);
  }, "English diagnostics restored");
  ok("Arabic localization for diagnostics and quick fixes");

  /* 7. bidi-lens.config.json in the workspace root ----------------------- */
  const configFile = uriOf("bidi-lens.config.json");
  await vscode.workspace.fs.writeFile(
    configFile,
    Buffer.from(JSON.stringify({ rules: { "flipped-range": "off", "flipped-number": "off" } }), "utf8")
  );
  const configDoc = await vscode.workspace.openTextDocument(configUri);
  await vscode.window.showTextDocument(configDoc);
  await waitFor(
    () => vscode.languages.getDiagnostics(configUri).length === 3,
    "config.html uses the workspace config file (3 findings)"
  );
  await cfg.update("rules", { "unisolated-token": "off" }, vscode.ConfigurationTarget.Global);
  await waitFor(
    () => vscode.languages.getDiagnostics(configUri).length === 0,
    "VS Code settings override the config file (0 findings)"
  );
  await cfg.update("rules", {}, vscode.ConfigurationTarget.Global);
  await waitFor(
    () => vscode.languages.getDiagnostics(configUri).length === 3,
    "config file applies again after clearing settings"
  );
  await vscode.workspace.fs.writeFile(
    configFile,
    Buffer.from(JSON.stringify({ rules: { "unisolated-token": "off" } }), "utf8")
  );
  await waitFor(
    () => vscode.languages.getDiagnostics(settingsUri).length === 3,
    "config file change re-lints already-open docs"
  );
  await vscode.workspace.fs.delete(configFile);
  await waitFor(
    () => vscode.languages.getDiagnostics(settingsUri).length === 6,
    "deleting the config file restores defaults"
  );
  ok("bidi-lens.config.json read, overridden by settings, watched for changes");

  /* 8. CSS diagnostics and fix-all --------------------------------------- */
  const cssDoc = await vscode.workspace.openTextDocument(cssUri);
  await vscode.window.showTextDocument(cssDoc);
  const cssDiags = await waitFor(() => {
    const list = vscode.languages.getDiagnostics(cssUri);
    return list.length === 8 ? list : null;
  }, "8 CSS diagnostics on styles.css");
  assert.ok(cssDiags.every((d) => codeValue(d) === "physical-css"));
  await vscode.commands.executeCommand("bidiLens.fixAll");
  await waitFor(() => {
    return cssDoc.getText().includes("margin-inline-end: 12px;") &&
      vscode.languages.getDiagnostics(cssUri).length === 0;
  }, "CSS fix-all rewrites physical properties and clears diagnostics");
  ok("CSS diagnostics and fix-all");

  /* 9. fixRanges setting and explicit range quick fix -------------------- */
  const rangeUri = uriOf("range.html");
  await vscode.workspace.fs.writeFile(
    rangeUri,
    Buffer.from('<html lang="ar" dir="rtl"><body><p>المدة 1–9 دقائق.</p></body></html>', "utf8")
  );
  const rangeDoc = await vscode.workspace.openTextDocument(rangeUri);
  await vscode.window.showTextDocument(rangeDoc);
  const rangeOnly = await waitFor(() => {
    const list = vscode.languages.getDiagnostics(rangeUri);
    return list.length === 1 ? list : null;
  }, "1 range diagnostic on range.html");
  const beforeActions = await vscode.commands.executeCommand(
    "vscode.executeCodeActionProvider", rangeUri, rangeOnly[0].range
  );
  const conventionFix = beforeActions.find((a) => a.title === 'Bidi Lens: wrap 1–9 in <bdi dir="ltr">');
  assert.ok(conventionFix, "range convention fix is offered");
  assert.notEqual(conventionFix.isPreferred, true, "range fix is not preferred by default");
  await cfg.update("fixRanges", true, vscode.ConfigurationTarget.Global);
  const preferredActions = await waitFor(async () => {
    const list = await vscode.commands.executeCommand(
      "vscode.executeCodeActionProvider", rangeUri, rangeOnly[0].range
    );
    const action = list.find((a) => a.title === 'Bidi Lens: wrap 1–9 in <bdi dir="ltr">');
    return action && action.isPreferred === true ? list : null;
  }, "range fix becomes preferred when bidiLens.fixRanges is on");
  assert.ok(preferredActions.length > 0);
  await vscode.window.showTextDocument(rangeDoc);
  await vscode.commands.executeCommand("bidiLens.fixAll");
  await waitFor(() => {
    return rangeDoc.getText().includes('<bdi dir="ltr">1–9</bdi>') &&
      vscode.languages.getDiagnostics(rangeUri).length === 0;
  }, "fix-all isolates the range when fixRanges is on");
  await cfg.update("fixRanges", false, vscode.ConfigurationTarget.Global);
  ok("fixRanges setting: explicit convention fix, then preferred and fixed by fix-all");

  /* 10. Workspace scan on closed files ----------------------------------- */
  const scanDir = uriOf("scan");
  await vscode.workspace.fs.createDirectory(scanDir);
  const scanHtml = uriOf("scan/a.html");
  const scanCss = uriOf("scan/b.css");
  const scanMd = uriOf("scan/readme.md");
  await vscode.workspace.fs.writeFile(scanHtml,
    Buffer.from('<html lang="ar" dir="rtl"><body><p>راسلنا على scan@example.com</p></body></html>', "utf8"));
  await vscode.workspace.fs.writeFile(scanCss,
    Buffer.from('[dir="rtl"] .x { margin-left: 1px; }\n', "utf8"));
  await vscode.workspace.fs.writeFile(scanMd,
    Buffer.from("راسلنا على md-scan@example.com\n", "utf8"));
  await vscode.commands.executeCommand("bidiLens.scanWorkspace");
  await waitFor(() => {
    return vscode.languages.getDiagnostics(scanHtml).length === 1 &&
      vscode.languages.getDiagnostics(scanCss).length === 1 &&
      vscode.languages.getDiagnostics(scanMd).length === 1;
  }, "workspace scan publishes diagnostics for closed HTML, CSS and Markdown files");
  assert.equal(vscode.languages.getDiagnostics(scanHtml)[0].code.value, "unisolated-token");
  assert.equal(vscode.languages.getDiagnostics(scanCss)[0].code.value, "physical-css");
  assert.equal(vscode.languages.getDiagnostics(scanMd)[0].code.value, "unisolated-token");
  ok("workspace scan covers closed HTML, CSS and Markdown files");

  /* 11. Unsupported file stays untouched --------------------------------- */
  const notesDoc = await vscode.workspace.openTextDocument(notesUri);
  await vscode.window.showTextDocument(notesDoc);
  await sleep(400);
  assert.equal(vscode.languages.getDiagnostics(notesUri).length, 0);
  ok("unsupported files are ignored");
}

async function run() {
  report({ event: "start" });
  try {
    await runChecks();
    report({ event: "done", ok: true });
  } catch (err) {
    report({ event: "error", message: err && err.stack ? err.stack : String(err) });
    throw err;
  }
}

module.exports = { run };
