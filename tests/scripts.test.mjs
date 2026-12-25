import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from '../plugins/forge/scripts/lib/ffmpeg.mjs';
import { parseDiffAddedLines, parseLcov, changedLineCoverage, strykerScore, mutmutScore } from '../plugins/forge/scripts/gates.mjs';
import { buildMarketplace } from '../scripts/build-marketplace.mjs';
import { rank } from '../plugins/forge/scripts/next.mjs';
import { makeProject, write, sh, PLUGIN_ROOT, REPO_ROOT, brainstorm, runHook, decisionOf } from './helpers.mjs';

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

test('GO writes only brainstorm/KEY.md: no GO log file, record lives in its frontmatter', () => {
  const dir = makeProject();
  assert.ok(!fs.existsSync(path.join(dir, '.forge/go-log.jsonl')), 'init creates no GO log');
  write(dir, 'brainstorm/PROJ-5.md', brainstorm('PROJ-5'));
  runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-5' });
  assert.ok(!fs.existsSync(path.join(dir, '.forge/go-log.jsonl')));
  assert.match(fs.readFileSync(path.join(dir, 'brainstorm/PROJ-5.md'), 'utf8'), /^go_record: \{.*"sig":/m);
  assert.deepEqual(sh(dir, 'git', ['status', '--porcelain']).stdout.trim().split('\n'), ['?? brainstorm/PROJ-5.md']);
});

test('gates CLI: fails below threshold and writes no report file', () => {
  const dir = makeProject();
  sh(dir, 'git', ['checkout', '-q', '-b', 'forge/PROJ-1-x']);
  write(dir, 'src/app.ts', 'export const x = 1;\nexport const y = 2;\nexport const z = 3;\n');
  write(dir, 'coverage/lcov.info', `SF:${path.join(dir, 'src/app.ts')}\nDA:1,1\nDA:2,0\nDA:3,0\nend_of_record\n`);
  const r = sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/gates.mjs'), '--project', dir, '--key', 'PROJ-1', '--mutation-tool', 'none', '--json'], { allowFail: true });
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(out.gates[0].pass, false);
  assert.match(out.gates[0].result, /0\.0% \(0\/2\)/);
  assert.ok(!fs.existsSync(path.join(dir, '.forge/reports/PROJ-1-gates.md')));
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

test('cost mode: init sets lean by default or full on request; gate reports it; Claude cannot change it', () => {
  const lean = makeProject();
  const cli = (dir, ...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });
  assert.equal(JSON.parse(fs.readFileSync(path.join(lean, '.forge/config.json'), 'utf8')).cost, 'lean');
  assert.equal(JSON.parse(cli(lean, 'status', '--json').stdout).cost, 'lean');

  const full = makeProject({ init: false });
  sh(full, 'node', [path.join(PLUGIN_ROOT, 'scripts/init-project.mjs'), '--project', full, '--quiet', '--cost', 'full']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(full, '.forge/config.json'), 'utf8')).cost, 'full');
  write(full, 'brainstorm/PROJ-5.md', brainstorm('PROJ-5'));
  runHook('go-capture.mjs', { cwd: full, prompt: 'GO PROJ-5' });
  assert.equal(JSON.parse(cli(full, 'gate', 'PROJ-5', '--json').stdout).cost, 'full');
  assert.equal(runHook('guard.mjs', { cwd: full, tool_name: 'Edit', tool_input: { file_path: path.join(full, '.forge/config.json'), old_string: '"full"', new_string: '"lean"' } }).json.hookSpecificOutput.permissionDecision, 'deny');

  const bad = makeProject({ init: false });
  assert.equal(sh(bad, 'node', [path.join(PLUGIN_ROOT, 'scripts/init-project.mjs'), '--project', bad, '--quiet', '--cost', 'cheap'], { allowFail: true }).status, 2);
});

