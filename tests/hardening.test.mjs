import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeProject, runHook, decisionOf, write, sh, brainstorm, PLUGIN_ROOT } from './helpers.mjs';
import { verifyGo, contractHash, parseHumanPrompt } from '../plugins/forge/hooks/core/confirm.mjs';
import { inlineScripts, literalPaths, writesFiles } from '../plugins/forge/hooks/core/inline.mjs';
import { addedWeakeners, packageJsonGateChange, pyprojectGateChange } from '../plugins/forge/hooks/core/test-protection.mjs';
import { sign, verifySigned, keyPath } from '../plugins/forge/hooks/core/sign.mjs';
import { setFrontmatterFields } from '../plugins/forge/hooks/core/common.mjs';
import { checkBrainstormTransition } from '../plugins/forge/hooks/core/status-guard.mjs';

const pre = (cwd, tool_name, tool_input) => decisionOf(runHook('guard.mjs', { cwd, tool_name, tool_input, hook_event_name: 'PreToolUse' }));
const forge = (dir, ...a) => sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir], { allowFail: true });

/** A Forge project whose unit tests run with node:test (no npm install needed). */
function nodeProject() {
  const dir = makeProject();
  fs.rmSync(path.join(dir, 'tests/app.test.ts'));
  write(dir, 'package.json', `${JSON.stringify({ name: 'demo', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`);
  fs.mkdirSync(path.join(dir, 'node_modules'));
  write(dir, 'tests/base.test.mjs', "import test from 'node:test';\ntest('base', () => {});\n");
  for (const k of ['PROJ-8', 'PROJ-9', 'APP-1', 'APP-2']) write(dir, `brainstorm/${k}.md`, brainstorm(k)); // red_record lives here
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'node project']);
  return dir;
}

// ---- inline interpreter code ---------------------------------------------------------
test('inline: finds interpreter code, its writes and literal paths', () => {
  const [n] = inlineScripts(`node -e "require('fs').appendFileSync('.forge/go-log.jsonl','x')"`, '/p');
  assert.deepEqual([n.interp, n.source, n.writes, n.paths], ['node', 'inline', true, ['.forge/go-log.jsonl']]);
  const [h] = inlineScripts('python3 - <<EOF\nfrom pathlib import Path\nPath("src/a.py").write_text("x")\nEOF', '/p');
  assert.deepEqual([h.source, h.writes, h.paths], ['heredoc', true, ['src/a.py']]);
  assert.equal(inlineScripts('python3 -m pytest -q', '/p').length, 0);
  assert.equal(inlineScripts('echo x | python3', '/p')[0].source, 'stdin');
  assert.equal(writesFiles("print(open('w.json').read())"), false, 'read mode is not a write');
  assert.equal(writesFiles("open('a.txt', 'w')"), true);
  assert.equal(writesFiles("process.stdout.write('x'); 'a'.replace('a','b')"), false);
  assert.deepEqual(literalPaths(`require('node:fs'); x('src/a.ts'); y("https://x.y/z"); z('.env')`), ['src/a.ts', '.env']);
});

test('inline: interpreter bypasses of the guards are closed', () => {
  const dir = nodeProject();
  assert.equal(pre(dir, 'Bash', { command: `node -e "require('fs').appendFileSync('.forge/config.json','{}')"` }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: `python3 -c "print(open('.env').read())"` }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: `python3 -c "import os; os.remove(os.environ['X'])"` }), 'ask', 'writes to paths Forge cannot see');
  assert.equal(pre(dir, 'Bash', { command: 'echo "x" | python3' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: `node -e "console.log(require('./package.json').name)"` }), 'allow');
  sh(dir, 'git', ['switch', '-q', '-c', 'forge/PROJ-3-x']);
  assert.equal(pre(dir, 'Bash', { command: `python3 -c "open('src/a.ts','w').write('x')"` }), 'deny', 'red-first sees inline writes');
  write(dir, 'private/tool.py', "open('src/b.ts', 'w').write('x')\n");
  assert.equal(pre(dir, 'Bash', { command: 'python3 private/tool.py' }), 'deny', 'script files are inspected too');
});

test('signing key: hard-denied to Claude, records verify only when signed here', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Read', { file_path: keyPath() }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'cat ~/.config/forge/signing.key' }), 'deny');
  const rec = sign({ type: 'go', key: 'A-1' });
  assert.equal(verifySigned(rec).ok, true);
  assert.equal(verifySigned({ ...rec, key: 'A-2' }).ok, false);
  assert.match(verifySigned({ type: 'go' }).reason, /not signed/);
});

