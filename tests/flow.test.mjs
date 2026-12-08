// End to end: the ticket path a Forge session takes, driven through the real hooks and scripts
// (no model in the loop): ticket -> brainstorm -> human GO -> red run -> red commit -> code -> verify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeProject, runHook, decisionOf, write, sh, PLUGIN_ROOT } from './helpers.mjs';

const COV = 'node --test --experimental-test-coverage --test-reporter=lcov --test-reporter-destination=coverage/lcov.info --test-reporter=spec --test-reporter-destination=stdout';

test('flow: local ticket to a verified change', () => {
  const dir = makeProject();
  const forge = (...a) => JSON.parse(sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/forge.mjs'), ...a, '--project', dir, '--json'], { allowFail: true }).stdout);
  const pre = (tool_name, tool_input) => decisionOf(runHook('guard.mjs', { cwd: dir, tool_name, tool_input }));

  // a small Node package with lint, unit coverage and a bundle budget
  fs.rmSync(path.join(dir, 'tests/app.test.ts'));
  fs.rmSync(path.join(dir, 'src/app.ts'));
  write(dir, 'package.json', JSON.stringify({ name: 'shop', private: true, type: 'module', scripts: { lint: 'node -e 0', build: 'mkdir -p dist && cp src/*.mjs dist/ 2>/dev/null || mkdir -p dist', test: 'node --test', 'test:cov': COV } }, null, 2));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  const cfgFile = path.join(dir, '.forge/config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  Object.assign(cfg.verify, { require: ['lint', 'unit', 'licences'] });
  cfg.mutation.tool = 'none';
  cfg.gates.allowNoMutationReport = true;
  cfg.nfr.bundle = [{ dir: 'dist', maxKb: 5, glob: '**/*.mjs' }];
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'project']);

  // 1. ticket (local tracker) and brainstorm
  const t = forge('ticket', 'new', '--title', 'Cart total with tax', '--feature', 'F-03');
  assert.equal(t.key, 'APP-1');
  forge('new-brainstorm', 'APP-1', '--title', 'Cart total with tax');
  const bs = path.join(dir, 'brainstorm/APP-1.md');
  fs.writeFileSync(bs, fs.readFileSync(bs, 'utf8').replace('## Acceptance criteria\n', '## Acceptance criteria\nAC1: Given items 10 and 5 and tax 10% When the total is computed Then it is 16.5\n'));
  assert.equal(forge('gate', 'APP-1').ok, false, 'no GO yet');

  // 2. the human types GO
  runHook('go-capture.mjs', { cwd: dir, prompt: 'GO APP-1' });
  assert.equal(forge('gate', 'APP-1').ok, true);
  sh(dir, 'git', ['switch', '-q', '-c', 'forge/APP-1-cart-total']);
  forge('ticket', 'set', 'APP-1', 'in-progress');

  // 3. red: code is blocked until tests are seen failing and committed
  const code = { file_path: path.join(dir, 'src/cart.mjs'), content: 'export const total = (items, tax) => items.reduce((a, b) => a + b, 0) * (1 + tax);\n' };
  assert.equal(pre('Write', code), 'deny');
  write(dir, 'tests/cart.test.mjs', "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('AC1 total with tax', async () => {\n  const { total } = await import('../src/cart.mjs').catch(() => ({ total: () => NaN }));\n  assert.equal(total([10, 5], 0.1), 16.5);\n});\n");
  const red = forge('red', 'APP-1');
  assert.equal(red.ok, true, JSON.stringify(red));
  sh(dir, 'git', ['add', 'tests/cart.test.mjs', '.forge/red/APP-1.json', 'brainstorm', 'backlog', '.forge/go-log.jsonl']);
  assert.equal(pre('Bash', { command: 'git commit -m "test(APP-1): red"' }), 'allow');
  sh(dir, 'git', ['commit', '-q', '-m', 'test(APP-1): red']);

  // 4. green
  assert.equal(pre('Write', code), 'allow');
  write(dir, 'src/cart.mjs', code.content);
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'feat(APP-1): green']);

  // 5. verify: lint, build, unit + coverage on changed lines, licences, bundle budget
  const v = sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts/verify.mjs'), '--project', dir, '--only', 'lint,build,unit,licences,nfr', '--json'], { allowFail: true });
  const out = JSON.parse(v.stdout);
  const failing = out.gates.filter((g) => !g.pass);
  assert.deepEqual(failing, [], JSON.stringify(failing, null, 2));
  assert.ok(out.gates.some((g) => g.gate.startsWith('Bundle size') && g.pass));
  assert.equal(v.status, 0);

  // 6. the GO'd ACs cannot be rewritten now
  assert.equal(pre('Edit', { file_path: bs, old_string: 'Then it is 16.5', new_string: 'Then it is 15' }), 'deny');
});
