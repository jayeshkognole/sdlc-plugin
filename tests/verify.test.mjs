import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeProject, write, sh, PLUGIN_ROOT } from './helpers.mjs';
import { discoverPackages, pickScript, detectPm, pyConfigured } from '../plugins/forge/scripts/verify.mjs';
import { evaluateGates, readSecurityDir } from '../plugins/forge/scripts/gates.mjs';
import { parseNpmAudit, parsePipAudit, parseSemgrep, parseGitleaks, applyIgnores, countBySeverity } from '../plugins/forge/scripts/lib/security.mjs';
import { licenceAllowed, evaluateLicences, pythonLicence, nodePackages } from '../plugins/forge/scripts/lib/licences.mjs';
import { rankTemplates, evaluateRepo, copyTemplate, loadTemplates } from '../plugins/forge/scripts/scaffold.mjs';
import { loadConfig } from '../plugins/forge/hooks/core/common.mjs';

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'forge-v-')));
const COV = 'node --test --experimental-test-coverage --test-reporter=lcov --test-reporter-destination=coverage/lcov.info --test-reporter=spec --test-reporter-destination=stdout';

// ---- verify end to end on a tiny Node project ------------------------------------------------
function project({ lint = 'node -e 0' } = {}) {
  const dir = makeProject();
  fs.rmSync(path.join(dir, 'tests/app.test.ts'));
  fs.rmSync(path.join(dir, 'src/app.ts'));
  write(dir, 'package.json', JSON.stringify({ name: 'demo', private: true, type: 'module', scripts: { lint, test: 'node --test', 'test:cov': COV } }, null, 2));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.forge/config.json'), 'utf8'));
  cfg.verify.require = ['lint', 'unit'];
  cfg.mutation.tool = 'none';
  cfg.gates.allowNoMutationReport = true;
  fs.writeFileSync(path.join(dir, '.forge/config.json'), JSON.stringify(cfg, null, 2));
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'base']);
  sh(dir, 'git', ['switch', '-q', '-c', 'forge/APP-1-sum']);
  write(dir, 'src/sum.mjs', 'export function sum(a, b) {\n  return a + b;\n}\n');
  write(dir, 'tests/sum.test.mjs', "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from '../src/sum.mjs';\ntest('sum', () => assert.equal(sum(1, 2), 3));\n");
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'feat(APP-1): green']);
  return dir;
}
const verify = (dir, ...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/verify.mjs'), '--project', dir, ...a], { allowFail: true, env: { ...process.env, NODE_TEST_CONTEXT: '' } });

test('verify: lint + unit with LCOV + changed-line coverage pass on a clean change', () => {
  const dir = project();
  const r = verify(dir, '--only', 'lint,unit,licences', '--json');
  const out = JSON.parse(r.stdout);
  const g = Object.fromEntries(out.gates.map((x) => [x.gate, x]));
  assert.equal(g.lint.pass, true, JSON.stringify(g.lint));
  assert.equal(g['Unit tests'].pass, true);
  assert.equal(g['Coverage on changed lines'].pass, true, g['Coverage on changed lines'].result);
  assert.ok(!('Mutation score on changed code' in g), 'mutation step not requested');
  assert.equal(r.status, 0, r.stdout);
  assert.ok(!fs.existsSync(path.join(dir, '.forge/reports/APP-1-gates.md')), 'no gates report file');
});

test('verify: a failing lint fails verify, and a missing required step fails too', () => {
  const dir = project({ lint: 'node -e "process.exit(3)"' });
  const r = verify(dir, '--only', 'lint,typecheck', '--json');
  assert.equal(r.status, 1);
  const lint = JSON.parse(r.stdout).gates.find((x) => x.gate === 'lint');
  assert.match(lint.result, /exit 3/);
  const dir2 = project();
  const pj = JSON.parse(fs.readFileSync(path.join(dir2, 'package.json'), 'utf8'));
  delete pj.scripts.lint;
  fs.writeFileSync(path.join(dir2, 'package.json'), JSON.stringify(pj));
  const r2 = JSON.parse(verify(dir2, '--only', 'lint', '--json').stdout);
  assert.match(r2.gates.find((x) => x.gate === 'lint').result, /required/);
});

test('verify: stale coverage reports are never reused', () => {
  const dir = project();
  write(dir, 'coverage/lcov.info', `SF:${path.join(dir, 'src/sum.mjs')}\nDA:1,1\nDA:2,1\nend_of_record\n`);
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  pj.scripts['test:cov'] = 'node --test';
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pj));
  const out = JSON.parse(verify(dir, '--only', 'unit', '--json').stdout);
  assert.match(out.gates.find((g) => g.gate === 'Coverage on changed lines').result, /no LCOV report/);
});

