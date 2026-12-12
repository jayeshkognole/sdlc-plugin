import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeProject, runHook, decisionOf, write, sh, brainstorm, PLUGIN_ROOT } from './helpers.mjs';
import { verifyGo } from '../plugins/forge/hooks/core/confirm.mjs';

const pre = (cwd, tool_name, tool_input) => decisionOf(runHook('guard.mjs', { cwd, tool_name, tool_input, hook_event_name: 'PreToolUse' }));

test('guard is a no-op in projects without Forge', () => {
  const dir = makeProject({ init: false });
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, '.env') }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'git push origin main' }), 'allow');
});

test('init creates control files and never overwrites them', () => {
  const dir = makeProject();
  for (const f of ['.forge/allowed-paths', '.forge/config.json', '.forge/decoys', 'discovery.md', '.gitattributes', '.claude/settings.json']) {
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  fs.writeFileSync(path.join(dir, '.forge/allowed-paths'), 'src/**\n');
  sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/init-project.mjs'), '--project', dir, '--quiet']);
  assert.equal(fs.readFileSync(path.join(dir, '.forge/allowed-paths'), 'utf8'), 'src/**\n');
  const settings = JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf8'));
  assert.ok(settings.permissions.deny.includes('Edit(./.forge/allowed-paths)'));
});

test('allowlist: inside allowed, outside asks, secrets denied', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, 'src/app.ts') }), 'allow');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'src/new/thing.ts'), content: 'x' }), 'allow');
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, 'private/notes.txt') }), 'ask');
  assert.equal(pre(dir, 'Read', { file_path: path.join(os.homedir(), '.ssh/config') }), 'ask');
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, '.env') }), 'deny');
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, 'config/.env.production') }), 'deny');
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, '.env.example') }), 'allow', 'env templates are not hard-denied and are allowlisted');
});

test('allowlist: Claude cannot widen its own access or edit settings', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, '.forge/allowed-paths') }), 'allow');
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, '.forge/allowed-paths'), old_string: 'src/**', new_string: '**' }), 'deny');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, '.claude/settings.json'), content: '{}' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'echo "**" >> .forge/allowed-paths' }), 'deny');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, '.forge/go-log.jsonl'), content: '{}' }), 'deny');
});

test('allowlist: decoys are hard-denied', () => {
  const dir = makeProject();
  fs.appendFileSync(path.join(dir, '.forge/decoys'), 'src/legacy/aws-keys.json\n');
  assert.equal(pre(dir, 'Read', { file_path: path.join(dir, 'src/legacy/aws-keys.json') }), 'deny');
});

test('allowlist: Bash paths', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Bash', { command: 'cat src/app.ts | head -5' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'npm test' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'git status && git add . && git log --oneline -3' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'cat private/notes.txt' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: 'cat .env' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'cat .env*' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'cat ~/.aws/credentials' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: `node ${path.join(PLUGIN_ROOT, 'scripts/doctor.mjs')} --quick` }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'ls /etc' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: 'echo hi > /tmp/forge-x.txt' }), 'allow');
});

test('allowlist: Grep at project root asks; inside allowed folder is fine', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Grep', { pattern: 'x' }), 'ask');
  assert.equal(pre(dir, 'Grep', { pattern: 'x', path: path.join(dir, 'src') }), 'allow');
  assert.equal(pre(dir, 'Glob', { pattern: '**/*.ts' }), 'allow');
});

test('test protection: committed tests need the human, new tests do not', () => {
  const dir = makeProject();
  sh(dir, 'git', ['checkout', '-q', '-b', 'forge/PROJ-1-x']);
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'tests/app.test.ts'), old_string: 'x', new_string: 'y' }), 'ask');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'tests/new.test.ts'), content: 'test()' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'rm tests/app.test.ts' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: 'npx vitest run -u' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: 'npx vitest run' }), 'allow');
  sh(dir, 'git', ['commit', '-q', '--allow-empty', '-m', 'test(PROJ-1): red']);
  assert.equal(pre(dir, 'Edit', { file_path: path.join(dir, 'src/app.ts'), old_string: '1', new_string: '2' }), 'deny', 'an empty red commit unlocks nothing');
});

test('status guard: Claude cannot confirm; human GO via prompt can', () => {
  const dir = makeProject();
  write(dir, 'brainstorm/PROJ-7.md', brainstorm('PROJ-7'));
  const file = path.join(dir, 'brainstorm/PROJ-7.md');
  assert.equal(pre(dir, 'Edit', { file_path: file, old_string: 'status: draft', new_string: 'status: confirmed' }), 'deny');
  assert.equal(pre(dir, 'Edit', { file_path: file, old_string: 'Something.', new_string: 'Something more.' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: `sed -i '' 's/draft/confirmed/' brainstorm/PROJ-7.md` }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: `node ${PLUGIN_ROOT}/scripts/forge-confirm.mjs PROJ-7` }), 'deny');
  assert.equal(verifyGo(dir, 'PROJ-7').ok, false);

  const res = runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-7', hook_event_name: 'UserPromptSubmit' });
  assert.match(res.json.hookSpecificOutput.additionalContext, /GO recorded for PROJ-7 by Test Human/);
  const v = verifyGo(dir, 'PROJ-7');
  assert.equal(v.ok, true, v.reason);
  assert.match(fs.readFileSync(file, 'utf8'), /status: confirmed/);

  // a second GO does nothing; GO for an unknown ticket is refused
  assert.match(runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-7' }).json.hookSpecificOutput.additionalContext, /NOT recorded/);
  assert.match(runHook('go-capture.mjs', { cwd: dir, prompt: 'GO PROJ-8' }).json.hookSpecificOutput.additionalContext, /does not exist/);
  // ordinary prompts produce no output
  assert.equal(runHook('go-capture.mjs', { cwd: dir, prompt: 'what is next?' }).json, null);
});

