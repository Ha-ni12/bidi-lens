/* Bidi Lens — inline suppression directives.
 *
 * HTML / Markdown comments:  bidi-lens-disable-next-line [rules]
 *                            bidi-lens-disable-line [rules]
 *                            bidi-lens-disable [rules] ... bidi-lens-enable
 * CSS block comments and JSX comments support the same directives; JSX also
 * accepts line comments. Rules are space/comma separated; omitted or "all"
 * suppresses every rule.
 */
const DIRECTIVE_RE = /^bidi-lens-(disable-next-line|disable-line|disable|enable)\b([^\n]*)/i;

function parseRuleList(rest) {
  const cleaned = String(rest || "").replace(/\*\/\s*$/, "").trim();
  if (!cleaned) return null;
  const parts = cleaned.split(/[\s,]+/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length || parts.some((part) => part.toLowerCase() === "all")) return null;
  return new Set(parts);
}

function lineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function lineOf(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function commentPatterns(kind) {
  if (kind === "css") return [/\/\*([\s\S]*?)\*\//g];
  if (kind === "jsx") {
    return [/\{\s*\/\*([\s\S]*?)\*\/\s*\}/g, /\/\/\s*(bidi-lens-[^\n]*)/g];
  }
  return [/<!--([\s\S]*?)-->/g];
}

function parseSuppressionRanges(source, kind = "html") {
  const directives = [];
  const starts = lineStarts(source);
  for (const pattern of commentPatterns(kind)) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(source)) !== null) {
      const content = match[1].replace(/^\s*\*+/gm, "").trim();
      const directive = DIRECTIVE_RE.exec(content);
      if (!directive) continue;
      const startLine = lineOf(starts, match.index);
      const endLine = lineOf(starts, match.index + Math.max(0, match[0].length - 1));
      directives.push({
        type: directive[1].toLowerCase(),
        rules: parseRuleList(directive[2]),
        startLine: startLine,
        endLine: endLine,
        order: match.index
      });
    }
  }
  if (!directives.length) return [];

  directives.sort((a, b) => a.order - b.order);
  const ranges = [];
  const active = [];

  function close(entry, endLine) {
    if (endLine >= entry.from) {
      ranges.push({ start: entry.from, end: endLine, rules: entry.rules });
    }
  }

  for (const item of directives) {
    if (item.type === "disable-line") {
      ranges.push({ start: item.startLine, end: item.startLine, rules: item.rules });
    } else if (item.type === "disable-next-line") {
      const line = item.endLine + 1;
      ranges.push({ start: line, end: line, rules: item.rules });
    } else if (item.type === "disable") {
      active.push({ from: item.endLine + 1, rules: item.rules });
    } else {
      for (let i = active.length - 1; i >= 0; i--) {
        const entry = active[i];
        const matches = !item.rules || !entry.rules ||
          [...item.rules].some((rule) => entry.rules.has(rule));
        if (!matches) continue;
        close(entry, item.startLine - 1);
        active.splice(i, 1);
      }
    }
  }
  for (const entry of active) {
    ranges.push({ start: entry.from, end: Infinity, rules: entry.rules });
  }
  return ranges;
}

function applySuppressions(findings, source, kind = "html") {
  if (!findings.length || !source) return findings;
  const ranges = parseSuppressionRanges(source, kind);
  if (!ranges.length) return findings;
  return findings.filter((finding) => !ranges.some((range) =>
    finding.line >= range.start &&
    finding.line <= range.end &&
    (!range.rules || range.rules.has(finding.rule))
  ));
}

export { parseSuppressionRanges, applySuppressions };