test('verify: package discovery for single, workspace and backend/frontend layouts', () => {
  const d = tmp();
  write(d, 'package.json', '{"workspaces":["apps/*"]}');
  write(d, 'apps/web/package.json', '{}');
  write(d, 'backend/pyproject.toml', '[project]\nname="api"\n[tool.ruff]\n[tool.mypy]\n');
  write(d, 'node_modules/x/package.json', '{}');
  assert.deepEqual(discoverPackages(d).map((p) => `${p.rel}:${p.kind}`), ['.:node', 'backend:python']);
  const e = tmp();
  write(e, 'frontend/package.json', '{}');
  write(e, 'backend/pyproject.toml', '');
  assert.deepEqual(discoverPackages(e).map((p) => `${p.rel}:${p.kind}`).sort(), ['backend:python', 'frontend:node']);
  assert.deepEqual(discoverPackages(e, ['frontend']).map((p) => p.rel), ['frontend']);
  assert.equal(pickScript({ 'check:types': 'tsc' }, 'typecheck'), 'check:types');
  assert.equal(pickScript({ format: 'prettier -w .' }, 'format'), undefined, 'never runs a script that rewrites files');
  write(e, 'frontend/pnpm-lock.yaml', '');
  assert.equal(detectPm(path.join(e, 'frontend'), e), 'pnpm');
  const py = pyConfigured(path.join(d, 'backend'));
  assert.deepEqual([py.ruff, py.mypy, py.mutmut, py.name], [true, true, false, 'api']);
});

// ---- security --------------------------------------------------------------------------------
test('security: scanner reports are parsed, ignores need a reason, missing scanners fail the gate', () => {
  const npm = parseNpmAudit({ vulnerabilities: { lodash: { severity: 'high', range: '<4.17.21', via: [{ title: 'Prototype pollution', url: 'https://github.com/advisories/GHSA-1' }] }, x: { severity: 'low', via: ['lodash'] } } });
  assert.deepEqual(npm.findings.map((f) => [f.id, f.severity]), [['GHSA-1', 'high'], ['x', 'low']]);
  assert.equal(parsePipAudit({ dependencies: [{ name: 'django', version: '3.0', vulns: [{ id: 'PYSEC-1', aliases: ['CVE-1'] }] }] }).findings[0].severity, 'high');
  assert.equal(parseSemgrep({ results: [{ check_id: 'r', path: 'a.ts', start: { line: 3 }, extra: { severity: 'ERROR', message: 'sqli' } }] }).findings[0].severity, 'high');
  assert.equal(parseGitleaks([{ RuleID: 'aws', File: 'a', StartLine: 1 }]).findings[0].severity, 'critical');
  const ign = applyIgnores(npm.findings, [{ id: 'GHSA-1', reason: 'not reachable', until: '2999-01-01' }, { id: 'x' }]);
  assert.deepEqual(ign.map((f) => f.id), ['x'], 'an ignore without a reason does nothing');
  assert.deepEqual(applyIgnores(npm.findings, [{ id: 'GHSA-1', reason: 'r', until: '2000-01-01' }]).length, 2, 'expired ignores do nothing');
  assert.equal(countBySeverity(npm.findings).high, 1);

  const dir = tmp();
  write(dir, 'sec/npm-audit-root.json', JSON.stringify({ vulnerabilities: {} }));
  write(dir, 'sec/semgrep.json', JSON.stringify({ results: [] }));
  write(dir, 'sec/review.findings.json', JSON.stringify({ findings: [{ severity: 'critical', title: 'IDOR', where: 'api/x.ts:3' }] }));
  const sec = readSecurityDir(path.join(dir, 'sec'));
  assert.equal(sec.sources.length, 3);
  const cfg = loadConfig(dir);
  const gate = (security) => evaluateGates({ projectDir: dir, cfg, added: new Map(), mutationDisabled: true, security }).find((g) => g.gate === 'Security scanners');
  assert.equal(gate({ ...sec, missing: [] }).pass, false, 'critical finding blocks');
  assert.equal(gate({ findings: [], sources: ['semgrep.json'], unreadable: [], missing: ['gitleaks: not installed'] }).pass, false, 'missing scanner blocks');
  assert.equal(gate({ findings: [], sources: ['semgrep.json'], unreadable: [], missing: [] }).pass, true);
  assert.equal(gate({ findings: [], sources: [], unreadable: [], missing: [] }).pass, false, 'no reports at all blocks');
});

