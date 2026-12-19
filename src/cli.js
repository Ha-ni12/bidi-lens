import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { BidiLens } from "./core/browser.js";
import { lintHtml } from "./core/html.js";
import { lintCss } from "./core/css.js";
import { applyRuleConfig, fixSource } from "./core/fix.js";
import { formatPretty } from "./format/pretty.js";
import { formatJson } from "./format/json.js";

const VERSION = JSON.parse(
  fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")
).version;

const EXTENSIONS = new Set([".html", ".htm", ".xhtml", ".css"]);

const DEFAULT_IGNORES = new Set([
  "node_modules", ".git", ".hg", ".svn", "dist", "build", ".next", "out",
  "coverage", ".cache", ".turbo", ".parcel-cache", "vendor"
]);

function usage() {
  return `bidi-lens ${VERSION}
Content-level bidi checks for HTML and CSS.

Usage:
  bidi-lens [paths...] [options]

Options:
  --fix                rewrite files, applying every safe fix
  --fix-dry-run        show what --fix would change, without writing
  --json               machine-readable output
  --lang <en|ar>       output language: English (default) or Arabic
  --quiet              only show errors
  --max-warnings <n>   exit 1 when warnings exceed n
  --ignore <name>      skip a directory, path, or glob (repeatable)
  --config <file>      config file (default: bidi-lens.config.json)
  --no-color           plain output
  --color              force color even when piped
  -h, --help           show this help
  -v, --version        print the version

Rules:
  page-direction, rtl-block-ltr, unisolated-token, flipped-range,
  flipped-number, bidi-controls, bidi-override, invalid-dir, physical-css

  (rtl-text-align is reported by the browser extension only: it needs the
  computed text-align of a rendered block.)

Auto-fixed by --fix:
  unisolated-token, flipped-range, flipped-number (wrapped in <bdi dir="ltr">
  or LRI/PDI inside attributes), bidi-controls (closed or removed),
  rtl-block-ltr and page-direction without dir (adds dir="rtl"), invalid-dir
  (removed), physical-css (logical equivalents).

  Left for manual review: bidi-override, page-direction with an explicit
  dir="ltr" on <html>, and rtl-text-align.

Examples:
  bidi-lens .
  bidi-lens ar/ --fix
  bidi-lens dist --fix-dry-run
  bidi-lens dist --max-warnings 0 --json`;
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
    quiet: false,
    fix: false,
    fixDryRun: false,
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

  return opts;
}

function normalizeRuleValue(value) {
  const v = String(value).toLowerCase();
  if (v === "off" || v === "0" || v === "false") return "off";
  if (v === "warning" || v === "warn" || v === "1") return "warning";
  if (v === "error" || v === "2") return "error";
  return null;
}

function loadConfig(opts) {
  const file = opts.config
    ? path.resolve(opts.config)
    : path.join(process.cwd(), "bidi-lens.config.json");

  if (!opts.config && !fs.existsSync(file)) {
    return { ignores: [], rules: {}, maxWarnings: -1, language: null };
  }

  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw usageError(`Cannot read config ${file}: ${err.message}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw usageError(`Config ${file} must be a JSON object`);
  }

  const ignores = Array.isArray(data.ignore) ? data.ignore.map(String) : [];
  const rules = {};
  if (data.rules && typeof data.rules === "object") {
    for (const [rule, value] of Object.entries(data.rules)) {
      const normalized = normalizeRuleValue(value);
      if (!normalized) {
        throw usageError(`Unknown severity for rule "${rule}": ${value}`);
      }
      if (!Object.prototype.hasOwnProperty.call(BidiLens.rules.RULE_META, rule)) {
        throw usageError(
          `Unknown rule "${rule}". Valid rules: ${Object.keys(BidiLens.rules.RULE_META).join(", ")}`
        );
      }
      rules[rule] = normalized;
    }
  }

  let language = null;
  if (data.language != null) {
    if (data.language !== "en" && data.language !== "ar") {
      throw usageError(`language must be "en" or "ar", got "${data.language}"`);
    }
    language = data.language;
  }

  let maxWarnings = -1;
  if (data.maxWarnings != null) {
    const n = Number(data.maxWarnings);
    if (!Number.isFinite(n) || n < -1) {
      throw usageError("maxWarnings must be -1 or a non-negative number");
    }
    maxWarnings = n;
  }

  return { ignores, rules, maxWarnings, language };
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

function discover(inputs, ignores) {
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
        if (EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(full);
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
  const inputs = opts.paths.length ? opts.paths : ["."];

  let files;
  try {
    files = discover(inputs, ignores);
  } catch (err) {
    console.error(`bidi-lens: ${err.message}`);
    return 2;
  }

  if (!files.length) {
    console.log("bidi-lens: no HTML or CSS files found.");
    return 0;
  }

  const results = [];
  let writeFailed = false;
  for (const file of files) {
    let source;
    try {
      source = fs.readFileSync(file, "utf8");
    } catch (err) {
      console.error(`bidi-lens: cannot read ${file}: ${err.message}`);
      continue;
    }

    const ext = path.extname(file).toLowerCase();
    const fixMode = opts.fix || opts.fixDryRun;
    let findings;
    let fixes = [];
    let fixedSource = source;

    if (fixMode) {
      const fixed = fixSource(source, ext, config.rules);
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
          const raw = ext === ".css" ? lintCss(source, { file }) : lintHtml(source, { file });
          findings = applyRuleConfig(raw, config.rules);
        }
      }
    } else {
      const raw = ext === ".css" ? lintCss(source, { file }) : lintHtml(source, { file });
      findings = applyRuleConfig(raw, config.rules);
    }

    results.push({
      file: displayPath(file),
      findings,
      fixes
    });
  }

  const color = opts.color === true
    ? true
    : opts.color === false
      ? false
      : !process.env.NO_COLOR && !!process.stdout.isTTY;

  if (opts.json) {
    console.log(formatJson(results, { version: VERSION, locale }));
  } else {
    console.log(formatPretty(results, {
      color,
      quiet: opts.quiet,
      fixMode: opts.fix || opts.fixDryRun,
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