test('models per stage: default inherit, init flags set them, gate reports them, bad value rejected', () => {
  const init = (dir, ...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/init-project.mjs'), '--project', dir, '--quiet', ...a], { allowFail: true });
  const cli = (dir, ...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });
  const d = makeProject();
  assert.deepEqual(JSON.parse(cli(d, 'status', '--json').stdout).models, { brainstorm: 'inherit', implement: 'inherit', test: 'inherit' });

  const m = makeProject({ init: false });
  init(m, '--model-brainstorm', 'opus', '--model-implement', 'sonnet', '--model-test', 'haiku');
  write(m, 'brainstorm/PROJ-6.md', brainstorm('PROJ-6'));
  runHook('go-capture.mjs', { cwd: m, prompt: 'GO PROJ-6' });
  assert.deepEqual(JSON.parse(cli(m, 'gate', 'PROJ-6', '--json').stdout).models, { brainstorm: 'opus', implement: 'sonnet', test: 'haiku' });

  const bad = makeProject({ init: false });
  assert.equal(init(bad, '--model-test', 'gpt').status, 2);

  // versioned names resolve to the alias; a non-current version warns; invalid config values warn and inherit
  const v = makeProject({ init: false });
  init(v, '--model-implement', 'claude-sonnet-5-5', '--model-test', 'opus-5.5');
  const st = JSON.parse(cli(v, 'status', '--json').stdout);
  assert.equal(st.models.implement, 'sonnet');
  assert.equal(st.models.test, 'opus');
  assert.equal(st.modelWarnings, undefined);
  const cfgPath = path.join(v, '.forge/config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.models = { brainstorm: 'opus-4.1', implement: 'gpt-9', test: 'haiku' };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));
  const st2 = JSON.parse(cli(v, 'status', '--json').stdout);
  assert.deepEqual(st2.models, { brainstorm: 'opus', implement: 'inherit', test: 'haiku' });
  assert.equal(st2.modelWarnings.length, 2);
});

test('effort per stage: default inherit, init flags set them, gate reports them, bad value rejected or inherited', () => {
  const init = (dir, ...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/init-project.mjs'), '--project', dir, '--quiet', ...a], { allowFail: true });
  const cli = (dir, ...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });
  const d = makeProject();
  assert.deepEqual(JSON.parse(cli(d, 'status', '--json').stdout).effort, { brainstorm: 'inherit', implement: 'inherit', test: 'inherit' });

  const e = makeProject({ init: false });
  init(e, '--effort-brainstorm', 'High', '--effort-implement', 'medium', '--effort-test', 'ultrathink');
  write(e, 'brainstorm/PROJ-8.md', brainstorm('PROJ-8'));
  runHook('go-capture.mjs', { cwd: e, prompt: 'GO PROJ-8' });
  assert.deepEqual(JSON.parse(cli(e, 'gate', 'PROJ-8', '--json').stdout).effort, { brainstorm: 'high', implement: 'medium', test: 'max' });

  assert.equal(init(makeProject({ init: false }), '--effort-test', 'turbo').status, 2);

  const cfgPath = path.join(e, '.forge/config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.effort = { brainstorm: 'xhigh', implement: 'huge' };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));
  const st = JSON.parse(cli(e, 'status', '--json').stdout);
  assert.deepEqual(st.effort, { brainstorm: 'xhigh', implement: 'inherit', test: 'inherit' });
  assert.equal(st.effortWarnings.length, 1);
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

test('init creates an executable verify.sh that is human-owned', async () => {
  const fs = await import('node:fs');
  const dir = makeProject();
  const f = path.join(dir, 'verify.sh');
  assert.ok(fs.statSync(f).mode & 0o100, 'executable');
  const txt = fs.readFileSync(f, 'utf8');
  assert.ok(!txt.includes('__FORGE_SCRIPTS__'));
  assert.ok(!txt.includes('/Users/') && !txt.includes(PLUGIN_ROOT), 'no machine-specific path baked in');
  assert.equal(sh(dir, 'bash', ['-n', f], { allowFail: true }).status, 0, 'valid bash');
  // self-contained: the verifier is copied into the project, so only node is needed (CI, no Claude, no Forge install)
  assert.ok(fs.existsSync(path.join(dir, '.forge/verify/scripts/verify.mjs')));
  assert.ok(fs.existsSync(path.join(dir, '.forge/verify/hooks/core/common.mjs')));
  assert.ok(fs.existsSync(path.join(dir, '.github/workflows/forge-verify.yml')));
  const bare = { ...process.env, HOME: dir, CLAUDE_CONFIG_DIR: path.join(dir, 'nope'), FORGE_SCRIPTS: '', CLAUDE_PLUGIN_ROOT: '', CLAUDE_PROJECT_DIR: '' };
  const ran = sh(dir, 'bash', [f, '--only', 'nonsense'], { allowFail: true, env: bare });
  assert.equal(ran.status, 2);
  assert.match(ran.stderr, /unknown step/, 'the bundled verifier ran with no Forge or Claude present');
  // an old project without the bundle gets a clear fix
  fs.rmSync(path.join(dir, '.forge/verify'), { recursive: true });
  const none = sh(dir, 'bash', [f], { allowFail: true, env: bare });
  assert.equal(none.status, 2);
  assert.match(none.stderr, /refresh-verify/);
  // --refresh-verify restores it
  sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts', 'init-project.mjs'), '--project', dir, '--quiet', '--refresh-verify']);
  assert.ok(fs.existsSync(path.join(dir, '.forge/verify/scripts/verify.mjs')));
});

test('goldfish reviewer: single read-only agent; brainstorm template has EGM sections', () => {
  const agent = fs.readFileSync(path.join(PLUGIN_ROOT, 'agents/goldfish.md'), 'utf8');
  assert.match(agent, /^---\nname: goldfish\n/);
  assert.match(agent, /^tools: Read, Grep, Glob$/m, 'read-only tools only');
  const tpl = fs.readFileSync(path.join(PLUGIN_ROOT, 'templates/brainstorm.md'), 'utf8');
  for (const h of ['## Hypothesis', '## Non-goals', '## Alternatives rejected', '## Goldfish review']) assert.ok(tpl.includes(h), h);
  assert.ok(fs.readFileSync(path.join(PLUGIN_ROOT, 'templates/spec.md'), 'utf8').includes('## 14. Change log'), 'spec change log');
  const cfg = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'templates/project/config.json'), 'utf8'));
  assert.equal(cfg.brainstorm.freshReview, 'auto');
});

test('worktree: add needs GO, guards check the worktree, remove needs a push and cleans the main checkout', () => {
  const dir = makeProject();
  const remote = fs.realpathSync(fs.mkdtempSync(path.join(path.dirname(dir), 'forge-remote-')));
  sh(remote, 'git', ['init', '-q', '--bare']);
  sh(dir, 'git', ['remote', 'add', 'origin', remote]);
  sh(dir, 'git', ['push', '-q', 'origin', 'master']);
  const cli = (...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });
  const branch = 'feature/PROJ-7-export-csv';
  write(dir, 'brainstorm/PROJ-7.md', brainstorm('PROJ-7'));
  assert.equal(cli('worktree', 'add', branch, '--base', 'master').status, 1, 'no GO, no worktree');
  runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-7' });
  const add = JSON.parse(cli('worktree', 'add', branch, '--base', 'master', '--json').stdout);
  assert.equal(add.ok, true);
  const wt = add.worktree;
  assert.ok(wt.startsWith(path.join(dir, '.forge/worktrees/')));
  assert.ok(fs.existsSync(path.join(wt, 'brainstorm/PROJ-7.md')), 'brainstorm copied in');
  assert.equal(sh(dir, 'git', ['status', '--porcelain']).stdout.includes('.forge/worktrees'), false, 'worktrees are git-excluded');

  // guards resolve paths, branch and red records against the worktree
  const pre = (tool_name, tool_input, cwd = dir) => decisionOf(runHook('guard.mjs', { cwd, tool_name, tool_input }, { CLAUDE_PROJECT_DIR: dir }));
  assert.equal(pre('Write', { file_path: path.join(wt, 'tests/x.test.ts'), content: 'x' }), 'allow');
  assert.equal(pre('Write', { file_path: path.join(wt, 'src/x.ts'), content: 'x' }), 'deny', 'TDD: no red run in the worktree yet');
  assert.equal(pre('Bash', { command: `echo x > ${path.join(wt, 'src/y.ts')}` }), 'deny');
  assert.equal(pre('Bash', { command: 'echo x > src/y.ts' }, wt), 'deny', 'cwd inside the worktree');
  assert.equal(pre('Read', { file_path: path.join(wt, '.env') }), 'deny');
  assert.equal(pre('Edit', { file_path: path.join(wt, '.forge/allowed-paths'), old_string: 'a', new_string: 'b' }), 'deny');
  assert.equal(pre('Read', { file_path: path.join(wt, 'private/notes.txt') }), 'ask');
  assert.equal(pre('Read', { file_path: path.join(wt, 'src/app.ts') }), 'allow');
  assert.equal(pre('Bash', { command: 'git commit -m "feat(PROJ-7): export"' }, wt), 'allow', 'commit runs on the worktree branch');
  assert.equal(pre('Bash', { command: 'git commit -m "feat(PROJ-7): export"' }, dir), 'deny', 'main checkout stays on master');

  assert.equal(cli('worktree', 'remove', branch).status, 1, 'unpushed: kept');
  write(wt, 'tests/x.test.ts', 'test("x", () => {});\n');
  sh(wt, 'git', ['add', '-A']);
  sh(wt, 'git', ['commit', '-q', '-m', 'feat(PROJ-7): export']);
  assert.equal(cli('worktree', 'remove', branch).status, 1, 'committed but not pushed: kept');
  sh(wt, 'git', ['push', '-q', '-u', 'origin', branch]);
  const rm = JSON.parse(cli('worktree', 'remove', branch, '--json').stdout);
  assert.equal(rm.removed, true);
  assert.equal(fs.existsSync(wt), false);
  assert.deepEqual(rm.cleaned, ['brainstorm/PROJ-7.md']);
  assert.equal(sh(dir, 'git', ['status', '--porcelain']).stdout.trim(), '', 'main checkout clean');
  assert.equal(sh(dir, 'git', ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim(), 'master');
});

test('next: ranks by priority and unblocking, skips done / active / blocked / in-flight, bounded', () => {
  const t = (key, extra = {}) => ({ key, title: key, type: 'feature', status: 'todo', priority: 'P2', depends_on: '', ...extra });
  const tickets = [
    t('APP-1', { priority: 'P1' }),
    t('APP-2', { priority: 'P3' }),
    t('APP-3', { priority: 'P3', depends_on: 'APP-2' }),
    t('APP-4', { priority: 'P3', depends_on: 'APP-2' }),
    t('APP-5', { priority: 'P0', status: 'done' }),
    t('APP-6', { priority: 'P0', status: 'In Progress' }),
    t('APP-7', { priority: 'P0' }),
    t('APP-8', { priority: 'P2', type: 'bug', hasAC: true }),
    t('APP-9', { priority: 'P1', depends_on: 'APP-5' }),
  ];
  const r = rank(tickets, { inFlight: new Set(['APP-7']) });
  assert.deepEqual(r.top.map((x) => x.key), ['APP-1', 'APP-9', 'APP-8']);
  assert.ok(r.candidates.find((x) => x.key === 'APP-2').reasons.some((s) => /unblocks 2/.test(s)));
  const why = Object.fromEntries(r.skipped.map((s) => [s.key, s.why]));
  assert.match(why['APP-3'], /blocked by APP-2/);
  assert.match(why['APP-6'], /in progress/);
  assert.match(why['APP-7'], /in progress/);
  assert.ok(!r.candidates.some((x) => x.key === 'APP-5'), 'done tickets are not ranked');
  assert.equal(rank(Array.from({ length: 250 }, (_, i) => t(`APP-${i + 1}`))).truncated, true);
});

test('next CLI: reads the local backlog and skips tickets with a branch', () => {
  const dir = makeProject();
  const cli = (...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });
  cli('ticket', 'new', '--title', 'Low thing', '--priority', 'P3');
  cli('ticket', 'new', '--title', 'Urgent thing', '--priority', 'P0');
  cli('ticket', 'new', '--title', 'Being built', '--priority', 'P0');
  sh(dir, 'git', ['branch', 'feature/APP-3-being-built']);
  const r = JSON.parse(sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/next.mjs'), '--project', dir]).stdout);
  assert.deepEqual(r.top.map((x) => x.key), ['APP-2', 'APP-1']);
  assert.deepEqual(r.skipped, [{ key: 'APP-3', why: 'already in progress' }]);
});

const ff = (() => { try { return findFfmpeg(); } catch { return null; } })();
const reelClip = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-'));
  const f = path.join(d, 'clip.mp4');
  sh(d, ff.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-f', 'lavfi', '-i', 'color=c=black:s=320x568:d=3',
    '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f]);
  return f;
};

test('reel-loudness normalises to -14 LUFS', { skip: !ff && 'ffmpeg not found' }, () => {
  const f = reelClip();
  const r = sh(path.dirname(f), 'node', [path.join(PLUGIN_ROOT, 'scripts/reel-loudness.mjs'), f]);
  const j = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.ok(Math.abs(j.out.I + 14) <= 1, `I=${j.out.I}`);
  assert.ok(j.out.TP <= -1, `TP=${j.out.TP}`);
  assert.ok(fs.existsSync(j.file));
});

test('reel-loudness exits 2 without ffmpeg', () => {
  const r = spawnSync(process.execPath, [path.join(PLUGIN_ROOT, 'scripts/reel-loudness.mjs'), 'x.mp4'], {
    encoding: 'utf8', env: { PATH: '' },
  });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /ffmpeg not found/);
});