// ---- licences ----------------------------------------------------------------------------------
test('licences: SPDX expressions, Python metadata and node_modules', () => {
  const allowed = ['MIT', 'Apache-2.0', 'BSD-3-Clause'];
  assert.equal(licenceAllowed('MIT', allowed), true);
  assert.equal(licenceAllowed('(MIT OR GPL-3.0)', allowed), true);
  assert.equal(licenceAllowed('MIT AND GPL-3.0', allowed), false);
  assert.equal(licenceAllowed('Apache-2.0 WITH LLVM-exception', allowed), true);
  assert.equal(licenceAllowed('AGPL-3.0-only', allowed), false);
  assert.equal(licenceAllowed('', allowed), false);
  assert.equal(licenceAllowed('UNLICENSED', allowed), false);
  assert.equal(licenceAllowed({ type: 'MIT' }, allowed), true);
  assert.equal(pythonLicence({ classifiers: ['License :: OSI Approved :: BSD License'] }), 'BSD-3-Clause');
  assert.equal(pythonLicence({ licenseExpression: 'MIT' }), 'MIT');
  const pk = [
    { name: 'a', version: '1', licence: 'MIT' },
    { name: 'gpl-lib', version: '2', licence: 'GPL-3.0' },
    { name: 'ok-by-human', version: '1', licence: 'GPL-2.0' },
  ];
  const r = evaluateLicences(pk, { allowed, exceptions: [{ name: 'ok-by-human', reason: 'dev tool only' }] });
  assert.deepEqual(r.violations.map((v) => v.name), ['gpl-lib']);
  const d = tmp();
  write(d, 'node_modules/left-pad/package.json', '{"name":"left-pad","version":"1.0.0","license":"WTFPL"}');
  write(d, 'node_modules/@s/x/package.json', '{"name":"@s/x","version":"2.0.0","license":"MIT"}');
  assert.deepEqual(nodePackages(d).map((p) => `${p.name}:${p.licence}`).sort(), ['@s/x:MIT', 'left-pad:WTFPL']);
});

