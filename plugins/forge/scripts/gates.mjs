#!/usr/bin/env node
// Quality gates for /forge:go stage 6. verify.mjs calls evaluateGates() with every report it produced;
// this CLI is the stand-alone / legacy entry point.
//   node gates.mjs [--project dir] [--base main] [--key KEY]
//                  [--lcov coverage/lcov.info] [--mutation <report>] [--mutation-tool stryker|mutmut|none]
//                  [--e2e-exit N] [--security-dir reports/security] [--json]
// Coverage on changed lines comes from LCOV (Vitest, Jest, c8, nyc, pytest-cov --cov-report=lcov).
// Mutation score on changed files from Stryker JSON or mutmut CI stats. Security from scanner reports
// (semgrep, npm audit, pip-audit, gitleaks, /forge:secure findings), never from counts typed by the agent.
// Writes .forge/reports/<KEY>-gates.md and exits 1 when a gate fails.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../hooks/core/common.mjs';
import { matchAny } from '../hooks/core/glob.mjs';
import { parseSemgrep, parseNpmAudit, parsePipAudit, parseGitleaks, parseGeneric, applyIgnores, countBySeverity } from './lib/security.mjs';

// ---- pure helpers (exported for tests) ---------------------------------------
export function parseDiffAddedLines(diff) {
  const files = new Map();
  let cur = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const p = line.slice(4).trim();
      cur = p === '/dev/null' ? null : p.replace(/^b\//, '');
      if (cur && !files.has(cur)) files.set(cur, new Set());
      continue;
    }
    const h = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (h && cur) {
      const start = Number(h[1]);
      const count = h[2] === undefined ? 1 : Number(h[2]);
      for (let i = 0; i < count; i++) files.get(cur).add(start + i);
    }
  }
  return files;
}

// SF paths are resolved against baseDir (the package the report came from), keys are project-relative.
export function parseLcov(text, projectDir, baseDir = projectDir, files = new Map()) {
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('SF:')) {
      const sf = line.slice(3);
      const abs = path.isAbsolute(sf) ? sf : path.resolve(baseDir, sf);
      cur = path.relative(projectDir, abs).split(path.sep).join('/');
      if (!files.has(cur)) files.set(cur, new Map());
    } else if (line.startsWith('DA:') && cur) {
      const [ln, hits] = line.slice(3).split(',');
      const prev = files.get(cur).get(Number(ln)) ?? 0;
      files.get(cur).set(Number(ln), prev + Number(hits));
    } else if (line === 'end_of_record') {
      cur = null;
    }
  }
  return files;
}

export function changedLineCoverage(added, lcov, isTestFile = () => false) {
  let instrumented = 0;
  let hit = 0;
  const perFile = [];
  const notInstrumented = [];
  for (const [file, lines] of added) {
    if (isTestFile(file)) continue;
    const cov = lcov.get(file);
    if (!cov) {
      if (/\.(m?[jt]sx?|cjs|py|go|rb|java|kt|cs|php|rs|vue|svelte)$/.test(file)) notInstrumented.push(file);
      continue;
    }
    let fi = 0;
    let fh = 0;
    const uncovered = [];
    for (const ln of lines) {
      if (!cov.has(ln)) continue;
      fi++;
      if (cov.get(ln) > 0) fh++;
      else uncovered.push(ln);
    }
    instrumented += fi;
    hit += fh;
    if (fi) perFile.push({ file, covered: fh, total: fi, uncovered: uncovered.sort((a, b) => a - b) });
  }
  return { percent: instrumented ? (100 * hit) / instrumented : null, hit, instrumented, perFile, notInstrumented };
}

export function strykerScore(report, changedFiles, projectDir, baseDir = projectDir) {
  const counts = { detected: 0, survived: 0, noCoverage: 0, total: 0 };
  for (const [file, data] of Object.entries(report.files ?? {})) {
    const rel = path.relative(projectDir, path.resolve(baseDir, file)).split(path.sep).join('/');
    if (changedFiles && !changedFiles.has(rel)) continue;
    for (const m of data.mutants ?? []) {
      if (m.status === 'Killed' || m.status === 'Timeout') counts.detected++;
      else if (m.status === 'Survived') counts.survived++;
      else if (m.status === 'NoCoverage') counts.noCoverage++;
      else continue;
      counts.total++;
    }
  }
  return { ...counts, percent: counts.total ? (100 * counts.detected) / counts.total : null };
}

export function mutmutScore(stats) {
  const detected = (stats.killed ?? 0) + (stats.timeout ?? 0);
  const total = detected + (stats.survived ?? 0) + (stats.no_tests ?? 0);
  return { detected, survived: stats.survived ?? 0, noCoverage: stats.no_tests ?? 0, total, percent: total ? (100 * detected) / total : null };
}

export function sumScores(scores) {
  const t = { detected: 0, survived: 0, noCoverage: 0, total: 0 };
  for (const s of scores) for (const k of Object.keys(t)) t[k] += s[k] ?? 0;
  return { ...t, percent: t.total ? (100 * t.detected) / t.total : null };
}

