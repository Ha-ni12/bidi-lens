import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { lintHtml } from "./core/html.js";
import { lintCss } from "./core/css.js";
import { lintTrojan } from "./core/trojan.js";
import { applyRuleConfig, fixSource, lintByExt } from "./core/fix.js";
import { parseConfigText } from "./core/config.js";
import { createBaseline, parseBaseline, applyBaseline } from "./core/baseline.js";
import { formatPretty } from "./format/pretty.js";
import { formatJson } from "./format/json.js";
import { formatSarif } from "./format/sarif.js";

const VERSION = JSON.parse(
  fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")
).version;

const EXTENSIONS = new Set([
  ".html", ".htm", ".xhtml", ".css",
  ".md", ".mdx", ".vue", ".svelte", ".jsx", ".tsx"
]);

const DEFAULT_IGNORES = new Set([
  "node_modules", ".git", ".hg", ".svn", "dist", "build", ".next", "out",
  "coverage", ".cache", ".turbo", ".parcel-cache", "vendor"
]);

function usage() {
  return `bidi-lens ${VERSION}
Content-level bidi checks for HTML, CSS, Markdown and JSX/TSX.

Usage:
  bidi-lens [paths...] [options]

Options:
  --fix                rewrite files, applying every safe fix
  --fix-dry-run        show what --fix would change, without writing
  --fix-ranges         with --fix, also isolate neutral-dash ranges to LTR
  --json               machine-readable JSON output
  --sarif              SARIF 2.1.0 output (for GitHub code scanning)
  --baseline <file>    suppress findings recorded in a baseline file
  --update-baseline <file>  write current findings to a baseline file
  --changed-only       only lint files changed in git
  --since <ref>        git ref for --changed-only (default HEAD; implies it)
  --trojan-source      scan any file for hidden bidi controls (security)
  --lang <en|ar>       output language: English (default) or Arabic
  --quiet              only show errors
  --max-warnings <n>   exit 1 when warnings exceed n
  --ignore <name>      skip a directory, path, or glob (repeatable)
  --config <file>      config file (default: bidi-lens.config.json)
  --no-color           plain output
  --color              force color even when piped
  -h, --help           show this help
  -v, --version        print the version

Files: .html, .htm, .xhtml, .css, .md, .mdx, .vue, .svelte, .jsx, .tsx

Rules:
  page-direction, rtl-block-ltr, unisolated-token, flipped-range,
  flipped-number, bidi-controls, bidi-override, invalid-dir, physical-css

  (rtl-text-align is reported by the browser extension only: it needs the
  computed text-align of a rendered block.)

Auto-fixed by --fix:
  unisolated-token, flipped-number (wrapped in <bdi dir="ltr"> or LRI/PDI
  inside attributes), bidi-controls (closed or removed), rtl-block-ltr and
  page-direction without dir (adds dir="rtl"), invalid-dir (removed),
  physical-css (logical equivalents).

  Left for manual review: bidi-override, flipped-range (with a neutral dash
  the range follows the paragraph direction; isolating it to LTR is a
  convention choice — enable with --fix-ranges or config "fixRanges": true),
  page-direction with an explicit dir="ltr" on <html>, and rtl-text-align.

Inline suppression:
  <!-- bidi-lens-disable-next-line [rules] -->   (HTML, Markdown, Vue, Svelte)
  /* bidi-lens-disable-next-line [rules] */     (CSS)
  {/* bidi-lens-disable-next-line [rules] */}   (JSX/TSX)
  Also -disable, -disable-line and a matching bidi-lens-enable.

Examples:
  bidi-lens .
  bidi-lens ar/ --fix
  bidi-lens dist --fix-dry-run
  bidi-lens dist --max-warnings 0 --json
  bidi-lens . --changed-only --since origin/main --sarif
  bidi-lens . --baseline bidi-lens.baseline.json`;
}

function usageError(message) {
  const err = new Error(message);
  err.usage = true;
  return err;
}