// ---- scaffold ---------------------------------------------------------------------------------
test('scaffold: catalogue is pinned, React/Node/Python only, and ranked by stack', () => {
  const cat = loadTemplates();
  for (const t of cat.templates) {
    assert.match(t.sha, /^[0-9a-f]{40}$/, `${t.id} pinned to a full SHA`);
    assert.ok(t.stack.some((s) => ['react', 'node', 'python'].includes(s)), `${t.id} is React / Node / Python`);
    assert.ok(!/@latest/.test(JSON.stringify(t)), `${t.id} never @latest`);
  }
  assert.equal(rankTemplates(cat, ['python', 'fastapi', 'react'])[0].id, 'fastapi-react');
  const t = cat.templates[0];
  const now = Date.parse('2026-12-09');
  assert.equal(evaluateRepo({ license: { spdx_id: 'MIT' }, pushed_at: '2026-12-01', stargazers_count: 5000, archived: false }, t, cat.defaults, now).ok, true);
  const bad = evaluateRepo({ license: { spdx_id: 'NOASSERTION' }, pushed_at: '2024-01-01', stargazers_count: 10, archived: true }, t, cat.defaults, now);
  assert.equal(bad.problems.length, 4);
  assert.equal(evaluateRepo({ license: { spdx_id: 'NOASSERTION' }, pushed_at: '2026-12-01', stargazers_count: 5000 }, { ...t, licence_override: 'MIT' }, cat.defaults, now).ok, true);
});

test('scaffold: copy never overwrites, merges .gitignore, skips agent folders and .env', () => {
  const src = tmp();
  const dest = tmp();
  write(src, 'src/index.ts', 'x');
  write(src, 'README.md', 'template readme');
  write(src, '.gitignore', 'node_modules\ndist\n');
  write(src, '.claude/settings.json', '{"hooks":{}}');
  write(src, 'backend/.env', 'SECRET=changethis');
  write(dest, 'README.md', 'mine');
  write(dest, '.gitignore', 'node_modules\n');
  const r = copyTemplate(src, dest, ['.git', '.claude', '.env'], { conflictsDir: path.join(dest, '.forge/scaffold/conflicts') });
  assert.deepEqual(r.copied, ['src/index.ts']);
  assert.deepEqual(r.conflicts, ['README.md']);
  assert.equal(fs.readFileSync(path.join(dest, 'README.md'), 'utf8'), 'mine');
  assert.equal(fs.readFileSync(path.join(dest, '.forge/scaffold/conflicts/README.md'), 'utf8'), 'template readme');
  assert.match(fs.readFileSync(path.join(dest, '.gitignore'), 'utf8'), /dist/);
  assert.ok(!fs.existsSync(path.join(dest, '.claude')));
  assert.ok(!fs.existsSync(path.join(dest, 'backend/.env')));
});

// ---- backlog, readiness, status ---------------------------------------------------------------
test('backlog: local tickets, status suggestion and readiness checklist', () => {
  const dir = makeProject();
  const cli = (...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });
  const a = JSON.parse(cli('ticket', 'new', '--title', 'Sign up with email', '--feature', 'F-01', '--priority', 'P1').stdout);
  const b = JSON.parse(cli('ticket', 'new', '--title', 'Export CSV', '--depends', a.key).stdout);
  assert.deepEqual([a.key, b.key], ['APP-1', 'APP-2']);
  assert.match(fs.readFileSync(path.join(dir, 'backlog/APP-2.md'), 'utf8'), /depends_on: APP-1/);
  cli('ticket', 'set', 'APP-1', 'done');
  const list = JSON.parse(cli('ticket', 'list').stdout);
  assert.deepEqual(list.map((t) => `${t.key}:${t.status}`), ['APP-1:done', 'APP-2:todo']);
  assert.match(JSON.parse(cli('status', '--json').stdout).suggestion, /forge:brainstorm APP-2/);
  assert.equal(cli('ticket', 'set', 'APP-2', 'shipped').status, 2);

  assert.equal(cli('readiness').status, 1);
  write(dir, 'ops/readiness.md', '- [x] **required** Backups\n- [ ] **required** Privacy policy\n- [n/a] **required** SSO\n- [ ] nice to have\n');
  const r = JSON.parse(cli('readiness').stdout);
  assert.deepEqual([r.ok, r.required, r.open, r.optionalOpen], [false, 3, ['Privacy policy'], 1]);
});
