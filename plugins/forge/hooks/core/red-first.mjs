import { matchAny } from './glob.mjs';
import { bashPathRefs } from './bash-paths.mjs';
import { locate, currentBranch, allow, deny, toolFilePath, WRITE_TOOLS, NON_CODE } from './common.mjs';
import { keyFromBranch } from './git-guard.mjs';
import { checkRedEvidence } from './red.mjs';

// TDD: on a feature/KEY-* or bug/KEY-* branch, production code cannot be written until a valid
// `test(KEY): red` commit exists: tests only, seen failing by `forge.mjs red KEY` (red.mjs).

function isProductionCode(ctx, p, cwd) {
  const loc = locate(ctx.projectDir, p, cwd ?? ctx.cwd);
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
    target = bashPathRefs(input.command ?? '', ctx.cwd).find((r) => r.write && isProductionCode(ctx, r.path, r.cwd))?.path ?? null;
  }
  if (!target) return allow();
  const red = checkRedEvidence(ctx.projectDir, key, ctx.config);
  if (red.ok) return allow();
  return deny(
    `TDD: ${red.reason}. Write failing tests, run \`forge.mjs red ${key}\` (it checks they fail for a real reason and signs the evidence), ` +
      `commit the tests and .forge/red/${key}.json as test(${key}): red, then write code (${target}).`,
  );
}