function parseArgs(argv) {
  const opts = {
    paths: [],
    json: false,
    sarif: false,
    quiet: false,
    fix: false,
    fixDryRun: false,
    fixRanges: false,
    baseline: null,
    updateBaseline: null,
    changedOnly: false,
    since: null,
    trojanSource: false,
    color: null,
    maxWarnings: null,
    ignores: [],
    config: null,
    lang: null,
    help: false,
    version: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === "--") {
      opts.paths.push(...argv.slice(i + 1));
      break;
    }
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      opts.version = true;
      continue;
    }
    if (arg === "--json") {
      opts.json = true;
      continue;
    }
    if (arg === "--sarif") {
      opts.sarif = true;
      continue;
    }
    if (arg === "--quiet") {
      opts.quiet = true;
      continue;
    }
    if (arg === "--fix") {
      opts.fix = true;
      continue;
    }
    if (arg === "--fix-dry-run") {
      opts.fixDryRun = true;
      continue;
    }
    if (arg === "--fix-ranges") {
      opts.fixRanges = true;
      continue;
    }
    if (arg === "--changed-only") {
      opts.changedOnly = true;
      continue;
    }
    if (arg === "--trojan-source") {
      opts.trojanSource = true;
      continue;
    }
    if (arg === "--since" || arg.startsWith("--since=")) {
      const value = arg === "--since" ? argv[++i] : arg.split("=")[1];
      if (!value) throw usageError("--since needs a git ref");
      opts.since = value;
      opts.changedOnly = true;
      continue;
    }
    if (arg === "--baseline" || arg.startsWith("--baseline=")) {
      const value = arg === "--baseline" ? argv[++i] : arg.split("=")[1];
      if (!value) throw usageError("--baseline needs a file");
      opts.baseline = value;
      continue;
    }
    if (arg === "--update-baseline" || arg.startsWith("--update-baseline=")) {
      const value = arg === "--update-baseline" ? argv[++i] : arg.split("=")[1];
      if (!value) throw usageError("--update-baseline needs a file");
      opts.updateBaseline = value;
      continue;
    }
    if (arg === "--no-color") {
      opts.color = false;
      continue;
    }
    if (arg === "--color") {
      opts.color = true;
      continue;
    }
    if (arg === "--max-warnings" || arg.startsWith("--max-warnings=")) {
      const raw = arg === "--max-warnings" ? argv[++i] : arg.split("=")[1];
      if (raw == null || raw === "") throw usageError("--max-warnings needs a number");
      const value = Number(raw);
      if (!Number.isFinite(value) || value < -1) {
        throw usageError(`--max-warnings must be -1 or a non-negative number, got "${raw}"`);
      }
      opts.maxWarnings = value;
      continue;
    }
    if (arg === "--ignore" || arg.startsWith("--ignore=")) {
      const value = arg === "--ignore" ? argv[++i] : arg.split("=")[1];
      if (!value) throw usageError("--ignore needs a name");
      opts.ignores.push(value);
      continue;
    }
    if (arg === "--config" || arg.startsWith("--config=")) {
      const value = arg === "--config" ? argv[++i] : arg.split("=")[1];
      if (!value) throw usageError("--config needs a file");
      opts.config = value;
      continue;
    }
    if (arg === "--lang" || arg.startsWith("--lang=")) {
      const value = arg === "--lang" ? argv[++i] : arg.split("=")[1];
      if (value !== "en" && value !== "ar") {
        throw usageError(`--lang must be "en" or "ar", got "${value == null ? "" : value}"`);
      }
      opts.lang = value;
      continue;
    }
    if (arg.startsWith("-")) {
      throw usageError(`Unknown option: ${arg}`);
    }
    opts.paths.push(arg);
  }

  if (opts.json && opts.sarif) {
    throw usageError("--json and --sarif cannot be combined");
  }
  if (opts.trojanSource && (opts.fix || opts.fixDryRun)) {
    throw usageError("--trojan-source cannot be combined with --fix or --fix-dry-run");
  }
  if (opts.baseline && opts.updateBaseline) {
    throw usageError("--baseline and --update-baseline cannot be combined");
  }
  return opts;
}

function loadConfig(opts) {
  const file = opts.config
    ? path.resolve(opts.config)
    : path.join(process.cwd(), "bidi-lens.config.json");

  if (!opts.config && !fs.existsSync(file)) {
    return { ignores: [], rules: {}, maxWarnings: -1, language: null, fixRanges: false, baseline: null };
  }

  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    throw usageError(`Cannot read config ${file}: ${err.message}`);
  }
  try {
    return parseConfigText(text);
  } catch (err) {
    throw usageError(`Cannot read config ${file}: ${err.message}`);
  }
}

