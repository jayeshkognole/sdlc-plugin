import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseDiffAddedLines, parseLcov, changedLineCoverage, strykerScore, mutmutScore } from '../plugins/forge/scripts/gates.mjs';
import { buildMarketplace } from '../scripts/build-marketplace.mjs';
import { makeProject, write, sh, PLUGIN_ROOT, REPO_ROOT, brainstorm, runHook } from './helpers.mjs';

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,0 +2,3 @@
+line2
+line3
+line4
@@ -10 +12 @@
-old
+new
diff --git a/old.ts b/old.ts
--- a/old.ts
+++ /dev/null
@@ -1 +0,0 @@
-gone
`;

test('gates: diff parsing gives added line numbers', () => {
  const m = parseDiffAddedLines(DIFF);
  assert.deepEqual([...m.get('src/a.ts')], [2, 3, 4, 12]);
  assert.ok(!m.has('old.ts'));
});

test('gates: changed-line coverage ignores non-instrumented lines and test files', () => {
  const lcov = parseLcov('SF:src/a.ts\nDA:2,1\nDA:3,0\nDA:12,4\nend_of_record\n', '/p');
  const added = new Map([
    ['src/a.ts', new Set([2, 3, 4, 12])],
    ['src/a.test.ts', new Set([1])],
    ['src/b.ts', new Set([1])],
  ]);
  const r = changedLineCoverage(added, lcov, (f) => f.endsWith('.test.ts'));
  assert.equal(r.instrumented, 3);
  assert.equal(r.hit, 2);
  assert.equal(Math.round(r.percent), 67);
  assert.deepEqual(r.perFile[0].uncovered, [3]);
  assert.deepEqual(r.notInstrumented, ['src/b.ts']);
});

test('gates: mutation scores', () => {
  const report = { files: { 'src/a.ts': { mutants: [{ status: 'Killed' }, { status: 'Survived' }, { status: 'Timeout' }, { status: 'NoCoverage' }, { status: 'CompileError' }] }, 'src/other.ts': { mutants: [{ status: 'Survived' }] } } };
  const s = strykerScore(report, new Set(['src/a.ts']), '/p');
  assert.equal(s.total, 4);
  assert.equal(s.percent, 50);
  assert.equal(mutmutScore({ killed: 7, timeout: 1, survived: 1, no_tests: 1 }).percent, 80);
});

test('gates CLI: fails below threshold and writes a report', () => {
  const dir = makeProject();
  sh(dir, 'git', ['checkout', '-q', '-b', 'forge/PROJ-1-x']);
  write(dir, 'src/app.ts', 'export const x = 1;\nexport const y = 2;\nexport const z = 3;\n');
  write(dir, 'coverage/lcov.info', `SF:${path.join(dir, 'src/app.ts')}\nDA:1,1\nDA:2,0\nDA:3,0\nend_of_record\n`);
  const r = sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/gates.mjs'), '--project', dir, '--key', 'PROJ-1', '--mutation-tool', 'none', '--json'], { allowFail: true });
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(out.gates[0].pass, false);
  assert.match(out.gates[0].result, /0\.0% \(0\/2\)/);
  assert.ok(fs.existsSync(path.join(dir, '.forge/reports/PROJ-1-gates.md')));
});

test('forge.mjs: status suggestion, gate and new brainstorm', () => {
  const dir = makeProject();
  const cli = (...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });
  assert.match(JSON.parse(cli('status', '--json').stdout).suggestion, /forge:spec/);
  assert.equal(JSON.parse(cli('new-brainstorm', 'PROJ-5', '--title', 'Export').stdout).created, true);
  assert.match(fs.readFileSync(path.join(dir, 'brainstorm/PROJ-5.md'), 'utf8'), /status: draft/);
  assert.equal(cli('gate', 'PROJ-5').status, 1);
  runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-5' });
  assert.equal(cli('gate', 'PROJ-5').status, 0);
  assert.match(JSON.parse(cli('status', '--json').stdout).suggestion, /forge:go PROJ-5/);
  const acc = JSON.parse(cli('access', 'check', 'src/x.ts', '.env').stdout);
  assert.deepEqual(acc.map((a) => a.read), ['allow', 'deny']);
});

test('APPROVE prompts update spec.md', () => {
  const dir = makeProject();
  fs.copyFileSync(path.join(PLUGIN_ROOT, 'templates/spec.md'), path.join(dir, 'spec.md'));
  runHook('go-capture.mjs', { cwd: dir, prompt: 'APPROVE SPEC' });
  assert.match(fs.readFileSync(path.join(dir, 'spec.md'), 'utf8'), /spec_status: approved\nspec_approved_by: Test Human/);
});

test('marketplace: forge first, every source exists, profiles valid', () => {
  const { marketplace } = buildMarketplace();
  const vendor = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'vendor/vendor.json'), 'utf8'));
  assert.equal(marketplace.plugins[0].name, 'forge');
  const names = new Set();
  for (const p of marketplace.plugins) {
    assert.ok(!names.has(p.name), `duplicate plugin name ${p.name}`);
    names.add(p.name);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, p.source)), p.source);
    assert.ok(p.category in vendor.profiles, `${p.name} profile ${p.category}`);
    for (const s of p.skills ?? []) assert.ok(fs.existsSync(path.join(REPO_ROOT, p.source, s)), `${p.name}: ${s}`);
  }
});

test('every Forge skill has a name matching its folder and a description', () => {
  const dir = path.join(PLUGIN_ROOT, 'skills');
  for (const s of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, s, 'SKILL.md'), 'utf8');
    assert.match(text, new RegExp(`^---\\nname: ${s}\\ndescription: .{40,}`), s);
  }
});

test('brainstorm helper', () => assert.match(brainstorm('X-1'), /status: draft/));
