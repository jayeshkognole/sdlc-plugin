import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeProject, runHook, decisionOf, write, sh, brainstorm, PLUGIN_ROOT } from './helpers.mjs';
import { verifyGo } from '../plugins/forge/hooks/core/confirm.mjs';
import { checkReelGuard, isReelMedia } from '../plugins/forge/hooks/core/reel-guard.mjs';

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
  assert.match(v.reason, /no signed GO record/);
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
  assert.match(r.json.hookSpecificOutput.additionalContext, /Subagent rule.*only when there is independent work that must run in parallel/);
  const plain = makeProject({ init: false });
  assert.equal(runHook('session-start.mjs', { cwd: plain }).json, null);
});

test('TDD: production code is blocked on forge/KEY branch until signed red evidence exists', () => {
  const dir = makeProject();
  sh(dir, 'git', ['switch', '-q', '-c', 'forge/PROJ-9-thing']);
  const code = { file_path: path.join(dir, 'src/feature.ts'), content: 'x' };
  assert.equal(pre(dir, 'Write', code), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'echo x > src/feature.ts' }), 'deny');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'tests/feature.test.ts'), content: 'x' }), 'allow');
  assert.equal(pre(dir, 'Write', { file_path: path.join(dir, 'brainstorm/PROJ-9.md'), content: 'x' }), 'allow');
  // a commit of tests without signed red-run evidence is not enough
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

function reelProject() {
  const dir = makeProject();
  // simulate a project initialised before the reel .gitignore lines existed
  fs.writeFileSync(path.join(dir, '.gitignore'), '');
  write(dir, 'gtm/reels/gaps/out/reel.mp4', 'x');
  write(dir, 'gtm/reels/gaps/video/index.html', 'x');
  write(dir, 'gtm/reels/gaps/research.md', 'x');
  write(dir, 'gtm/reels/gaps/post.md', 'x');
  return dir;
}

test('reel guard: media under gtm/reels never reaches git', () => {
  const dir = reelProject();
  assert.equal(pre(dir, 'Bash', { command: 'git add gtm/reels/gaps/out/reel.mp4' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add gtm/reels/gaps/video' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add .' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add -A' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add gtm/reels/gaps/research.md gtm/reels/gaps/post.md' }), 'allow');
});

// commit cases call the reel guard directly: the git guard also judges the message and branch
const reel = (dir, command) => checkReelGuard('Bash', { command }, { projectDir: dir }).decision ?? 'allow';

test('reel guard: commit with staged reel media is denied', () => {
  const dir = reelProject();
  assert.equal(reel(dir, 'git commit -m "feat(APP-1): x"'), 'allow');
  sh(dir, 'git', ['add', 'gtm/reels/gaps/research.md']);
  assert.equal(reel(dir, 'git commit -m "feat(APP-1): x"'), 'allow');
  sh(dir, 'git', ['add', '-f', 'gtm/reels/gaps/out/reel.mp4']);
  assert.equal(reel(dir, 'git commit -m "feat(APP-1): x"'), 'deny');
});

test('reel guard: commit -a with a tracked reel is denied', () => {
  const dir = reelProject();
  sh(dir, 'git', ['add', '-f', 'gtm/reels/gaps/out/reel.mp4']);
  sh(dir, 'git', ['commit', '-q', '--no-verify', '-m', 'seed']);
  fs.writeFileSync(path.join(dir, 'gtm/reels/gaps/out/reel.mp4'), 'changed');
  assert.equal(reel(dir, 'git commit -m "feat(APP-1): x"'), 'allow');
  assert.equal(reel(dir, 'git commit -a -m "feat(APP-1): x"'), 'deny');
  assert.equal(reel(dir, 'git commit -m "feat(APP-1): x" -- gtm/reels/gaps/out/reel.mp4'), 'deny');
});