test('reel-frames writes a strip', { skip: !ff && 'ffmpeg not found' }, () => {
  const f = reelClip();
  const out = path.join(path.dirname(f), 'strip.jpg');
  sh(path.dirname(f), 'node', [path.join(PLUGIN_ROOT, 'scripts/reel-frames.mjs'), f, '0.5', '1.5', '2.5', '--out', out]);
  assert.ok(fs.statSync(out).size > 0);
});

test('doctor gtm adds reel checks', () => {
  const d = makeProject();
  const doc = (p) => JSON.parse(sh(d, 'node', [path.join(PLUGIN_ROOT, 'scripts/doctor.mjs'), '--project', d, '--profile', p, '--json', '--quick'], { allowFail: true }).stdout);
  const reelAreas = ['ffmpeg', 'Reel voice (kokoro)', 'HyperFrames'];
  const gtm = doc('core,gtm').results;
  for (const a of reelAreas) {
    const r = gtm.find((x) => x.area === a);
    assert.ok(r, a);
    assert.ok(['pass', 'warn'].includes(r.status), `${a}: ${r.status}`);
  }
  assert.equal(doc('core').results.filter((x) => reelAreas.includes(x.area)).length, 0);
});

test('init adds reel ignores once', () => {
  const d = makeProject();
  sh(d, 'node', [path.join(PLUGIN_ROOT, 'scripts/init-project.mjs'), '--project', d, '--quiet']);
  const lines = fs.readFileSync(path.join(d, '.gitignore'), 'utf8').split('\n');
  for (const l of ['gtm/reels/**/video/', 'gtm/reels/**/out/'])
    assert.equal(lines.filter((x) => x === l).length, 1, l);
});
