/* Bidi Lens — baseline fingerprints.
 *
 * A baseline records existing findings by file, rule, detail (token/control/
 * CSS property) and normalized line text, with counts so duplicates work.
 * Line numbers are intentionally excluded so unrelated edits above a finding
 * do not invalidate it.
 */
export function fingerprint(file, finding) {
  const detail = finding.token || finding.control || finding.cssProp ||
    finding.dirValue || "";
  const lineText = String(finding.text || "").replace(/\s+/g, " ").trim();
  return [file, finding.rule, detail, lineText].join(" | ");
}

export function createBaseline(results) {
  const counts = {};
  for (const result of results) {
    for (const finding of result.findings) {
      const key = fingerprint(result.file, finding);
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  const sorted = {};
  for (const key of Object.keys(counts).sort()) sorted[key] = counts[key];
  return { version: 1, findings: sorted };
}

export function parseBaseline(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`invalid JSON: ${err.message}`);
  }
  if (!data || data.version !== 1 || !data.findings ||
      typeof data.findings !== "object" || Array.isArray(data.findings)) {
    throw new Error("baseline must be a version 1 object with a findings map");
  }
  const counts = new Map();
  for (const [key, value] of Object.entries(data.findings)) {
    const n = Number(value);
    if (Number.isInteger(n) && n > 0) counts.set(key, n);
  }
  return counts;
}

// Consumes one baseline count per matching finding; returns new results.
export function applyBaseline(results, counts) {
  if (!counts || !counts.size) return results;
  return results.map((result) => {
    const remaining = [];
    for (const finding of result.findings) {
      const key = fingerprint(result.file, finding);
      const left = counts.get(key) || 0;
      if (left > 0) {
        counts.set(key, left - 1);
        continue;
      }
      remaining.push(finding);
    }
    return { ...result, findings: remaining };
  });
}