function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        out += ".*";
        i++;
      } else {
        out += "[^/]*";
      }
    } else if ("\\^$+.()|{}[]".includes(ch)) {
      out += "\\" + ch;
    } else {
      out += ch;
    }
  }
  return new RegExp("^" + out + "$");
}

function makeIgnoreMatcher(patterns) {
  const rules = patterns.map((pattern) => {
    const normalized = pattern.replace(/\\/g, "/").replace(/^\.\//, "");
    if (normalized.includes("*")) {
      return { glob: globToRegExp(normalized) };
    }
    if (normalized.includes("/")) {
      return { prefix: normalized.replace(/\/+$/, "") };
    }
    return { name: normalized };
  });

  return function isIgnored(relativePath, name) {
    if (DEFAULT_IGNORES.has(name)) return true;
    for (const rule of rules) {
      if (rule.glob) {
        if (rule.glob.test(relativePath) || rule.glob.test(name)) return true;
      } else if (rule.prefix) {
        if (relativePath === rule.prefix || relativePath.startsWith(rule.prefix + "/")) {
          return true;
        }
      } else if (rule.name) {
        if (name === rule.name || relativePath.split("/").includes(rule.name)) {
          return true;
        }
      }
    }
    return false;
  };
}

function discover(inputs, ignores, anyFile = false) {
  const isIgnored = makeIgnoreMatcher(ignores);
  const files = [];

  function walk(dir, root) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      throw usageError(`Cannot read directory ${dir}: ${err.message}`);
    }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const relative = path.relative(root, full).split(path.sep).join("/");

      if (entry.isDirectory()) {
        if (entry.name.startsWith(".")) continue;
        if (isIgnored(relative, entry.name)) continue;
        walk(full, root);
      } else if (entry.isFile()) {
        if (isIgnored(relative, entry.name)) continue;
        if (anyFile || EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(full);
      }
    }
  }

  for (const input of inputs) {
    const resolved = path.resolve(input);
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw usageError(`No such file or directory: ${input}`);
    }

    if (stat.isDirectory()) {
      walk(resolved, resolved);
    } else if (stat.isFile()) {
      files.push(resolved);
    }
  }

  const seen = new Set();
  return files
    .filter((file) => {
      const key = path.resolve(file).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.localeCompare(b));
}

function displayPath(file) {
  const relative = path.relative(process.cwd(), file);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join("/");
  }
  return file;
}

function countSeverities(results) {
  let errors = 0;
  let warnings = 0;
  for (const result of results) {
    for (const finding of result.findings) {
      if (finding.severity === "error") errors++;
      else if (finding.severity === "warning") warnings++;
    }
  }
  return { errors, warnings };
}

