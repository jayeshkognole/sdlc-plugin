import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchGlob, dirCovered, parseGlobList } from '../plugins/forge/hooks/core/glob.mjs';
import { parseShell, commandName, extractCommitMessage } from '../plugins/forge/hooks/core/shell.mjs';
import { checkBrainstormTransition, checkSpecTransition, checkAppendOnly } from '../plugins/forge/hooks/core/status-guard.mjs';
import { COMMIT_RE, keyFromBranch, keysFromBranch } from '../plugins/forge/hooks/core/git-guard.mjs';
import { parseHumanPrompt } from '../plugins/forge/hooks/core/confirm.mjs';
import { simulateWrite, setFrontmatterFields, parseFrontmatter, combine } from '../plugins/forge/hooks/core/common.mjs';
import { brainstorm } from './helpers.mjs';

test('glob: recursive, single-segment, basename and braces', () => {
  assert.ok(matchGlob('src/a/b.ts', 'src/**'));
  assert.ok(matchGlob('src/a.ts', 'src/*.ts'));
  assert.ok(!matchGlob('src/a/b.ts', 'src/*.ts'));
  assert.ok(matchGlob('deep/dir/.env', '.env') === true, 'basename patterns match at any depth');
  assert.ok(!matchGlob('.envrc', '.env'));
  assert.ok(matchGlob('a/b/c.test.tsx', '**/*.test.*'));
  assert.ok(matchGlob('playwright.config.ts', 'playwright.config.{ts,js}'));
  assert.ok(matchGlob('docs/x.md', 'docs/'));
  assert.ok(matchGlob('discovery.md', './discovery.md'));
});

test('glob: directory coverage', () => {
  assert.ok(dirCovered('src', ['src/**']));
  assert.ok(dirCovered('src/deep', ['src/**']));
  assert.ok(!dirCovered('src', ['src/*.ts']));
  assert.ok(!dirCovered('', ['src/**']));
  assert.ok(dirCovered('', ['**']));
});

test('glob list parsing ignores comments', () => {
  assert.deepEqual(parseGlobList('# c\nsrc/**\n\ntests/**  # inline\n'), ['src/**', 'tests/**']);
});

test('shell: splits commands, keeps quotes, finds redirects', () => {
  const cmds = parseShell(`cd src && cat "a b.txt" | grep x > out.txt; echo 'hi' >> log.md 2>&1`);
  assert.deepEqual(cmds.map((c) => c.argv), [['cd', 'src'], ['cat', 'a b.txt'], ['grep', 'x'], ['echo', 'hi']]);
  assert.deepEqual(cmds[2].redirects, [{ op: '>', target: 'out.txt' }]);
  assert.deepEqual(cmds[3].redirects, [{ op: '>>', target: 'log.md' }]);
});

test('shell: nested bash -c and wrappers', () => {
  const cmds = parseShell(`bash -c "rm -rf private"`);
  assert.ok(cmds.some((c) => c.argv[0] === 'rm'));
  assert.equal(commandName(['FOO=1', 'sudo', 'git', 'push']).cmd, 'git');
});

test('shell: heredoc bodies are skipped and commit messages extracted', () => {
  const cmd = `git commit -m "$(cat <<'EOF'\nfeat(PROJ-1): green\n\nbody > not a redirect\nEOF\n)"`;
  const [c] = parseShell(cmd);
  assert.equal(extractCommitMessage(c.argv.slice(1)), 'feat(PROJ-1): green');
  assert.equal(extractCommitMessage(['commit', '-m', 'test(PROJ-1): red']), 'test(PROJ-1): red');
  assert.equal(extractCommitMessage(['commit', '-am', 'wip']), 'wip');
  assert.equal(extractCommitMessage(['commit']), null);
  const withHeredocFile = parseShell(`cat > notes.md <<EOF\nline with ; and > chars\nEOF\necho done`);
  assert.deepEqual(withHeredocFile.map((c) => c.argv[0]), ['cat', 'echo']);
});

test('commit format and branch keys', () => {
  assert.ok(COMMIT_RE.test('test(PROJ-12): red'));
  assert.ok(COMMIT_RE.test('docs(PROJ-12): discovery'));
  assert.ok(!COMMIT_RE.test('update stuff'));
  assert.equal(keyFromBranch('forge/PROJ-12-export-csv'), 'PROJ-12');
  assert.equal(keyFromBranch('feature/PROJ-12-export-csv'), 'PROJ-12');
  assert.equal(keyFromBranch('bug/APP_1-9-fix-total'), 'APP_1-9');
  assert.equal(keyFromBranch('forge/spec'), null);
  assert.equal(keyFromBranch('feature/export-csv'), null);
  // several tickets on one branch
  assert.deepEqual(keysFromBranch('feature/APP-1-APP-2-cart-tax'), ['APP-1', 'APP-2']);
  assert.deepEqual(keysFromBranch('bug/APP-10-WEB-3'), ['APP-10', 'WEB-3']);
  assert.deepEqual(keysFromBranch('feature/APP-1-export-csv'), ['APP-1']);
  assert.deepEqual(keysFromBranch('feature/APP-12x-thing'), []);
  assert.deepEqual(keysFromBranch('main'), []);
  assert.ok(COMMIT_RE.test('feat(APP-1,APP-2): cart tax'));
  assert.ok(COMMIT_RE.test('feat(APP-1, APP-2): cart tax'));
  assert.ok(!COMMIT_RE.test('feat(APP-1,): x'));
});