// ---- GO records ------------------------------------------------------------------------
test('GO: a hand-written (unsigned) GO record does not verify; the human can GO again', () => {
  const dir = makeProject();
  const forged = `go_record: ${JSON.stringify({ type: 'go', key: 'PROJ-4', by: 'Ann', at: 't' })}\n`;
  write(dir, 'brainstorm/PROJ-4.md', brainstorm('PROJ-4', 'confirmed', forged).replace('confirmed_by:', 'confirmed_by: Ann').replace('confirmed_at:', 'confirmed_at: t'));
  const v = verifyGo(dir, 'PROJ-4');
  assert.equal(v.ok, false);
  assert.match(v.reason, /not signed/);
  const r = runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-4' });
  assert.match(r.json.hookSpecificOutput.additionalContext, /GO recorded for PROJ-4/);
  assert.equal(verifyGo(dir, 'PROJ-4').ok, true);
});

test('GO: acceptance criteria are frozen after GO (guard) and verified (gate)', () => {
  const dir = makeProject();
  const file = path.join(dir, 'brainstorm/PROJ-5.md');
  write(dir, 'brainstorm/PROJ-5.md', `${brainstorm('PROJ-5')}\n## Acceptance criteria\nAC1: Given a user When they export Then a CSV downloads\n\n## Plan\n`);
  runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-5' });
  assert.equal(verifyGo(dir, 'PROJ-5').ok, true);
  assert.equal(pre(dir, 'Edit', { file_path: file, old_string: 'a CSV downloads', new_string: 'nothing happens' }), 'deny');
  assert.equal(pre(dir, 'Edit', { file_path: file, old_string: '## Plan\n', new_string: '## Plan\n1. write tests\n' }), 'allow', 'progress sections stay editable');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('a CSV downloads', 'nothing happens'));
  const v = verifyGo(dir, 'PROJ-5');
  assert.equal(v.ok, false);
  assert.match(v.reason, /changed after the GO/);
});

test('GO: contract hash ignores progress sections and comments', () => {
  const a = '---\nstatus: draft\n---\n## Acceptance criteria\nAC1 x\n<!-- hint -->\n## Plan\nstep 1\n';
  assert.equal(contractHash(a), contractHash(a.replace('step 1', 'step 2').replace('<!-- hint -->', '')));
  assert.notEqual(contractHash(a), contractHash(a.replace('AC1 x', 'AC1 y')));
  const confirmed = setFrontmatterFields(a, { status: 'confirmed', confirmed_by: 'A', confirmed_at: 't' });
  assert.equal(checkBrainstormTransition(confirmed, confirmed.replace('AC1 x', 'AC1 y'), 'brainstorm/K-1.md').decision, 'deny');
  const scopeChange = setFrontmatterFields(confirmed.replace('AC1 x', 'AC1 y'), { status: 'draft', confirmed_by: '', confirmed_at: '' });
  assert.equal(checkBrainstormTransition(confirmed, scopeChange, 'brainstorm/K-1.md').decision, 'allow');
});

test('GO: several tickets in one prompt (express mode)', () => {
  assert.deepEqual(parseHumanPrompt('GO APP-1 APP-2, app-3'), { kind: 'go', key: 'APP-1', keys: ['APP-1', 'APP-2', 'APP-3'] });
  const dir = makeProject();
  write(dir, 'brainstorm/APP-1.md', brainstorm('APP-1'));
  write(dir, 'brainstorm/APP-2.md', brainstorm('APP-2'));
  const r = runHook('go-capture.mjs', { cwd: dir, prompt: 'GO APP-1 APP-2 APP-3' });
  const ctx = r.json.hookSpecificOutput.additionalContext;
  assert.match(ctx, /GO recorded for APP-1/);
  assert.match(ctx, /GO recorded for APP-2/);
  assert.match(ctx, /APP-3 was NOT recorded/);
  assert.match(ctx, /\/forge:go APP-1 APP-2 \(one branch, one commit\)/);
  assert.equal(verifyGo(dir, 'APP-2').ok, true);
  // gate checks every ticket
  assert.equal(JSON.parse(forge(dir, 'gate', 'APP-1', 'APP-2', '--json').stdout).ok, true);
  const g = JSON.parse(forge(dir, 'gate', 'APP-1', 'APP-3', '--json').stdout);
  assert.equal(g.ok, false);
  assert.match(g.reason, /^APP-3: /);
});

