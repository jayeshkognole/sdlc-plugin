import { parseShell, commandName, extractCommitMessage } from './shell.mjs';
import { currentBranch, allow, ask, deny } from './common.mjs';

const PROTECTED = /^(main|master|trunk|develop|release\/.*)$/;
const TYPES = 'test|feat|fix|refactor|docs|chore|perf|build|ci|style|revert';
export const COMMIT_RE = new RegExp(`^(${TYPES})\\(([A-Za-z0-9][A-Za-z0-9_-]*)\\)!?: .+`);

// feature/PROJ-123-short-name or bug/PROJ-123-short-name -> PROJ-123 (forge/ is the legacy prefix)
export const TICKET_BRANCH_RE = /^(?:feature|bug|forge)\/([A-Z][A-Z0-9_]+-\d+)/;
export function keyFromBranch(branch) {
  const m = String(branch).match(TICKET_BRANCH_RE);
  return m ? m[1] : null;
}

function pushTargets(args) {
  // git push [opts] [remote] [refspec...]
  const pos = args.filter((a) => !a.startsWith('-'));
  const refspecs = pos.slice(2); // [push, remote, ...refspecs]
  return refspecs.map((r) => r.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, ''));
}

export function checkGitGuard(toolName, input, ctx) {
  if (toolName !== 'Bash') return allow();
  let branch = ctx.branch ?? currentBranch(ctx.projectDir);
  const results = [];
  for (const c of parseShell(input.command ?? '')) {
    const { cmd, index } = commandName(c.argv);
    const args = c.argv.slice(index + 1);
    if (cmd === 'gh') {
      const [area, action] = args.filter((a) => !a.startsWith('-'));
      if (area === 'pr' && action === 'merge') results.push(deny('Forge never merges pull requests. The human reviews and merges.'));
      if (area === 'repo' && action === 'delete') results.push(deny('Forge never deletes repositories.'));
      if (area === 'api' && args.some((a) => /merge/.test(a)) && args.some((a) => /-X|--method/.test(a))) results.push(ask('this GitHub API call may merge or change repository state.'));
      continue;
    }
    if (cmd !== 'git') continue;
    const sub = args.find((a) => !a.startsWith('-'));
    // a chained `git switch -c X && git commit` runs on X: follow the branch through the command line
    if (sub === 'switch' || sub === 'checkout') {
      const rest = args.slice(args.indexOf(sub) + 1);
      const ci = rest.findIndex((a) => ['-c', '-C', '-b', '-B', '--create', '--force-create'].includes(a));
      const target = ci >= 0 ? rest[ci + 1] : rest.find((a) => !a.startsWith('-'));
      if (target && !rest.includes('--') && !/[*?\s]/.test(target)) branch = target;
    }
    if (sub === 'push') {
      const targets = pushTargets(args);
      const force = args.some((a) => a === '-f' || a === '--force' || a.startsWith('--force-with-lease') || /^\+/.test(a));
      if (targets.some((t) => PROTECTED.test(t))) results.push(deny(`pushing to ${targets.find((t) => PROTECTED.test(t))} is not allowed. Forge pushes only forge/* branches and opens a PR.`));
      else if (!targets.length && PROTECTED.test(branch)) results.push(deny(`you are on ${branch}; Forge never pushes to ${branch}. Create a forge/* branch first.`));
      else if (args.includes('--all') || args.includes('--mirror')) results.push(deny('git push --all / --mirror is not allowed.'));
      else if (force) results.push(ask('force push rewrites remote history. Human approval required.'));
      continue;
    }
    if (sub === 'merge' && PROTECTED.test(branch)) {
      results.push(deny(`merging into ${branch} is the human's job (via a reviewed PR).`));
      continue;
    }
    if (sub === 'commit') {
      if (PROTECTED.test(branch)) {
        results.push(deny(`committing directly on ${branch} is not allowed. Pull the base branch, then create feature/KEY-short-name (or bug/KEY-short-name for a bug) first.`));
        continue;
      }
      if (args.includes('--no-verify') || args.includes('-n')) results.push(ask('--no-verify skips the project hooks. Human approval required.'));
      if (TICKET_BRANCH_RE.test(branch)) {
        const msg = extractCommitMessage(args);
        if (msg !== null && !COMMIT_RE.test(msg)) {
          results.push(deny(`commit message "${msg}" does not follow Forge format: type(KEY): summary, e.g. feat(PROJ-1): export invoices as CSV, fix(PROJ-2): round tax per line.`));
        } else if (msg) {
          const key = keyFromBranch(branch);
          const scope = msg.match(COMMIT_RE)?.[2];
          if (key && scope !== key) results.push(deny(`commit scope (${scope}) must be the ticket of this branch (${key}).`));
        }
      }
      continue;
    }
    if (sub === 'reset' && args.includes('--hard')) results.push(ask('git reset --hard discards work. Human approval required.'));
    if (sub === 'clean' && args.some((a) => /^-[a-zA-Z]*f/.test(a))) results.push(ask('git clean -f deletes untracked files. Human approval required.'));
    if (sub === 'branch' && args.some((a) => a === '-D' || a === '--delete') && args.some((a) => PROTECTED.test(a))) results.push(deny('deleting a protected branch is not allowed.'));
  }
  return results.find((r) => r.decision === 'deny') ?? results.find((r) => r.decision === 'ask') ?? allow();
}