const SECURITY_PARSERS = [
  [/semgrep.*\.json$/, parseSemgrep],
  [/npm-audit.*\.json$/, parseNpmAudit],
  [/pip-audit.*\.json$/, parsePipAudit],
  [/gitleaks.*\.json$/, parseGitleaks],
  [/\.findings\.json$/, (j, f) => parseGeneric(j, path.basename(f, '.findings.json'))],
];

/** Read every scanner report in dir. { findings, sources, unreadable } */
export function readSecurityDir(dir) {
  const findings = [];
  const sources = [];
  const unreadable = [];
  if (!fs.existsSync(dir)) return { findings, sources, unreadable };
  for (const f of fs.readdirSync(dir).sort()) {
    const parser = SECURITY_PARSERS.find(([re]) => re.test(f))?.[1];
    if (!parser) continue;
    try {
      const raw = fs.readFileSync(path.join(dir, f), 'utf8').trim();
      const r = parser(raw ? JSON.parse(raw) : [], f);
      findings.push(...r.findings.map((x) => ({ ...x, tool: r.tool })));
      sources.push(f);
    } catch {
      unreadable.push(f);
    }
  }
  return { findings, sources, unreadable };
}

export function changedLines(projectDir, base) {
  const mb = spawnSync('git', ['-C', projectDir, 'merge-base', base, 'HEAD'], { encoding: 'utf8' });
  const baseRef = mb.status === 0 ? mb.stdout.trim() : base;
  const diff = spawnSync('git', ['-C', projectDir, 'diff', '-U0', '--no-color', '--no-ext-diff', baseRef], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (diff.status !== 0) throw new Error(`git diff against ${base} failed: ${diff.stderr}`);
  return { baseRef, added: parseDiffAddedLines(diff.stdout) };
}

/**
 * Evaluate every gate. Inputs (all optional except projectDir, cfg, added):
 *   lcovs:      [{ file, base }]                 LCOV reports and the package dir their paths are relative to
 *   mutations:  [{ tool, file, base }]           Stryker / mutmut reports ([] = none produced)
 *   mutationDisabled: true                        mutation tool set to none
 *   e2eExit:    number | undefined
 *   steps:      [{ gate, pass, result, detail }] lint / type-check / build / format ... rows from verify.mjs
 *   security:   { findings, sources, unreadable, missing: [tool...] } | undefined
 *   licences:   { checked, violations, missing: [pkg...] } | undefined
 *   nfr:        [{ gate, threshold, result, pass, detail }]
 */
export function evaluateGates({ projectDir, cfg, added, lcovs = [], mutations = [], mutationDisabled = false, e2eExit, steps = [], security, licences, nfr = [] }) {
  const isTest = (f) => matchAny(f, cfg.testPatterns);
  const gates = [...steps.map((s) => ({ threshold: 'passes', detail: [], ...s }))];

  // coverage
  const present = lcovs.filter((l) => fs.existsSync(l.file));
  if (present.length) {
    const map = new Map();
    for (const l of present) parseLcov(fs.readFileSync(l.file, 'utf8'), projectDir, l.base, map);
    const cov = changedLineCoverage(added, map, isTest);
    gates.push({
      gate: 'Coverage on changed lines',
      threshold: `>= ${cfg.gates.changedLineCoverage}%`,
      result: cov.percent === null ? 'no instrumented changed lines' : `${cov.percent.toFixed(1)}% (${cov.hit}/${cov.instrumented})`,
      pass: cov.percent === null ? cov.notInstrumented.length === 0 : cov.percent >= cfg.gates.changedLineCoverage && cov.notInstrumented.length === 0,
      detail: [...cov.perFile.filter((f) => f.uncovered.length).map((f) => `${f.file}: uncovered lines ${f.uncovered.join(', ')}`), ...cov.notInstrumented.map((f) => `${f}: changed but missing from coverage report`)],
    });
  } else {
    const where = lcovs.map((l) => path.relative(projectDir, l.file)).join(', ') || cfg.coverage.lcov;
    gates.push({ gate: 'Coverage on changed lines', threshold: `>= ${cfg.gates.changedLineCoverage}%`, result: `no LCOV report (${where})`, pass: false, detail: ['Run the unit tests with LCOV coverage output first (verify.sh does).'] });
  }

  // mutation
  const changedSrc = new Set([...added.keys()].filter((f) => !isTest(f)));
  if (mutationDisabled) {
    gates.push({ gate: 'Mutation score', threshold: 'disabled', result: 'mutation testing disabled in config', pass: !!cfg.gates.allowNoMutationReport, detail: [] });
  } else {
    const found = mutations.filter((m) => fs.existsSync(m.file));
    if (found.length) {
      const s = sumScores(found.map((m) => {
        const raw = JSON.parse(fs.readFileSync(m.file, 'utf8'));
        return m.tool === 'mutmut' ? mutmutScore(raw) : strykerScore(raw, changedSrc, projectDir, m.base ?? projectDir);
      }));
      gates.push({
        gate: 'Mutation score on changed code',
        threshold: `>= ${cfg.gates.mutationScore}%`,
        result: s.percent === null ? 'no mutants in changed code' : `${s.percent.toFixed(1)}% (${s.detected}/${s.total}, survived ${s.survived}, no coverage ${s.noCoverage})`,
        pass: s.percent === null || s.percent >= cfg.gates.mutationScore,
        detail: [],
      });
    } else if (changedSrc.size === 0) {
      gates.push({ gate: 'Mutation score on changed code', threshold: `>= ${cfg.gates.mutationScore}%`, result: 'no changed source files', pass: true, detail: [] });
    } else {
      gates.push({ gate: 'Mutation score on changed code', threshold: `>= ${cfg.gates.mutationScore}%`, result: 'no mutation report', pass: !!cfg.gates.allowNoMutationReport, detail: ['Configure Stryker (JS/TS) or mutmut (Python); see /forge:scaffold.'] });
    }
  }

  if (e2eExit !== undefined && e2eExit !== null) gates.push({ gate: 'Playwright e2e + axe', threshold: 'no failures', result: String(e2eExit) === '0' ? 'passed' : `exit ${e2eExit}`, pass: String(e2eExit) === '0', detail: [] });

  if (security) {
    const findings = applyIgnores(security.findings, cfg.security?.ignore);
    const counts = countBySeverity(findings);
    const blocking = findings.filter((f) => cfg.gates.blockSeverities.includes(f.severity));
    const missing = [...(security.missing ?? []), ...(security.unreadable ?? []).map((u) => `${u} (unreadable)`)];
    gates.push({
      gate: 'Security scanners',
      threshold: `no open ${cfg.gates.blockSeverities.join('/')}; every required scanner ran`,
      result: `${Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ') || 'no findings'} from ${security.sources.join(', ') || 'no reports'}${missing.length ? `; missing: ${missing.join(', ')}` : ''}`,
      pass: blocking.length === 0 && missing.length === 0 && security.sources.length > 0,
      detail: blocking.slice(0, 20).map((f) => `${f.severity} ${f.tool} ${f.id} ${f.where} ${f.title}`),
    });
  }

  if (licences) {
    const missing = licences.missing ?? [];
    gates.push({
      gate: 'Dependency licences',
      threshold: 'all allowed (or human exception)',
      result: `${licences.checked} checked, ${licences.violations.length} not allowed${missing.length ? `; not checked: ${missing.join(', ')}` : ''}`,
      pass: licences.violations.length === 0 && missing.length === 0,
      detail: licences.violations.slice(0, 30).map((v) => `${v.name}@${v.version}: ${v.licence || 'no licence'}`),
    });
  }

  gates.push(...nfr);
  return gates;
}

export function renderGates(key, base, gates) {
  return [
    `## Gates for ${key} (base ${base})`,
    '',
    '| Gate | Threshold | Result | Pass |',
    '|------|-----------|--------|------|',
    ...gates.map((g) => `| ${g.gate} | ${g.threshold} | ${String(g.result).replace(/\|/g, '/')} | ${g.pass ? 'yes' : '**NO**'} |`),
    '',
    ...gates.flatMap((g) => (g.detail?.length ? [`**${g.gate}**`, ...g.detail.map((d) => `- ${d}`), ''] : [])),
  ].join('\n');
}

export function writeGatesReport(projectDir, key, md) {
  const outDir = path.join(projectDir, '.forge/reports');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${key}-gates.md`), md);
}

// ---- CLI ----------------------------------------------------------------------
function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : d;
  };
  const projectDir = path.resolve(opt('--project', process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  const cfg = loadConfig(projectDir);
  const base = opt('--base', cfg.baseBranch);
  const key = opt('--key', 'change');
  const mutTool = opt('--mutation-tool', cfg.mutation.tool);
  let added;
  try {
    added = changedLines(projectDir, base).added;
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  if (args.includes('--security')) {
    console.error('--security counts are no longer accepted: security comes from scanner reports (--security-dir, written by verify.sh).');
  }
  const secDir = opt('--security-dir');
  const gates = evaluateGates({
    projectDir,
    cfg,
    added,
    lcovs: [{ file: path.resolve(projectDir, opt('--lcov', cfg.coverage.lcov)), base: projectDir }],
    mutations: mutTool === 'none' ? [] : [{ tool: mutTool, file: path.resolve(projectDir, opt('--mutation', cfg.mutation.report)), base: projectDir }],
    mutationDisabled: mutTool === 'none',
    e2eExit: opt('--e2e-exit'),
    security: secDir ? { ...readSecurityDir(path.resolve(projectDir, secDir)), missing: [] } : undefined,
  });
  const ok = gates.every((g) => g.pass);
  const md = renderGates(key, base, gates);
  writeGatesReport(projectDir, key, md);
  if (args.includes('--json')) console.log(JSON.stringify({ ok, gates }, null, 2));
  else console.log(md);
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
