#!/usr/bin/env node
// Forge verify: everything a change must pass before its PR, for React (JS/TS), Node and Python projects.
//   node verify.mjs [--project dir] [--key KEY] [--only step,step] [--json]
// Steps per package: format check, lint, type-check, build, unit tests with LCOV coverage, mutation testing
// on changed files. Then for the repo: Playwright e2e (+ axe), dependency audit, dependency licences,
// secret scan (gitleaks), SAST (semgrep), optional NFR checks (bundle budget, Lighthouse, k6), and the gates.
// Steps: format lint typecheck build unit mutation e2e deps licences secrets sast nfr
// Commands come from the package's own scripts / tool config, or from .forge/config.json verify.commands
// (human-owned). Exit 0 only if every gate passes. Logs: .forge/reports/logs/<KEY>/.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig, git } from '../hooks/core/common.mjs';
import { matchAny } from '../hooks/core/glob.mjs';
import { changedLines, evaluateGates, readSecurityDir, renderGates, writeGatesReport } from './gates.mjs';
import { evaluateLicences, nodePackages, pythonLicence, PY_LICENCE_SCRIPT } from './lib/licences.mjs';

export const SCRIPT_ALIASES = {
  format: ['format:check', 'check-format', 'check:format', 'prettier:check', 'fmt:check', 'lint:format'],
  lint: ['lint', 'check-lint', 'lint:check', 'check:lint', 'lint:js'],
  typecheck: ['typecheck', 'type-check', 'check:types', 'check-types', 'types:check', 'types', 'tsc'],
  build: ['build'],
  unitCoverage: ['test:cov', 'test:coverage', 'coverage', 'test:unit:coverage'],
};
export const ALL_STEPS = ['format', 'lint', 'typecheck', 'build', 'unit', 'mutation', 'e2e', 'deps', 'licences', 'secrets', 'sast', 'nfr'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'reports', 'brainstorm', 'backlog', 'docs', 'mockups', 'db', 'gtm', 'ops', 'deploy', 'test-results', 'playwright-report', 'venv', '__pycache__']);
const JS_SRC = /\.(m?[jt]sx?|cjs)$/;
const PY_SRC = /\.py$/;

// ---- discovery (pure, exported for tests) ---------------------------------------------
const exists = (...p) => fs.existsSync(path.join(...p));
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const readTextSafe = (f) => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};

export function kindsOf(dir) {
  const k = [];
  if (exists(dir, 'package.json')) k.push('node');
  if (['pyproject.toml', 'requirements.txt', 'setup.py'].some((f) => exists(dir, f))) k.push('python');
  return k;
}

