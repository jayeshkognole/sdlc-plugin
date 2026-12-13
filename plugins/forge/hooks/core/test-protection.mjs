import path from 'node:path';
import { matchAny, matchGlob } from './glob.mjs';
import { bashPathRefs } from './bash-paths.mjs';
import { parseShell, commandName } from './shell.mjs';
import { locate, isTrackedInHead, readText, simulateWrite, allow, ask, toolFilePath, WRITE_TOOLS, currentBranch } from './common.mjs';
import { keyFromBranch } from './git-guard.mjs';
import { readRedEvidence } from './red.mjs';

// Existing tests are the contract. A test is "existing" once it is committed, or once
// `forge.mjs red KEY` has signed it as seen failing. Other new tests stay editable.
// The same goes for the config that decides what the gates measure: test runners,
// coverage, mutation, lint, type-check and scanner config, and the npm / pyproject
// sections that hold them. Weakening markers (skip, only, coverage / type / lint ignores)
// added anywhere also need the human.

export const GATE_CONFIG = [
  '**/vitest.config.*',
  '**/vitest.workspace.*',
  '**/vite.config.*',
  '**/jest.config.*',
  '**/playwright.config.*',
  '**/stryker.conf*',
  '**/stryker.config.*',
  '**/.stryker*',
  '**/pytest.ini',
  '**/tox.ini',
  '**/setup.cfg',
  '**/.coveragerc',
  '**/.nycrc*',
  '**/.c8rc*',
  '**/.eslintrc*',
  '**/eslint.config.*',
  '**/.eslintignore',
  '**/.prettierrc*',
  '**/prettier.config.*',
  '**/.prettierignore',
  '**/biome.json*',
  '**/tsconfig*.json',
  '**/ruff.toml',
  '**/.ruff.toml',
  '**/mypy.ini',
  '**/.mypy.ini',
  '**/pyrightconfig.json',
  '**/.semgrepignore',
  '**/.gitleaks.toml',
  '**/.gitleaksignore',
  '**/lighthouserc*',
];

