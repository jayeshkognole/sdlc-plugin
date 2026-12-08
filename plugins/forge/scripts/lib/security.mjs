// Parsers for scanner reports. Each returns { tool, findings: [{ id, severity, title, where }] }.
// Severities are normalised to critical | high | medium | low | info.

const norm = (s) => {
  const v = String(s ?? '').toLowerCase();
  if (['critical'].includes(v)) return 'critical';
  if (['high', 'error'].includes(v)) return 'high';
  if (['medium', 'moderate', 'warning'].includes(v)) return 'medium';
  if (['low'].includes(v)) return 'low';
  return 'info';
};

/** semgrep --json */
export function parseSemgrep(json) {
  return {
    tool: 'semgrep',
    findings: (json.results ?? []).map((r) => ({
      id: r.check_id,
      severity: norm(r.extra?.severity),
      title: (r.extra?.message ?? r.check_id).split('\n')[0].slice(0, 160),
      where: `${r.path}:${r.start?.line ?? '?'}`,
    })),
  };
}

/** npm audit --json (npm 7+) and pnpm audit --json */
export function parseNpmAudit(json) {
  const findings = [];
  if (json.vulnerabilities) {
    for (const [name, v] of Object.entries(json.vulnerabilities)) {
      const via = (v.via ?? []).filter((x) => typeof x === 'object');
      const ids = via.map((x) => x.url?.split('/').pop() || x.source).filter(Boolean);
      findings.push({ id: ids[0] ?? name, ids, severity: norm(v.severity), title: via[0]?.title ?? `vulnerable ${name}`, where: `${name}@${v.range ?? '?'}` });
    }
  } else if (json.advisories) {
    for (const a of Object.values(json.advisories)) {
      findings.push({ id: a.github_advisory_id ?? String(a.id), ids: [a.github_advisory_id, ...(a.cves ?? [])].filter(Boolean), severity: norm(a.severity), title: a.title, where: a.module_name });
    }
  }
  return { tool: 'npm-audit', findings };
}

/** pip-audit -f json. pip-audit has no severity: every known vulnerability counts as high. */
export function parsePipAudit(json) {
  const deps = Array.isArray(json) ? json : json.dependencies ?? [];
  const findings = [];
  for (const d of deps) {
    for (const v of d.vulns ?? []) findings.push({ id: v.id, ids: [v.id, ...(v.aliases ?? [])], severity: 'high', title: `${d.name} ${d.version}: ${v.id}`, where: `${d.name}==${d.version}` });
  }
  return { tool: 'pip-audit', findings };
}

/** gitleaks --report-format json. Every leaked secret is critical. */
export function parseGitleaks(json) {
  return {
    tool: 'gitleaks',
    findings: (Array.isArray(json) ? json : []).map((f) => ({ id: f.Fingerprint ?? f.RuleID, severity: 'critical', title: `secret: ${f.RuleID ?? f.Description}`, where: `${f.File}:${f.StartLine ?? '?'}` })),
  };
}

/** Forge's own format, written by /forge:secure from skill-based reviews: { findings: [{ severity, title, where, id }] } */
export function parseGeneric(json, tool = 'review') {
  return { tool, findings: (json.findings ?? []).map((f, i) => ({ id: f.id ?? `${tool}-${i + 1}`, severity: norm(f.severity), title: f.title ?? '', where: f.where ?? '' })) };
}

/** Drop findings the human accepted in .forge/config.json security.ignore: [{ id, reason, until }] */
export function applyIgnores(findings, ignore = [], today = new Date().toISOString().slice(0, 10)) {
  const active = ignore.filter((i) => i?.id && i?.reason && (!i.until || i.until >= today));
  return findings.filter((f) => !active.some((i) => i.id === f.id || (f.ids ?? []).includes(i.id)));
}

export function countBySeverity(findings) {
  const c = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) c[f.severity] = (c[f.severity] ?? 0) + 1;
  return c;
}