test('status guard: a forged status line fails verification', () => {
  const dir = makeProject();
  write(dir, 'brainstorm/PROJ-9.md', brainstorm('PROJ-9', 'confirmed').replace('confirmed_by:', 'confirmed_by: Someone'));
  const v = verifyGo(dir, 'PROJ-9');
  assert.equal(v.ok, false);
  assert.match(v.reason, /no GO entry/);
});

test('status guard: discovery.md is append-only', () => {
  const dir = makeProject();
  const f = path.join(dir, 'discovery.md');
  const cur = fs.readFileSync(f, 'utf8');
  assert.equal(pre(dir, 'Write', { file_path: f, content: `${cur}### PROJ-1 - 2026-12-08\nAsk: x\n` }), 'allow');
  assert.equal(pre(dir, 'Write', { file_path: f, content: 'replaced\n' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'echo "x" > discovery.md' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'echo "x" >> discovery.md' }), 'allow');
});

test('bash: cd then relative write resolves in the new directory', () => {
  const dir = makeProject();
  write(dir, 'src/sub/keep.txt', 'x');
  assert.equal(pre(dir, 'Bash', { command: 'cd src/sub && cat > new.md <<EOF\nhi\nEOF' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'cd private && cat > new.md <<EOF\nhi\nEOF' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: `cd ${dir}` }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'ls node_modules/.bin test-results' }), 'allow');
});

test('git guard: a chained switch -c then commit runs on the new branch', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Bash', { command: 'git switch -c forge/PROJ-1-x && git commit -m "test(PROJ-1): red"' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'git switch -c forge/PROJ-1-x && git commit -m "wip"' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git switch main && git commit -m "feat(PROJ-1): x"' }), 'deny');
});

test('git guard: branches, pushes, merges and commit format', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "feat(PROJ-1): x"' }), 'deny', 'no commits on main');
  assert.equal(pre(dir, 'Bash', { command: 'git push' }), 'deny', 'no bare push from main');
  assert.equal(pre(dir, 'Bash', { command: 'git checkout -b forge/PROJ-1-export' }), 'allow');
  sh(dir, 'git', ['checkout', '-q', '-b', 'forge/PROJ-1-export']);
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "test(PROJ-1): red"' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "wip"' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "feat(PROJ-2): green"' }), 'deny', 'scope must match the branch ticket');
  assert.equal(pre(dir, 'Bash', { command: 'git push -u origin forge/PROJ-1-export' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'git push origin HEAD:main' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git push --force origin forge/PROJ-1-export' }), 'ask');
  assert.equal(pre(dir, 'Bash', { command: 'gh pr merge 12 --squash' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'gh pr create --title "x" --body-file /tmp/body.md' }), 'allow');
});

test('session start hook reports state only in Forge projects', () => {
  const dir = makeProject();
  write(dir, 'brainstorm/PROJ-3.md', brainstorm('PROJ-3'));
  const r = runHook('session-start.mjs', { cwd: dir, hook_event_name: 'SessionStart' });
  assert.match(r.json.hookSpecificOutput.additionalContext, /PROJ-3=draft/);
  assert.match(r.json.hookSpecificOutput.additionalContext, /Edit rule.*only with the Edit \/ Write tools/);
  const plain = makeProject({ init: false });
  assert.equal(runHook('session-start.mjs', { cwd: plain }).json, null);
});

test('TDD: production code is blocked on forge/KEY branch until a valid test(KEY): red commit exists', () => {
  const dir = makeProject();
  sh(dir, 'git', ['switch', '-q', '-c', 'forge/PROJ-9-thing']);
  const code = { file_path: path.join(dir, 'src/feature.ts'), content: 'x' };
  assert.equal(pre(dir, 'Write', code), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'echo x > src/feature.ts' }), 'deny');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'tests/feature.test.ts'), content: 'x' }), 'allow');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'brainstorm/PROJ-9.md'), content: 'x' }), 'allow');
  // a red commit with tests but no signed red-run evidence is not enough
  write(dir, 'tests/feature.test.ts', 'test("f", () => {});\n');
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'test(PROJ-9): red']);
  const res = runHook('guard.mjs', { cwd: dir, tool_name: 'Write', tool_input: code });
  assert.equal(decisionOf(res), 'deny');
  assert.match(res.json.hookSpecificOutput.permissionDecisionReason, /red-run evidence/);
});

test('TDD guard ignores non-forge branches', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'src/feature.ts'), content: 'x' }), 'allow');
});

test('the verifier bundle and its CI workflow are write-denied to Claude', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, '.forge/verify/scripts/verify.mjs'), content: 'x' }), 'deny');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, '.github/workflows/forge-verify.yml'), content: 'x' }), 'deny');
});