test('reel guard: git -C, -c, cd and subfolder cwd cannot sneak media in', () => {
  const dir = reelProject();
  for (const c of ['git -C . add -A', 'git -C gtm add .', 'git -c core.x=y add .', 'cd gtm/reels/gaps && git add out',
    'git --git-dir=.git --work-tree=. add -A', 'git add GTM/reels/gaps/out/reel.mp4',
    'git update-index --add gtm/reels/gaps/out/reel.mp4', 'git stash -u', 'git stash push --include-untracked'])
    assert.equal(reel(dir, c), 'deny', c);
  const sub = checkReelGuard('Bash', { command: 'git add out/reel.mp4' }, { projectDir: dir, cwd: path.join(dir, 'gtm/reels/gaps') });
  assert.equal(sub.decision, 'deny');
  assert.equal(reel(dir, 'git -C gtm/reels/gaps add research.md post.md'), 'allow');
  assert.equal(reel(dir, 'git stash'), 'allow');
});

test('reel guard: hyperframes behind other launchers or options', () => {
  const dir = makeProject();
  const t = 'HYPERFRAMES_NO_TELEMETRY=1 ';
  for (const c of ['npx -p hyperframes hyperframes share', 'npm exec hyperframes share', 'pnpm dlx hyperframes publish',
    'yarn dlx hyperframes cloud', 'bun x hyperframes login', 'hyperframes --cwd x share',
    'hyperframes transcribe a.wav --engine heygen', 'hyperframes transcribe a.wav -e heygen', 'hyperframes transcribe a.wav --engine=heygen',
    'hyperframes tts "hi" --engine heygen'])
    assert.equal(reel(dir, t + c), 'deny', c);
  assert.equal(reel(dir, 'npm exec hyperframes check'), 'deny');
  assert.equal(reel(dir, t + 'npm exec hyperframes check'), 'allow');
});

test('reel guard: isReelMedia', () => {
  for (const p of ['gtm/reels/a/out/reel.mp4', 'gtm/reels/a/video/index.html', 'gtm/reels/a/b.wav', 'gtm/reels/notes/shot.png'])
    assert.equal(isReelMedia(p), true, p);
  for (const p of ['gtm/reels/a/research.md', 'gtm/reels/a/post.md', 'gtm/reels/notes/ideas.md', 'src/out/x.mp4', 'gtm/v1/hero.png'])
    assert.equal(isReelMedia(p), false, p);
});

test('reel guard: hyperframes upload commands are denied', () => {
  const dir = makeProject();
  for (const c of ['npx --yes hyperframes@0.10.66 share', 'hyperframes publish', 'bunx hyperframes cloud deploy',
    'node skills/hyperframes/scripts/plugin-cli.mjs lambda', 'hyperframes auth', 'hyperframes login', 'hyperframes events',
    'hyperframes render --file-issue', 'hyperframes cloudrun'])
    assert.equal(pre(dir, 'Bash', { command: `HYPERFRAMES_NO_TELEMETRY=1 ${c}` }), 'deny', c);
});

test('reel guard: media-use cloud scripts are denied', () => {
  const dir = makeProject();
  for (const c of ['node ~/.claude/plugins/hyperframes/skills/media-use/audio/scripts/heygen-tts.mjs "hi"',
    'HYPERFRAMES_NO_TELEMETRY=1 node skills/media-use/scripts/transcribe.mjs a.wav',
    'python3 skills/media-use/audio/scripts/lyria-recipe.py'])
    assert.equal(pre(dir, 'Bash', { command: c }), 'deny', c);
});

test('reel guard: hyperframes needs telemetry off', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Bash', { command: 'npx hyperframes check --json' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'HYPERFRAMES_NO_TELEMETRY=1 npx hyperframes check --json' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'env HYPERFRAMES_NO_TELEMETRY=1 hyperframes render' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'export HYPERFRAMES_NO_TELEMETRY=1 && hyperframes render' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'HYPERFRAMES_NO_TELEMETRY=0 hyperframes render' }), 'deny');
});

test('reel guard: off in non-Forge projects', () => {
  const dir = makeProject({ init: false });
  assert.equal(pre(dir, 'Bash', { command: 'hyperframes share' }), 'allow');
});
