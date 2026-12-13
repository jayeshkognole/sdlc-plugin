import { matchAny } from './glob.mjs';
import { bashPathRefs } from './bash-paths.mjs';
import { locate, currentBranch, allow, deny, toolFilePath, WRITE_TOOLS, NON_CODE } from './common.mjs';
import { keysFromBranch } from './git-guard.mjs';
import { checkRedEvidence } from './red.mjs';

// TDD: on a feature/KEY-* or bug/KEY-* branch, production code cannot be written until
// `forge.mjs red KEY` has signed red_record in brainstorm/KEY.md: tests seen failing before any code (red.mjs).

function isProductionCode(ctx, p, cwd) {
  const loc = locate(ctx.projectDir, p, cwd ?? ctx.cwd);
  if (!loc.inside || loc.rel === '.') return false;
  return !matchAny(loc.rel, ctx.config.testPatterns) && !matchAny(loc.rel, NON_CODE);
}

export function checkRedFirst(toolName, input, ctx) {
  const keys = keysFromBranch(ctx.branch ?? currentBranch(ctx.projectDir));
  if (!keys.length) return allow();
  let target = null;
  const file = toolFilePath(toolName, input);
  if (file && WRITE_TOOLS.has(toolName)) {
    if (isProductionCode(ctx, file)) target = file;
  } else if (toolName === 'Bash') {
    target = bashPathRefs(input.command ?? '', ctx.cwd).find((r) => r.write && isProductionCode(ctx, r.path, r.cwd))?.path ?? null;
  }
  if (!target) return allow();
  // every ticket on the branch needs its own red run before any production code
  for (const key of keys) {
    const red = checkRedEvidence(ctx.projectDir, key);
    if (red.ok) continue;
    return deny(
      `TDD: ${key}: ${red.reason}. Write ${key}'s failing tests, run \`forge.mjs red ${key}\` (it checks they fail for a real reason and signs the evidence), ` +
        `${keys.length > 1 ? `do the same for every ticket on this branch (${keys.join(', ')}), ` : ''}then write code (${target}). No commit is needed.`,
    );
  }
  return allow();
}