const NPM_GATE_KEYS = ['jest', 'vitest', 'c8', 'nyc', 'eslintConfig', 'prettier', 'stryker', 'lint-staged', 'mutmut'];
const NPM_GATE_SCRIPT = /test|lint|format|type|check|coverage|e2e|build|validate|mutat|stryker|verify|audit/i;
const PY_GATE_SECTION = /^\[tool\.(pytest|coverage|mutmut|ruff|mypy|pyright|black|bandit|flake8)\b/;

export const WEAKENERS = [
  { re: /\b(?:it|test|describe|suite|context)\.(?:skip|only|todo|skipIf|runIf)\b/g, what: '.skip / .only / .todo' },
  { re: /\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(/g, what: 'xit / fit' },
  { re: /(?:istanbul|c8|v8)\s+ignore/g, what: 'coverage ignore' },
  { re: /@ts-(?:ignore|nocheck|expect-error)/g, what: 'TypeScript suppression' },
  { re: /eslint-disable/g, what: 'eslint-disable' },
  { re: /Stryker\s+disable/g, what: 'Stryker disable' },
  { re: /@pytest\.mark\.(?:skip|skipif|xfail)\b|pytest\.skip\(|unittest\.skip/g, what: 'pytest skip / xfail' },
  { re: /#\s*pragma:\s*no\s*(?:cover|mutate)/g, what: 'pragma: no cover / no mutate' },
  { re: /#\s*type:\s*ignore/g, what: 'type: ignore' },
  { re: /#\s*noqa\b/g, what: 'noqa' },
];

const count = (text, re) => (String(text ?? '').match(re) ?? []).length;

/** Which weakening markers does newText add compared with oldText? */
export function addedWeakeners(oldText, newText) {
  return WEAKENERS.filter((w) => count(newText, w.re) > count(oldText, w.re)).map((w) => w.what);
}

function pick(obj, keys) {
  return JSON.stringify(Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]])));
}

/** Did a package.json edit touch test / lint / build scripts or tool config? */
export function packageJsonGateChange(oldText, newText) {
  let a;
  let b;
  try {
    a = JSON.parse(oldText);
    b = JSON.parse(newText);
  } catch {
    return 'package.json would not be valid JSON';
  }
  const scripts = (o) => Object.fromEntries(Object.entries(o?.scripts ?? {}).filter(([k]) => NPM_GATE_SCRIPT.test(k)));
  if (JSON.stringify(scripts(a)) !== JSON.stringify(scripts(b))) return 'test / lint / type-check / build scripts';
  if (pick(a, NPM_GATE_KEYS) !== pick(b, NPM_GATE_KEYS)) return 'test / lint / coverage tool config';
  return null;
}

function pySections(text) {
  const out = {};
  let cur = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\[/.test(line)) cur = PY_GATE_SECTION.test(line) ? line.trim() : null;
    if (cur) out[cur] = `${out[cur] ?? ''}${line.trim()}\n`;
  }
  return JSON.stringify(Object.entries(out).sort());
}

export function pyprojectGateChange(oldText, newText) {
  return pySections(oldText) !== pySections(newText) ? '[tool.pytest / coverage / mutmut / ruff / mypy] settings' : null;
}

// Test files seen failing by `forge.mjs red KEY` on this ticket branch: locked before any commit.
function redLockedTests(ctx) {
  const key = keyFromBranch(ctx.branch ?? currentBranch(ctx.projectDir));
  if (!key) return null;
  const r = readRedEvidence(ctx.projectDir, key);
  return r.ok ? new Set(Object.keys(r.ev.testFiles)) : null;
}

export function isProtectedTest(ctx, p, cwd) {
  const loc = locate(ctx.projectDir, p, cwd ?? ctx.cwd);
  if (!loc.inside) return null;
  if (!matchAny(loc.rel, ctx.config.testPatterns)) return null;
  if (isTrackedInHead(ctx.projectDir, loc.rel) || redLockedTests(ctx)?.has(loc.rel)) return loc.rel;
  return null;
}

function protectedConfig(ctx, p, cwd) {
  const loc = locate(ctx.projectDir, p, cwd ?? ctx.cwd);
  if (!loc.inside || !isTrackedInHead(ctx.projectDir, loc.rel)) return null;
  const base = path.posix.basename(loc.rel);
  if (matchAny(loc.rel, GATE_CONFIG) || base === 'package.json' || base === 'pyproject.toml') return loc;
  return null;
}

const REASON = (rel) =>
  `${rel} is an existing (committed or red-signed) test or snapshot. Tests must not be weakened to make code pass. ` +
  `Approve only if the test itself is wrong, and record the reason in brainstorm/KEY.md.`;
const CONFIG_REASON = (rel, what) =>
  `${rel}: this changes ${what}, which decides what the tests and gates measure. Approve only if it does not weaken them; record the reason in brainstorm/KEY.md.`;

export function checkTestProtection(toolName, input, ctx) {
  const file = toolFilePath(toolName, input);
  if (file && WRITE_TOOLS.has(toolName)) {
    const rel = isProtectedTest(ctx, file);
    if (rel) return ask(REASON(rel));
    const loc = locate(ctx.projectDir, file, ctx.cwd);
    if (!loc.inside) return allow();
    const oldText = readText(loc.abs);
    const newText = toolName === 'NotebookEdit' ? null : simulateWrite(toolName, input, oldText);
    const cfgLoc = protectedConfig(ctx, file);
    if (cfgLoc && newText != null) {
      const base = path.posix.basename(cfgLoc.rel);
      const what =
        base === 'package.json' ? packageJsonGateChange(oldText ?? '{}', newText) : base === 'pyproject.toml' ? pyprojectGateChange(oldText, newText) : 'test / lint / coverage / scanner config';
      if (what) return ask(CONFIG_REASON(cfgLoc.rel, what));
    }
    if (newText != null && !matchGlob(loc.rel, '**/*.md')) {
      const added = addedWeakeners(oldText, newText);
      if (added.length) return ask(`${loc.rel}: adds ${added.join(', ')}. These hide failing tests, coverage, type or lint problems; approve only with a reason recorded in brainstorm/KEY.md.`);
    }
    return allow();
  }
  if (toolName !== 'Bash') return allow();

  const command = input.command ?? '';
  // Snapshot rewrites hide regressions.
  for (const c of parseShell(command)) {
    const { cmd, index } = commandName(c.argv);
    const args = c.argv.slice(index + 1);
    const runsTests = ['npx', 'pnpm', 'yarn', 'bunx', 'vitest', 'jest', 'playwright', 'npm', 'pytest'].includes(cmd);
    const updates = args.some((a) => ['-u', '--update-snapshots', '--updateSnapshot', '--update', '--snapshot-update'].includes(a) || a.startsWith('--update-snapshots='));
    if (runsTests && updates) {
      return ask('this command rewrites test snapshots. Snapshot updates need human approval; record the reason in brainstorm/KEY.md.');
    }
  }
  for (const ref of bashPathRefs(command, ctx.cwd)) {
    if (!ref.write) continue;
    const rel = isProtectedTest(ctx, ref.path, ref.cwd);
    if (rel) return ask(REASON(rel));
    const cfgLoc = protectedConfig(ctx, ref.path, ref.cwd);
    if (cfgLoc) return ask(CONFIG_REASON(cfgLoc.rel, 'test / lint / coverage / scanner config (edit it with the Edit tool so Forge can check the change)'));
  }
  return allow();
}
