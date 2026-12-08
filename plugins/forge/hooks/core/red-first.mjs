import { matchAny } from './glob.mjs';
import { bashPathRefs } from './bash-paths.mjs';
import { locate, git, currentBranch, allow, deny, toolFilePath, WRITE_TOOLS } from './common.mjs';
import { keyFromBranch } from './git-guard.mjs';

// TDD: on a forge/KEY-* branch, production code cannot be written until a
// `test(KEY): red` commit exists on the branch.

const NON_CODE = ['**/*.md', 'brainstorm/**', 'spec/**', 'gtm/**', '.forge/**', '**/package.json', '**/package-lock.json', '**/*.lock', '**/*.toml', '**/*.yml', '**/*.yaml', '**/*.config.*'];

export function hasRedCommit(projectDir, key) {
  const log = git(projectDir, ['log', '-n', '300', '--format=%s', 'HEAD']);
  return log.ok && log.out.split('\n').some((s) => s.startsWith(`test(${key}): red`));
}

function isProductionCode(ctx, p) {
  const loc = locate(ctx.projectDir, p, ctx.cwd);
  if (!loc.inside || loc.rel === '.') return false;
  return !matchAny(loc.rel, ctx.config.testPatterns) && !matchAny(loc.rel, NON_CODE);
}

export function checkRedFirst(toolName, input, ctx) {
  const key = keyFromBranch(ctx.branch ?? currentBranch(ctx.projectDir));
  if (!key) return allow();
  let target = null;
  const file = toolFilePath(toolName, input);
  if (file && WRITE_TOOLS.has(toolName)) {
    if (isProductionCode(ctx, file)) target = file;
  } else if (toolName === 'Bash') {
    target = bashPathRefs(input.command ?? '', ctx.cwd).find((r) => r.write && isProductionCode(ctx, r.path))?.path ?? null;
  }
  if (!target || hasRedCommit(ctx.projectDir, key)) return allow();
  return deny(`TDD: no \`test(${key}): red\` commit on this branch yet. Write failing tests, confirm they fail for the right reason, commit them as test(${key}): red, then write code (${target}).`);
}