function changedFiles(cwd, ref) {
  const run = (args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  const diff = run(["diff", "--name-only", "--diff-filter=ACMR", ref]);
  if (diff.error) throw usageError("--changed-only needs git on PATH");
  if (diff.status !== 0) {
    throw usageError(`--since ${ref}: ${(diff.stderr || "").trim() || "git diff failed"}`);
  }
  const untracked = run(["ls-files", "--others", "--exclude-standard"]);
  const names = new Set();
  for (const line of String(diff.stdout || "").split(/\r?\n/)) {
    if (line.trim()) names.add(path.resolve(cwd, line.trim()));
  }
  if (untracked.status === 0) {
    for (const line of String(untracked.stdout || "").split(/\r?\n/)) {
      if (line.trim()) names.add(path.resolve(cwd, line.trim()));
    }
  }
  return names;
}

function isBinary(buffer) {
  const limit = Math.min(buffer.length, 8000);
  for (let i = 0; i < limit; i++) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

export async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`bidi-lens: ${err.message}`);
    console.error(usage());
    return 2;
  }

  if (opts.help) {
    console.log(usage());
    return 0;
  }
  if (opts.version) {
    console.log(VERSION);
    return 0;
  }

  let config;
  try {
    config = loadConfig(opts);
  } catch (err) {
    console.error(`bidi-lens: ${err.message}`);
    return 2;
  }

  const ignores = config.ignores.concat(opts.ignores);
  const maxWarnings = opts.maxWarnings != null ? opts.maxWarnings : config.maxWarnings;
  const locale = opts.lang || config.language || "en";
  const fixRanges = !!(opts.fixRanges || config.fixRanges);
  const inputs = opts.paths.length ? opts.paths : ["."];

  let files;
  try {
    files = discover(inputs, ignores, opts.trojanSource);
    if (opts.changedOnly) {
      const changed = changedFiles(process.cwd(), opts.since || "HEAD");
      files = files.filter((file) => changed.has(path.resolve(file)));
    }
  } catch (err) {
    console.error(`bidi-lens: ${err.message}`);
    return 2;
  }

  if (!files.length) {
    console.log(opts.trojanSource
      ? "bidi-lens: no files found."
      : "bidi-lens: no HTML, CSS, Markdown or JSX files found.");
    return 0;
  }

  let results = [];
  let writeFailed = false;
  const fixMode = opts.fix || opts.fixDryRun;

  for (const file of files) {
    let source;
    if (opts.trojanSource) {
      let buffer;
      try {
        buffer = fs.readFileSync(file);
      } catch (err) {
        console.error(`bidi-lens: cannot read ${file}: ${err.message}`);
        continue;
      }
      if (isBinary(buffer)) continue;
      source = buffer.toString("utf8");
    } else {
      try {
        source = fs.readFileSync(file, "utf8");
      } catch (err) {
        console.error(`bidi-lens: cannot read ${file}: ${err.message}`);
        continue;
      }
    }

    const ext = path.extname(file).toLowerCase();
    const lintOptions = { file, fixRanges };
    let findings;
    let fixes = [];
    let fixedSource = source;

    if (opts.trojanSource) {
      findings = applyRuleConfig(lintTrojan(source), config.rules);
    } else if (fixMode) {
      const fixed = fixSource(source, ext, config.rules, lintOptions);
      fixedSource = fixed.source;
      findings = fixed.remaining;
      fixes = fixed.applied;
      if (opts.fix && !opts.fixDryRun && fixedSource !== source) {
        try {
          fs.writeFileSync(file, fixedSource, "utf8");
        } catch (err) {
          // Report the file as it actually is on disk, and fail the run so CI
          // does not believe the fixes landed.
          console.error(`bidi-lens: cannot write ${file}: ${err.message}`);
          writeFailed = true;
          fixes = [];
          findings = lintByExt(source, ext, config.rules, lintOptions);
        }
      }
    } else {
      findings = lintByExt(source, ext, config.rules, lintOptions);
    }

    results.push({
      file: displayPath(file),
      findings,
      fixes
    });
  }

  const updateBaselineFile = opts.updateBaseline ? path.resolve(opts.updateBaseline) : null;
  const baselineFile = opts.baseline
    ? path.resolve(opts.baseline)
    : (config.baseline ? path.resolve(config.baseline) : null);

  if (updateBaselineFile) {
    const baseline = createBaseline(results);
    try {
      fs.writeFileSync(updateBaselineFile, JSON.stringify(baseline, null, 2) + "\n", "utf8");
    } catch (err) {
      console.error(`bidi-lens: cannot write baseline ${updateBaselineFile}: ${err.message}`);
      return 2;
    }
    const counts = new Map(Object.entries(baseline.findings));
    results = applyBaseline(results, counts);
    console.error(`bidi-lens: wrote baseline ${displayPath(updateBaselineFile)}`);
  } else if (baselineFile) {
    let baselineText;
    try {
      baselineText = fs.readFileSync(baselineFile, "utf8");
    } catch (err) {
      console.error(`bidi-lens: cannot read baseline ${baselineFile}: ${err.message}`);
      return 2;
    }
    try {
      results = applyBaseline(results, parseBaseline(baselineText));
    } catch (err) {
      console.error(`bidi-lens: invalid baseline ${baselineFile}: ${err.message}`);
      return 2;
    }
  }

  const color = opts.color === true
    ? true
    : opts.color === false
      ? false
      : !process.env.NO_COLOR && !!process.stdout.isTTY;

  if (opts.sarif) {
    console.log(formatSarif(results, { version: VERSION, locale }));
  } else if (opts.json) {
    console.log(formatJson(results, { version: VERSION, locale }));
  } else {
    console.log(formatPretty(results, {
      color,
      quiet: opts.quiet,
      fixMode,
      dryRun: opts.fixDryRun,
      locale,
      version: VERSION
    }));
  }

  const { errors, warnings } = countSeverities(results);
  if (writeFailed) return 2;
  if (errors > 0) return 1;
  if (maxWarnings >= 0 && warnings > maxWarnings) return 1;
  return 0;
}
