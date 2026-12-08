import { matchAny } from './glob.mjs';
import { bashPathRefs } from './bash-paths.mjs';
import { parseShell, commandName } from './shell.mjs';
import { locate, isTrackedInHead, allow, ask, toolFilePath, WRITE_TOOLS } from './common.mjs';

// Existing tests are the contract. A test is "existing" once it is committed
// (for example in the `test(KEY): red` commit). New, uncommitted tests stay editable.

export function isProtectedTest(ctx, p) {
  const loc = locate(ctx.projectDir, p, ctx.cwd);
  if (!loc.inside) return null;
  if (!matchAny(loc.rel, ctx.config.testPatterns)) return null;
  if (!isTrackedInHead(ctx.projectDir, loc.rel)) return null;
  return loc.rel;
}

const REASON = (rel) =>
  `${rel} is an existing (committed) test or snapshot. Tests must not be weakened to make code pass. ` +
  `Approve only if the test itself is wrong, and record the reason in brainstorm/KEY.md.`;

export function checkTestProtection(toolName, input, ctx) {
  const file = toolFilePath(toolName, input);
  if (file && WRITE_TOOLS.has(toolName)) {
    const rel = isProtectedTest(ctx, file);
    return rel ? ask(REASON(rel)) : allow();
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
    const rel = isProtectedTest(ctx, ref.path);
    if (rel) return ask(REASON(rel));
  }
  return allow();
}