test('status guard: only humans confirm', () => {
  const draft = brainstorm('PROJ-1');
  const confirmed = setFrontmatterFields(draft, { status: 'confirmed', confirmed_by: 'Ann', confirmed_at: 't' });
  assert.equal(checkBrainstormTransition(draft, confirmed, 'brainstorm/PROJ-1.md').decision, 'deny');
  assert.equal(checkBrainstormTransition(draft, draft.replace('Something.', 'More.'), 'brainstorm/PROJ-1.md').decision, 'allow');
  assert.equal(checkBrainstormTransition(null, brainstorm('PROJ-1', 'confirmed'), 'brainstorm/PROJ-1.md').decision, 'deny');
  assert.equal(checkBrainstormTransition(draft, setFrontmatterFields(draft, { status: 'built' }), 'brainstorm/PROJ-1.md').decision, 'deny');
  // after GO, Claude may record progress
  assert.equal(checkBrainstormTransition(confirmed, setFrontmatterFields(confirmed, { status: 'built' }), 'brainstorm/PROJ-1.md').decision, 'allow');
  // but never rewrite who confirmed
  assert.equal(checkBrainstormTransition(confirmed, setFrontmatterFields(confirmed, { confirmed_by: 'Claude' }), 'brainstorm/PROJ-1.md').decision, 'deny');
  // scope change: back to draft, clearing the GO, is allowed
  assert.equal(checkBrainstormTransition(confirmed, setFrontmatterFields(confirmed, { status: 'draft', confirmed_by: '', confirmed_at: '' }), 'brainstorm/PROJ-1.md').decision, 'allow');
});

test('status guard: spec approvals and append-only discovery', () => {
  const spec = '---\nspec_status: draft\nmockup_status: draft\nschema_status: draft\n---\n# Spec\n';
  assert.equal(checkSpecTransition(spec, spec.replace('spec_status: draft', 'spec_status: approved')).decision, 'deny');
  assert.equal(checkSpecTransition(spec, spec + 'more\n').decision, 'allow');
  assert.equal(checkAppendOnly('a\n', 'a\nb\n', 'discovery.md').decision, 'allow');
  assert.equal(checkAppendOnly('a\nb\n', 'a\n', 'discovery.md').decision, 'deny');
  assert.equal(checkAppendOnly('a', 'a\nb\n', 'discovery.md').decision, 'allow');
});

test('human prompt parsing', () => {
  assert.deepEqual(parseHumanPrompt('GO PROJ-123'), { kind: 'go', key: 'PROJ-123' });
  assert.deepEqual(parseHumanPrompt('go proj-9!'), { kind: 'go', key: 'PROJ-9' });
  assert.deepEqual(parseHumanPrompt('/forge:go ABC-1 please'), { kind: 'go', key: 'ABC-1' });
  assert.equal(parseHumanPrompt('lets go PROJ-1 later maybe'), null);
  // several keys with words between and after them (seen in real use)
  const two = { kind: 'go', key: 'TRAV-25', keys: ['TRAV-25', 'TRAV-23'] };
  assert.deepEqual(parseHumanPrompt('GO TRAV-25 and TRAV-23'), two);
  assert.deepEqual(parseHumanPrompt('GO TRAV-25 & TRAV-23.'), two);
  assert.deepEqual(parseHumanPrompt('GO TRAV-25, TRAV-23, TRAV-25'), two);
  assert.deepEqual(parseHumanPrompt('GO TRAV-24 TRAV-25 TRAV-23 all at once in single run'), { kind: 'go', key: 'TRAV-24', keys: ['TRAV-24', 'TRAV-25', 'TRAV-23'] });
  assert.deepEqual(parseHumanPrompt('/forge:go APP-1 APP-2 together'), { kind: 'go', key: 'APP-1', keys: ['APP-1', 'APP-2'] });
  // words that hold the GO back: nothing is recorded
  assert.equal(parseHumanPrompt('GO TRAV-25 but not TRAV-23'), null);
  assert.equal(parseHumanPrompt('GO TRAV-25 later'), null);
  assert.equal(parseHumanPrompt("go TRAV-25 don't start yet"), null);
  assert.equal(parseHumanPrompt('GO TRAV-25?'), null);
  assert.equal(parseHumanPrompt('go ahead with TRAV-25'), null);
  assert.equal(parseHumanPrompt('GO TRAV-25x'), null);
  assert.deepEqual(parseHumanPrompt('APPROVE mockup'), { kind: 'approve', gate: 'mockup' });
});

test('edit simulation and frontmatter helpers', () => {
  assert.equal(simulateWrite('Edit', { old_string: 'a', new_string: 'b' }, 'xax'), 'xbx');
  assert.equal(simulateWrite('Edit', { old_string: 'a', new_string: 'b', replace_all: true }, 'aa'), 'bb');
  assert.equal(simulateWrite('MultiEdit', { edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'b', new_string: 'c' }] }, 'a'), 'c');
  assert.equal(simulateWrite('Edit', { old_string: 'a', new_string: '$&$&' }, 'a'), '$&$&');
  assert.equal(parseFrontmatter('---\nstatus: draft\n---\n').status, 'draft');
  assert.deepEqual(combine([{ decision: 'allow' }, { decision: 'ask', reason: 'x' }, { decision: 'deny', reason: 'y' }]), { decision: 'deny', reasons: ['y'] });
});