test('several tickets: one branch, a red run per ticket, one commit scoped to all', () => {
  const dir = nodeProject();
  sh(dir, 'git', ['switch', '-q', '-c', 'feature/APP-1-APP-2-cart']);
  const code = { file_path: path.join(dir, 'src/cart.mjs'), content: 'export const x = 1;\n' };
  write(dir, 'tests/a.test.mjs', "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('a', () => assert.ok(false));\n");
  assert.equal(JSON.parse(forge(dir, 'red', 'APP-1', '--json').stdout).ok, true);
  // APP-1 alone does not unlock code: APP-2 needs its own red run
  const res = runHook('guard.mjs', { cwd: dir, tool_name: 'Write', tool_input: code });
  assert.equal(decisionOf(res), 'deny');
  assert.match(res.json.hookSpecificOutput.permissionDecisionReason, /APP-2: no red-run evidence/);
  // APP-1's signed test does not count for APP-2
  assert.match(JSON.parse(forge(dir, 'red', 'APP-2', '--json').stdout).reason, /already signed for another ticket/);
  write(dir, 'tests/b.test.mjs', "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('b', () => assert.ok(false));\n");
  const r2 = JSON.parse(forge(dir, 'red', 'APP-2', '--json').stdout);
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.deepEqual(r2.testFiles, ['tests/b.test.mjs']);
  assert.equal(pre(dir, 'Write', code), 'allow');
  // both tickets' tests are locked
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'tests/a.test.mjs'), old_string: 'false', new_string: 'true' }), 'ask');
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'tests/b.test.mjs'), old_string: 'false', new_string: 'true' }), 'ask');
  // the one commit names every ticket on the branch
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "feat(APP-1,APP-2): cart"' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "feat(APP-1): cart"' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "feat(APP-1,APP-2,APP-3): cart"' }), 'deny');
});

test('approvals: a hand-edited spec approval shows as unverified', () => {
  const dir = makeProject();
  fs.copyFileSync(path.join(PLUGIN_ROOT, 'templates/spec.md'), path.join(dir, 'spec.md'));
  const f = path.join(dir, 'spec.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('spec_status: draft', 'spec_status: approved'));
  const s = JSON.parse(forge(dir, 'status', '--json').stdout);
  assert.equal(s.newApp.spec, 'unverified');
  assert.match(s.suggestion, /APPROVE SPEC/);
  runHook('go-capture.mjs', { cwd: dir, prompt: 'APPROVE SPEC' });
  assert.equal(JSON.parse(forge(dir, 'status', '--json').stdout).newApp.spec, 'approved');
});

// ---- red evidence ------------------------------------------------------------------------
test('red: forge.mjs red requires failing tests that load, then unlocks production code', () => {
  const dir = nodeProject();
  sh(dir, 'git', ['switch', '-q', '-c', 'forge/PROJ-9-sum']);
  assert.match(JSON.parse(forge(dir, 'red', 'PROJ-9', '--json').stdout).reason, /no new or changed test files/);

  write(dir, 'tests/sum.test.mjs', "import test from 'node:test';\ntest('sum', () => {});\n");
  assert.match(JSON.parse(forge(dir, 'red', 'PROJ-9', '--json').stdout).reason, /tests PASS/);

  write(dir, 'tests/sum.test.mjs', "import test from 'node:test';\ntest('sum', () => { ) });\n");
  assert.match(JSON.parse(forge(dir, 'red', 'PROJ-9', '--json').stdout).reason, /did not run/);

  write(dir, 'tests/sum.test.mjs', "import test from 'node:test';\nimport { sum } from 'left-pad-missing';\ntest('sum', () => sum());\n");
  assert.match(JSON.parse(forge(dir, 'red', 'PROJ-9', '--json').stdout).reason, /dependency not installed: left-pad-missing/);

  // importing the project module that does not exist yet is a real red
  write(dir, 'tests/sum.test.mjs', "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from '../src/sum.mjs';\ntest('sum', () => assert.equal(sum(1, 1), 2));\n");
  assert.equal(JSON.parse(forge(dir, 'red', 'PROJ-9', '--json').stdout).ok, true);

  write(dir, 'tests/sum.test.mjs', "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('sum', () => assert.equal(1 + 1, 3));\n");
  const r = JSON.parse(forge(dir, 'red', 'PROJ-9', '--json').stdout);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.testFiles, ['tests/sum.test.mjs']);
  const bs = fs.readFileSync(path.join(dir, 'brainstorm/PROJ-9.md'), 'utf8');
  const redLine = bs.match(/^red_record: .*$/m)[0];
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'brainstorm/PROJ-9.md'), old_string: redLine, new_string: 'red_record:' }), 'deny', 'evidence is not editable by Claude');
  assert.ok(!fs.existsSync(path.join(dir, '.forge/red')), 'no separate evidence file');

  // no commit needed: the signed evidence unlocks production code
  const code = { file_path: path.join(dir, 'src/sum.mjs'), content: 'export const sum = (a, b) => a + b;\n' };
  assert.equal(pre(dir, 'Write', code), 'allow');
  // and the red-signed test is locked before it is ever committed
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'tests/sum.test.mjs'), old_string: '1 + 1, 3', new_string: '1 + 1, 2' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: 'rm tests/sum.test.mjs' }), 'ask');
  // a new, unsigned test stays editable
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'tests/extra.test.mjs'), content: 'x' }), 'allow');
});