/** [{ rel, dir, kind }] for root and first-level packages (plus apps/*, packages/*, services/*). */
export function discoverPackages(projectDir, configured = []) {
  const out = [];
  const add = (rel) => {
    const dir = path.resolve(projectDir, rel);
    for (const kind of kindsOf(dir)) out.push({ rel: rel || '.', dir, kind });
  };
  if (configured.length) {
    configured.forEach((r) => add(r === '.' ? '' : r));
    return out;
  }
  add('');
  const rootPkg = readJson(path.join(projectDir, 'package.json'));
  const rootWorkspaces = !!(rootPkg?.workspaces || exists(projectDir, 'pnpm-workspace.yaml'));
  const candidates = [];
  for (const e of fs.readdirSync(projectDir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    candidates.push(e.name);
    if (['apps', 'packages', 'services'].includes(e.name)) {
      for (const s of fs.readdirSync(path.join(projectDir, e.name), { withFileTypes: true })) if (s.isDirectory()) candidates.push(`${e.name}/${s.name}`);
    }
  }
  for (const rel of candidates) {
    const dir = path.join(projectDir, rel);
    for (const kind of kindsOf(dir)) {
      if (kind === 'node' && rootWorkspaces) continue; // the workspace root runs its members
      out.push({ rel, dir, kind });
    }
  }
  return out;
}

export function detectPm(dir, projectDir) {
  for (const d of [dir, projectDir]) {
    if (exists(d, 'pnpm-lock.yaml')) return 'pnpm';
    if (exists(d, 'yarn.lock')) return 'yarn';
    if (exists(d, 'bun.lockb') || exists(d, 'bun.lock')) return 'bun';
    if (exists(d, 'package-lock.json')) return 'npm';
  }
  return 'npm';
}

export const pickScript = (scripts, step) => SCRIPT_ALIASES[step].find((s) => scripts?.[s]);

export function pyConfigured(dir) {
  const py = readTextSafe(path.join(dir, 'pyproject.toml'));
  const cfg = readTextSafe(path.join(dir, 'setup.cfg')) + readTextSafe(path.join(dir, 'tox.ini'));
  return {
    ruff: /^\[tool\.ruff/m.test(py) || exists(dir, 'ruff.toml') || exists(dir, '.ruff.toml'),
    black: /^\[tool\.black/m.test(py),
    flake8: /^\[flake8\]/m.test(cfg) || exists(dir, '.flake8'),
    mypy: /^\[tool\.mypy/m.test(py) || exists(dir, 'mypy.ini') || exists(dir, '.mypy.ini') || /^\[mypy\]/m.test(cfg),
    pyright: /^\[tool\.pyright/m.test(py) || exists(dir, 'pyrightconfig.json'),
    mutmut: /^\[tool\.mutmut/m.test(py) || /^\[mutmut\]/m.test(cfg),
    name: py.match(/^\[project\][\s\S]*?^name\s*=\s*["']([^"']+)/m)?.[1] ?? null,
  };
}

/** How to run a Python tool inside the package's environment. */
export function pyRunner(dir, has = (c) => !spawnSync(c, ['--version'], { stdio: 'ignore' }).error) {
  if (exists(dir, 'uv.lock') && has('uv')) return { kind: 'uv', tool: (t, a) => ['uv', ['run', t, ...a]], python: (a) => ['uv', ['run', 'python', ...a]] };
  if (exists(dir, 'poetry.lock') && has('poetry')) return { kind: 'poetry', tool: (t, a) => ['poetry', ['run', t, ...a]], python: (a) => ['poetry', ['run', 'python', ...a]] };
  const venv = ['.venv/bin/python', 'venv/bin/python'].map((p) => path.join(dir, p)).find((p) => fs.existsSync(p));
  const py = venv ?? 'python3';
  return { kind: venv ? 'venv' : 'system', tool: (t, a) => [py, ['-m', t.replace(/-/g, '_'), ...a]], python: (a) => [py, a] };
}

// ---- running ----------------------------------------------------------------------------
function slug(s) {
  return s.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'root';
}

function makeRunner(projectDir, key, timeoutMs) {
  const logDir = path.join(projectDir, '.forge/reports/logs', slug(key));
  fs.mkdirSync(logDir, { recursive: true });
  const env = { ...process.env, CI: '1', FORCE_COLOR: '0' };
  delete env.NODE_TEST_CONTEXT; // a parent node:test run would swallow the project's own test results
  return (label, cwd, cmd, args, { shell = false } = {}) => {
    const o = { cwd, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024, env };
    const r = shell ? spawnSync('bash', ['-c', cmd], o) : spawnSync(cmd, args, o);
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    const log = path.join(logDir, `${slug(label)}.log`);
    fs.writeFileSync(log, `$ ${shell ? cmd : [cmd, ...args].join(' ')}\n(cwd ${cwd})\n\n${out}`);
    const exit = r.error ? (r.error.code === 'ETIMEDOUT' ? 124 : 127) : r.status;
    return { exit, out, stdout: r.stdout ?? '', missing: r.error?.code === 'ENOENT' || exit === 127, log: path.relative(projectDir, log) };
  };
}

const tail = (s, n = 15) => s.trimEnd().split('\n').slice(-n).join('\n');

// ---- main ----------------------------------------------------------------------------------
export async function verify({ projectDir, key = 'change', only = null, quiet = false, redRun = false }) {
  const cfg = loadConfig(projectDir);
  const v = cfg.verify ?? {};
  const want = (s) => !only || only.includes(s);
  const required = new Set(v.require ?? []);
  const run = makeRunner(projectDir, key, (v.timeoutMinutes ?? 30) * 60 * 1000);
  const say = (m) => !quiet && console.log(m);
  const packages = discoverPackages(projectDir, v.packages ?? []);
  const steps = []; // gate rows
  const lcovs = [];
  const mutations = [];
  const secDir = path.join(projectDir, 'reports/security');
  const secMissing = [];
  const licencePkgs = [];
  const licenceMissing = [];
  let unitExit = 0;
  let unitOutput = '';

  let base = cfg.baseBranch;
  let added = new Map();
  let baseRef = base;
  try {
    ({ added, baseRef } = changedLines(projectDir, base));
  } catch {
    try {
      base = `origin/${cfg.baseBranch}`;
      ({ added, baseRef } = changedLines(projectDir, base));
    } catch (e) {
      if (!only) throw e;
    }
  }
  const isTest = (f) => matchAny(f, cfg.testPatterns);

  if (!packages.length) {
    steps.push({ gate: 'Project detection', pass: false, result: 'no package.json / pyproject.toml / requirements.txt found', detail: ['Set verify.packages in .forge/config.json.'] });
  }
  if (want('deps') || want('licences') || want('secrets') || want('sast')) fs.rmSync(secDir, { recursive: true, force: true });

  const record = (gate, res, { requiredStep, fix } = {}) => {
    if (res === 'missing') {
      steps.push({ gate, pass: !requiredStep, result: requiredStep ? 'not set up (required)' : 'skipped (not set up)', detail: fix ? [fix] : [] });
      return;
    }
    const pass = res.exit === 0;
    steps.push({ gate, pass, result: pass ? 'passed' : `exit ${res.exit} (log ${res.log})`, detail: pass ? [] : [tail(res.out, 12)] });
    say(`${pass ? 'PASS' : 'FAIL'} ${gate}`);
  };

  for (const pkg of packages) {
    const label = (s) => `${s}${packages.length > 1 || pkg.rel !== '.' ? ` (${pkg.rel})` : ''}`;
    const custom = v.commands?.[pkg.rel] ?? (pkg.rel === '.' ? v.commands?.root : undefined) ?? {};
    const runCustom = (step) => run(label(step), pkg.dir, custom[step], [], { shell: true });
    const changedInPkg = [...added.keys()].filter((f) => !isTest(f) && (pkg.rel === '.' || f.startsWith(`${pkg.rel}/`)));

    if (pkg.kind === 'node') {
      const pj = readJson(path.join(pkg.dir, 'package.json')) ?? {};
      const scripts = pj.scripts ?? {};
      const deps = { ...pj.dependencies, ...pj.devDependencies };
      const pm = detectPm(pkg.dir, projectDir);
      const runScript = (step, s) => run(label(step), pkg.dir, pm, ['run', s]);
      if (!exists(pkg.dir, 'node_modules') && !exists(projectDir, 'node_modules')) {
        steps.push({ gate: label('Dependencies installed'), pass: false, result: `node_modules missing: run \`${pm} install\` in ${pkg.rel}`, detail: [] });
        continue;
      }
      for (const step of ['format', 'lint', 'typecheck', 'build']) {
        if (!want(step)) continue;
        if (custom[step]) {
          record(label(step), runCustom(step));
          continue;
        }
        const s = pickScript(scripts, step);
        if (s) record(label(step), runScript(step, s));
        else if (step === 'typecheck' && exists(pkg.dir, 'tsconfig.json')) record(label(step), run(label(step), pkg.dir, 'npx', ['--no-install', 'tsc', '--noEmit']));
        else if (step === 'lint' && fs.readdirSync(pkg.dir).some((f) => /^(eslint\.config\.|\.eslintrc)/.test(f))) record(label(step), run(label(step), pkg.dir, 'npx', ['--no-install', 'eslint', '.']));
        else if (step === 'typecheck' && !exists(pkg.dir, 'tsconfig.json')) continue; // plain JS
        else if (step === 'format' || step === 'build') continue; // optional
        else record(label(step), 'missing', { requiredStep: required.has(step), fix: `add a "${SCRIPT_ALIASES[step][0]}" script to ${pkg.rel}/package.json, or verify.commands["${pkg.rel}"].${step} in .forge/config.json` });
      }
      if (want('unit')) {
        const lcov = path.join(pkg.dir, 'coverage/lcov.info');
        fs.rmSync(lcov, { force: true }); // never read a stale report
        fs.mkdirSync(path.dirname(lcov), { recursive: true });
        let res;
        if (custom.unit) res = runCustom('unit');
        else if (deps.vitest) res = run(label('unit'), pkg.dir, 'npx', ['--no-install', 'vitest', 'run', '--coverage.enabled=true', '--coverage.reporter=lcov', '--coverage.reporter=text-summary', '--coverage.reportsDirectory=coverage']);
        else if (deps.jest) res = run(label('unit'), pkg.dir, 'npx', ['--no-install', 'jest', '--coverage', '--coverageReporters=lcov', '--coverageReporters=text-summary', '--coverageDirectory=coverage']);
        else if (pickScript(scripts, 'unitCoverage')) res = runScript('unit', pickScript(scripts, 'unitCoverage'));
        else if (scripts.test && !/no test specified/.test(scripts.test)) res = runScript('unit', 'test');
        if (res) {
          record(label('Unit tests'), res);
          unitExit ||= res.exit;
          unitOutput += `\n# ${pkg.rel}\n${res.out}`;
          lcovs.push({ file: custom.lcov ? path.resolve(pkg.dir, custom.lcov) : lcov, base: pkg.dir });
        } else record(label('Unit tests'), 'missing', { requiredStep: required.has('unit'), fix: `add Vitest or Jest to ${pkg.rel} (see /forge:scaffold step 6)` });
      }
      if (want('mutation') && cfg.mutation.tool !== 'none') {
        const files = changedInPkg.filter((f) => JS_SRC.test(f)).map((f) => (pkg.rel === '.' ? f : f.slice(pkg.rel.length + 1)));
        const configured = fs.readdirSync(pkg.dir).some((f) => /^(stryker\.(conf|config)\.|\.stryker)/.test(f)) || deps['@stryker-mutator/core'];
        if (files.length && configured) {
          const report = path.join(pkg.dir, 'reports/mutation/mutation.json');
          fs.rmSync(report, { force: true });
          const res = run(label('mutation'), pkg.dir, 'npx', ['--no-install', 'stryker', 'run', '--mutate', files.join(','), '--reporters', 'json,clear-text']);
          if (res.exit !== 0 && !fs.existsSync(report)) record(label('Mutation run'), res);
          mutations.push({ tool: 'stryker', file: report, base: pkg.dir });
        }
      }
      if (want('deps')) {
        const ws = pkg.rel !== '.' && exists(projectDir, 'node_modules') && !exists(pkg.dir, 'package-lock.json') && !exists(pkg.dir, 'pnpm-lock.yaml');
        if (!ws || pkg.rel === '.') {
          const args = pm === 'pnpm' ? ['audit', '--json', '--prod'] : pm === 'npm' ? ['audit', '--json', '--omit=dev'] : null;
          if (custom.deps) {
            const res = runCustom('deps');
            fs.mkdirSync(secDir, { recursive: true });
            fs.writeFileSync(path.join(secDir, `npm-audit-${slug(pkg.rel)}.json`), res.stdout || '{}');
          } else if (args) {
            const res = run(label('deps'), pkg.dir, pm, args);
            if (res.stdout.trim().startsWith('{')) {
              fs.mkdirSync(secDir, { recursive: true });
              fs.writeFileSync(path.join(secDir, `npm-audit-${slug(pkg.rel)}.json`), res.stdout);
            } else secMissing.push(`${pm} audit (${pkg.rel}): ${tail(res.out, 1)}`);
          } else secMissing.push(`dependency audit for ${pm} (${pkg.rel}): set verify.commands["${pkg.rel}"].deps`);
        }
      }
      if (want('licences')) {
        const lsArgs = pm === 'pnpm' ? ['ls', '--prod', '--depth', 'Infinity', '--parseable'] : pm === 'npm' ? ['ls', '--omit=dev', '--all', '--parseable'] : null;
        const ls = lsArgs ? run(label('licences'), pkg.dir, pm, lsArgs) : null;
        const paths = ls?.stdout.trim() ? ls.stdout.trim().split('\n').filter((p) => p.includes('node_modules')) : null;
        licencePkgs.push(...nodePackages(pkg.dir, paths));
      }
    }

    if (pkg.kind === 'python') {
      const conf = pyConfigured(pkg.dir);
      const py = pyRunner(pkg.dir);
      const tool = (step, t, a) => {
        const [c, args] = py.tool(t, a);
        return run(label(step), pkg.dir, c, args);
      };
      const choose = {
        format: conf.ruff ? ['ruff', ['format', '--check', '.']] : conf.black ? ['black', ['--check', '.']] : null,
        lint: conf.ruff ? ['ruff', ['check', '.']] : conf.flake8 ? ['flake8', ['.']] : null,
        typecheck: conf.mypy ? ['mypy', ['.']] : conf.pyright ? ['pyright', []] : null,
      };
      for (const step of ['format', 'lint', 'typecheck']) {
        if (!want(step)) continue;
        if (custom[step]) record(label(step), runCustom(step));
        else if (choose[step]) record(label(step), tool(step, ...choose[step]));
        else if (step !== 'format') record(label(step), 'missing', { requiredStep: required.has(step), fix: `configure ${step === 'lint' ? 'ruff ([tool.ruff])' : 'mypy ([tool.mypy])'} in ${pkg.rel}/pyproject.toml` });
      }
      if (want('build') && custom.build) record(label('build'), runCustom('build'));
      if (want('unit')) {
        const lcov = path.join(pkg.dir, 'coverage/lcov.info');
        fs.rmSync(lcov, { force: true });
        fs.mkdirSync(path.dirname(lcov), { recursive: true });
        const res = custom.unit ? runCustom('unit') : tool('unit', 'pytest', ['--cov', '--cov-report=lcov:coverage/lcov.info', '--cov-report=term:skip-covered', '-q']);
        record(label('Unit tests'), res);
        if (/unrecognized arguments: --cov/.test(res.out)) steps.at(-1).detail.unshift('pytest-cov is not installed: add it to the dev dependencies.');
        unitExit ||= res.exit;
        unitOutput += `\n# ${pkg.rel}\n${res.out}`;
        lcovs.push({ file: custom.lcov ? path.resolve(pkg.dir, custom.lcov) : lcov, base: pkg.dir });
      }
      if (want('mutation') && cfg.mutation.tool !== 'none' && changedInPkg.some((f) => PY_SRC.test(f)) && conf.mutmut) {
        const report = path.join(pkg.dir, 'mutants/mutmut-cicd-stats.json');
        fs.rmSync(report, { force: true });
        tool('mutation', 'mutmut', ['run']);
        tool('mutation-export', 'mutmut', ['export-cicd-stats']);
        mutations.push({ tool: 'mutmut', file: report, base: pkg.dir });
      }
      if (want('deps')) {
        const out = path.join(secDir, `pip-audit-${slug(pkg.rel)}.json`);
        fs.mkdirSync(secDir, { recursive: true });
        let req = exists(pkg.dir, 'requirements.txt') ? path.join(pkg.dir, 'requirements.txt') : null;
        if (!req && py.kind === 'uv') {
          const tmp = path.join(projectDir, '.forge/reports', `requirements-${slug(pkg.rel)}.txt`);
          const ex = run(label('deps-export'), pkg.dir, 'uv', ['export', '--format', 'requirements-txt', '--no-hashes', '--no-dev', '--no-emit-project', '-o', tmp]);
          if (ex.exit === 0) req = tmp;
        }
        const args = [...(req ? ['-r', req] : []), '-f', 'json', '-o', out, '--progress-spinner', 'off'];
        let res = run(label('deps'), pkg.dir, 'pip-audit', args);
        if (res.missing) res = run(label('deps'), pkg.dir, 'uvx', ['pip-audit', ...args]);
        if (res.missing && !req) res = tool('deps', 'pip-audit', args);
        if (!fs.existsSync(out)) secMissing.push(`pip-audit (${pkg.rel}): ${res.missing ? 'not installed (pipx install pip-audit)' : tail(res.out, 1)}`);
      }
      if (want('licences')) {
        const [c, a] = py.python(['-c', PY_LICENCE_SCRIPT]);
        const res = run(label('licences'), pkg.dir, c, a);
        try {
          const skip = new Set(['pip', 'setuptools', 'wheel', conf.name].filter(Boolean).map((n) => n.toLowerCase()));
          for (const d of JSON.parse(res.stdout)) if (d.name && !skip.has(d.name.toLowerCase())) licencePkgs.push({ name: d.name, version: d.version, licence: pythonLicence(d) });
        } catch {
          licenceMissing.push(`${pkg.rel} (python environment not readable)`);
        }
      }
    }
  }

  // e2e
  let e2eExit;
  if (want('e2e')) {
    const dirs = [projectDir, ...packages.map((p) => p.dir)].filter((d, i, a) => a.indexOf(d) === i);
    const pwDir = dirs.find((d) => fs.readdirSync(d).some((f) => /^playwright\.config\./.test(f)));
    if (pwDir) {
      const res = run('e2e', pwDir, cfg.e2e.command, [], { shell: true });
      e2eExit = res.exit;
      say(`${res.exit === 0 ? 'PASS' : 'FAIL'} e2e`);
    }
  }

  // secrets + SAST on the branch
  if (want('secrets')) {
    const out = path.join(secDir, 'gitleaks.json');
    fs.mkdirSync(secDir, { recursive: true });
    const common = ['--no-banner', '--redact', '--report-format', 'json', '--report-path', out, '--exit-code', '0'];
    let res = run('secrets', projectDir, 'gitleaks', ['git', ...common, '--log-opts', `${baseRef}..HEAD`, '.']);
    if (!res.missing && !fs.existsSync(out)) res = run('secrets', projectDir, 'gitleaks', ['detect', ...common, '--source', '.', '--log-opts', `${baseRef}..HEAD`]);
    if (!fs.existsSync(out)) (required.has('secrets') ? secMissing : []).push(`gitleaks: ${res.missing ? 'not installed (brew install gitleaks)' : tail(res.out, 1)}`);
  }
  if (want('sast')) {
    const out = path.join(secDir, 'semgrep.json');
    fs.mkdirSync(secDir, { recursive: true });
    const res = run('sast', projectDir, 'semgrep', ['scan', '--config', 'p/default', '--metrics=off', '--json', '--output', out, '--quiet', '--baseline-commit', baseRef]);
    if (!fs.existsSync(out)) (required.has('sast') ? secMissing : []).push(`semgrep: ${res.missing ? 'not installed (brew install semgrep or pipx install semgrep)' : tail(res.out, 1)}`);
  }

  // NFR
  const nfr = want('nfr') ? await runNfr(projectDir, cfg.nfr ?? {}, run, say) : [];

  if (redRun) return { ok: unitExit === 0 && lcovs.length > 0, ranUnit: lcovs.length > 0, unitExit, unitOutput, steps };

  const secRead = fs.existsSync(secDir) ? readSecurityDir(secDir) : { findings: [], sources: [], unreadable: [] };
  const securityWanted = ['deps', 'secrets', 'sast'].some(want);
  const gates = evaluateGates({
    projectDir,
    cfg,
    added,
    lcovs: want('unit') ? lcovs : [],
    mutations,
    mutationDisabled: cfg.mutation.tool === 'none',
    e2eExit,
    steps,
    security: securityWanted ? { ...secRead, missing: secMissing } : undefined,
    licences: want('licences') && (required.has('licences') || licencePkgs.length) ? { ...evaluateLicences(licencePkgs, cfg.licences), missing: licenceMissing } : undefined,
    nfr,
  }).filter((g) => (want('unit') || !g.gate.startsWith('Coverage')) && (want('mutation') || !g.gate.startsWith('Mutation')));
  const ok = gates.every((g) => g.pass);
  const md = renderGates(key, base, gates);
  writeGatesReport(projectDir, key, md);
  return { ok, gates, md, unitExit, unitOutput };
}

// ---- NFR: bundle budget, Lighthouse, k6 ------------------------------------------------------
async function runNfr(projectDir, nfr, run, say) {
  const rows = [];
  for (const b of nfr.bundle ?? []) {
    const dir = path.resolve(projectDir, b.dir);
    if (!fs.existsSync(dir)) {
      rows.push({ gate: `Bundle size (${b.dir})`, threshold: `<= ${b.maxKb} KB`, result: 'build output missing', pass: false, detail: [] });
      continue;
    }
    let total = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (matchAny(path.relative(dir, f).split(path.sep).join('/'), [b.glob ?? '**/*.{js,css}'])) total += b.gzip === false ? fs.statSync(f).size : zlib.gzipSync(fs.readFileSync(f)).length;
      }
    };
    walk(dir);
    const kb = total / 1024;
    rows.push({ gate: `Bundle size (${b.dir}${b.gzip === false ? '' : ', gzip'})`, threshold: `<= ${b.maxKb} KB`, result: `${kb.toFixed(1)} KB`, pass: kb <= b.maxKb, detail: [] });
  }
  if (!nfr.lighthouse && !nfr.k6) return rows;
  const server = nfr.server ? await startServer(projectDir, nfr.server) : null;
  try {
    if (nfr.server && !server) {
      rows.push({ gate: 'NFR server', threshold: 'starts', result: `${nfr.server.url} did not respond`, pass: false, detail: [] });
      return rows;
    }
    const baseUrl = nfr.server?.url ?? nfr.baseUrl;
    if (nfr.lighthouse) {
      const out = path.join(projectDir, 'reports/nfr/lighthouse.json');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const url = new URL(nfr.lighthouse.path ?? '/', baseUrl).toString();
      const res = run('lighthouse', projectDir, 'npx', ['--yes', 'lighthouse@12', url, '--quiet', '--output=json', `--output-path=${out}`, '--chrome-flags=--headless=new --no-sandbox']);
      const j = readJson(out);
      if (!j) rows.push({ gate: 'Lighthouse', threshold: 'runs', result: `failed (log ${res.log})`, pass: false, detail: [] });
      else {
        const min = nfr.lighthouse.min ?? { performance: 0.9, accessibility: 0.95, 'best-practices': 0.9, seo: 0.9 };
        for (const [cat, m] of Object.entries(min)) {
          const score = j.categories?.[cat]?.score;
          rows.push({ gate: `Lighthouse ${cat}`, threshold: `>= ${Math.round(m * 100)}`, result: score == null ? 'not measured' : String(Math.round(score * 100)), pass: score != null && score >= m, detail: [] });
        }
      }
    }
    if (nfr.k6) {
      const out = path.join(projectDir, 'reports/nfr/k6-summary.json');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const res = run('k6', projectDir, 'k6', ['run', '--quiet', '--summary-export', out, '-e', `BASE_URL=${baseUrl ?? ''}`, nfr.k6.script]);
      rows.push({ gate: 'Load test (k6 thresholds)', threshold: 'thresholds in script', result: res.missing ? 'k6 not installed' : res.exit === 0 ? 'passed' : `exit ${res.exit} (log ${res.log})`, pass: res.exit === 0, detail: [] });
    }
  } finally {
    if (server) server.stop();
  }
  say('NFR checks done');
  return rows;
}

async function startServer(projectDir, s) {
  const child = spawn('bash', ['-c', s.command], { cwd: path.resolve(projectDir, s.cwd ?? '.'), detached: true, stdio: 'ignore', env: { ...process.env, CI: '1' } });
  const stop = () => {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  };
  const until = Date.now() + (s.readyTimeoutSec ?? 90) * 1000;
  while (Date.now() < until) {
    try {
      const r = await fetch(s.url);
      if (r.status < 500) return { stop };
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  stop();
  return null;
}

// ---- CLI ---------------------------------------------------------------------------------------
async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : d;
  };
  const projectDir = path.resolve(opt('--project', process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  const branch = git(projectDir, ['rev-parse', '--abbrev-ref', 'HEAD']).out;
  const key = opt('--key') ?? args.find((a, i) => !a.startsWith('--') && !['--project', '--key', '--only'].includes(args[i - 1])) ?? branch.match(/^(?:feature|bug|forge)\/([A-Z][A-Z0-9_]+-\d+)/)?.[1] ?? 'change';
  const only = opt('--only')?.split(',').map((s) => s.trim()) ?? null;
  const bad = (only ?? []).filter((s) => !ALL_STEPS.includes(s));
  if (bad.length) {
    console.error(`unknown step(s): ${bad.join(', ')}. Steps: ${ALL_STEPS.join(' ')}`);
    process.exit(2);
  }
  const r = await verify({ projectDir, key, only, quiet: args.includes('--json') });
  if (args.includes('--json')) console.log(JSON.stringify({ ok: r.ok, gates: r.gates }, null, 2));
  else console.log(`\n${r.md}\n\n${r.ok ? 'VERIFY PASSED' : 'VERIFY FAILED'} (${key})`);
  process.exit(r.ok ? 0 : 1);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error(`verify error: ${e.message}`);
    process.exit(2);
  });
}
