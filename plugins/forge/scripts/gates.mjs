#!/usr/bin/env node
// Quality gates for /forge:go stage 6.
//   node gates.mjs [--project dir] [--base main] [--key KEY]
//                  [--lcov coverage/lcov.info] [--mutation <report>] [--mutation-tool stryker|mutmut|none]
//                  [--e2e-exit N] [--security high=0,critical=0] [--json]
// Computes coverage on changed lines (from LCOV, which Vitest, Jest, c8, nyc, pytest-cov --cov-report=lcov,
// go tooling and most others can emit) and mutation score on changed files (Stryker JSON or mutmut CI stats).
// Writes .forge/reports/<KEY>-gates.md and exits 1 when a gate fails.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../hooks/core/common.mjs';
import { matchAny } from '../hooks/core/glob.mjs';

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

export function parseLcov(text, projectDir) {
  const files = new Map();
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('SF:')) {
      const sf = line.slice(3);
      const abs = path.isAbsolute(sf) ? sf : path.resolve(projectDir, sf);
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

export function strykerScore(report, changedFiles, projectDir) {
  const counts = { detected: 0, survived: 0, noCoverage: 0, total: 0 };
  for (const [file, data] of Object.entries(report.files ?? {})) {
    const rel = path.relative(projectDir, path.resolve(projectDir, file)).split(path.sep).join('/');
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
  const lcovPath = path.resolve(projectDir, opt('--lcov', cfg.coverage.lcov));
  const mutTool = opt('--mutation-tool', cfg.mutation.tool);
  const mutPath = path.resolve(projectDir, opt('--mutation', cfg.mutation.report));
  const e2eExit = opt('--e2e-exit');
  const security = opt('--security');

  const mb = spawnSync('git', ['-C', projectDir, 'merge-base', base, 'HEAD'], { encoding: 'utf8' });
  const baseRef = mb.status === 0 ? mb.stdout.trim() : base;
  const diff = spawnSync('git', ['-C', projectDir, 'diff', '-U0', '--no-color', '--no-ext-diff', baseRef], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (diff.status !== 0) {
    console.error(`git diff against ${base} failed: ${diff.stderr}`);
    process.exit(2);
  }
  const added = parseDiffAddedLines(diff.stdout);
  const isTest = (f) => matchAny(f, cfg.testPatterns);
  const gates = [];

  // coverage
  if (fs.existsSync(lcovPath)) {
    const cov = changedLineCoverage(added, parseLcov(fs.readFileSync(lcovPath, 'utf8'), projectDir), isTest);
    const pass = cov.percent === null ? cov.notInstrumented.length === 0 : cov.percent >= cfg.gates.changedLineCoverage;
    gates.push({
      gate: 'Coverage on changed lines',
      threshold: `>= ${cfg.gates.changedLineCoverage}%`,
      result: cov.percent === null ? 'no instrumented changed lines' : `${cov.percent.toFixed(1)}% (${cov.hit}/${cov.instrumented})`,
      pass,
      detail: [...cov.perFile.filter((f) => f.uncovered.length).map((f) => `${f.file}: uncovered lines ${f.uncovered.join(', ')}`), ...cov.notInstrumented.map((f) => `${f}: changed but missing from coverage report`)],
    });
  } else {
    gates.push({ gate: 'Coverage on changed lines', threshold: `>= ${cfg.gates.changedLineCoverage}%`, result: `no LCOV report at ${path.relative(projectDir, lcovPath)}`, pass: false, detail: ['Run the test suite with LCOV coverage output first.'] });
  }

  // mutation
  const changedSrc = new Set([...added.keys()].filter((f) => !isTest(f)));
  if (mutTool === 'none') {
    gates.push({ gate: 'Mutation score', threshold: 'disabled', result: 'mutation testing disabled in config', pass: !!cfg.gates.allowNoMutationReport, detail: [] });
  } else if (fs.existsSync(mutPath)) {
    const raw = JSON.parse(fs.readFileSync(mutPath, 'utf8'));
    const s = mutTool === 'mutmut' ? mutmutScore(raw) : strykerScore(raw, changedSrc, projectDir);
    gates.push({
      gate: 'Mutation score on changed code',
      threshold: `>= ${cfg.gates.mutationScore}%`,
      result: s.percent === null ? 'no mutants in changed code' : `${s.percent.toFixed(1)}% (${s.detected}/${s.total}, survived ${s.survived}, no coverage ${s.noCoverage})`,
      pass: s.percent === null || s.percent >= cfg.gates.mutationScore,
      detail: [],
    });
  } else {
    gates.push({ gate: 'Mutation score on changed code', threshold: `>= ${cfg.gates.mutationScore}%`, result: `no ${mutTool} report at ${path.relative(projectDir, mutPath)}`, pass: !!cfg.gates.allowNoMutationReport, detail: [] });
  }

  if (e2eExit !== undefined) gates.push({ gate: 'Playwright e2e + axe', threshold: 'no failures', result: e2eExit === '0' ? 'passed' : `exit ${e2eExit}`, pass: e2eExit === '0', detail: [] });
  if (security !== undefined) {
    const counts = Object.fromEntries(security.split(',').map((kv) => kv.split('=')).map(([k, v]) => [k.trim(), Number(v)]));
    const blocking = cfg.gates.blockSeverities.filter((s) => (counts[s] ?? 0) > 0);
    gates.push({ gate: 'Security pass', threshold: `no open ${cfg.gates.blockSeverities.join('/')}`, result: security, pass: blocking.length === 0, detail: [] });
  }

  const ok = gates.every((g) => g.pass);
  const md = [
    `## Gates for ${key} (base ${base})`,
    '',
    '| Gate | Threshold | Result | Pass |',
    '|------|-----------|--------|------|',
    ...gates.map((g) => `| ${g.gate} | ${g.threshold} | ${g.result} | ${g.pass ? 'yes' : '**NO**'} |`),
    '',
    ...gates.flatMap((g) => (g.detail.length ? [`**${g.gate}**`, ...g.detail.map((d) => `- ${d}`), ''] : [])),
  ].join('\n');
  const outDir = path.join(projectDir, '.forge/reports');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${key}-gates.md`), md);
  if (args.includes('--json')) console.log(JSON.stringify({ ok, gates }, null, 2));
  else console.log(md);
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