test('red: refused once production code has changed (tests must come first)', () => {
  const dir = nodeProject();
  sh(dir, 'git', ['switch', '-q', '-c', 'forge/PROJ-8-x']);
  write(dir, 'src/x.mjs', 'export const x = 1;\n');
  write(dir, 'tests/x.test.mjs', "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('x', () => assert.ok(false));\n");
  const r = JSON.parse(forge(dir, 'red', 'PROJ-8', '--json').stdout);
  assert.equal(r.ok, false);
  assert.match(r.reason, /production code already changed \(src\/x\.mjs\)/);
  const res = runHook('guard.mjs', { cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src/y.mjs'), content: 'x' } });
  assert.equal(decisionOf(res), 'deny');
});

// ---- gate config and weakening markers ----------------------------------------------------
test('test protection: gate config, npm scripts and pyproject tool sections need the human', () => {
  const dir = nodeProject();
  write(dir, 'vitest.config.ts', 'export default {};\n');
  write(dir, 'pyproject.toml', '[project]\nname = "x"\n\n[tool.pytest.ini_options]\naddopts = "-q"\n');
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'configs']);
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'vitest.config.ts'), old_string: '{}', new_string: '{ test: { exclude: ["**"] } }' }), 'ask');
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'package.json'), old_string: 'node --test', new_string: 'exit 0' }), 'ask');
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'package.json'), old_string: '"private": true', new_string: '"private": true, "description": "x"' }), 'allow', 'other package.json edits are fine');
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'pyproject.toml'), old_string: '-q', new_string: '-q --deselect tests' }), 'ask');
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'pyproject.toml'), old_string: 'name = "x"', new_string: 'name = "y"' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: `sed -i '' 's/a/b/' vitest.config.ts` }), 'ask');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'jest.config.js'), content: 'module.exports = {}' }), 'allow', 'new config (scaffolding) is fine');
});

test('test protection: skip / only / ignore markers need the human', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'tests/new.test.ts'), content: 'it.skip("x", () => {})' }), 'ask');
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'src/app.ts'), old_string: 'export', new_string: '/* istanbul ignore next */\nexport' }), 'ask');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'src/b.py'), content: 'x = 1  # type: ignore\n' }), 'ask');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'docs/testing.md'), content: 'never use it.skip' }), 'allow', 'docs may mention them');
  assert.deepEqual(addedWeakeners('a // eslint-disable-line', 'a // eslint-disable-line\nb'), []);
  assert.deepEqual(addedWeakeners('', '@pytest.mark.skip\n# pragma: no cover'), ['pytest skip / xfail', 'pragma: no cover / no mutate']);
});

test('test protection: config change detectors', () => {
  const pj = (o) => JSON.stringify(o);
  assert.equal(packageJsonGateChange(pj({ scripts: { test: 'vitest' } }), pj({ scripts: { test: 'vitest', dev: 'vite' } })), null);
  assert.match(packageJsonGateChange(pj({ scripts: { lint: 'eslint .' } }), pj({ scripts: { lint: 'true' } })), /scripts/);
  assert.match(packageJsonGateChange(pj({ jest: { a: 1 } }), pj({ jest: { a: 2 } })), /tool config/);
  assert.match(packageJsonGateChange('{}', '{'), /not be valid JSON/);
  assert.equal(pyprojectGateChange('[project]\nname="a"\n[tool.ruff]\nx=1\n', '[project]\nname="b"\n[tool.ruff]\nx=1\n'), null);
  assert.ok(pyprojectGateChange('[tool.coverage.run]\nomit=[]\n', '[tool.coverage.run]\nomit=["app/*"]\n'));
});
