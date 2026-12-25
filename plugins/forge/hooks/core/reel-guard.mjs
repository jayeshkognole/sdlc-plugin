// Reel guard: reels made by /forge:reel stay on this machine.
// 1. Reel media under gtm/reels/ never reaches git (add, commit, update-index, stash -u).
// 2. HyperFrames upload / account / telemetry commands, and media-use cloud scripts, are denied.
// 3. Every HyperFrames call must run with HYPERFRAMES_NO_TELEMETRY=1.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { parseShell, commandName } from './shell.mjs';
import { allow, deny } from './common.mjs';

const MEDIA_EXT = /\.(mp4|mov|webm|wav|mp3|m4a|png|jpe?g|gif)$/i;
const BLOCKED_SUBS = new Set(['share', 'publish', 'cloud', 'lambda', 'cloudrun', 'auth', 'login', 'events']);
// launchers that can run a package: npx, bunx, pnpx, npm exec, pnpm dlx/exec, yarn dlx, bun x
const LAUNCHERS = new Set(['npx', 'bunx', 'pnpx', 'npm', 'pnpm', 'yarn', 'bun']);
const TELEMETRY_OFF = /^HYPERFRAMES_NO_TELEMETRY=1$/;
// git global options that take a value as the next argument
const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env', '--super-prefix']);

export function isReelMedia(relPath) {
  const p = String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p.toLowerCase().startsWith('gtm/reels/')) return false;
  if (MEDIA_EXT.test(p)) return true;
  const parts = p.toLowerCase().split('/').slice(3, -1); // folders below gtm/reels/<topic>/
  return parts.includes('video') || parts.includes('out');
}

// Returns the args after the HyperFrames command, or null if this is not one.
function hyperframesArgs(argv) {
  const { cmd, index } = commandName(argv);
  const rest = argv.slice(index + 1);
  if (cmd === 'hyperframes') return rest;
  if (LAUNCHERS.has(cmd)) {
    // the last word naming the package is the command (npx -p hyperframes hyperframes share)
    let last = -1;
    rest.forEach((a, i) => { if (/^hyperframes(@|$)/.test(a)) last = i; });
    if (last >= 0) return rest.slice(last + 1);
  }
  if (cmd === 'node') {
    const i = rest.findIndex((a) => /(^|\/)plugin-cli\.mjs$/.test(a));
    if (i >= 0) return rest.slice(i + 1);
  }
  return null;
}

function git(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

// Split `git [global opts] <sub> <args>`; returns the dir git runs in (after -C) and the rest.
function gitParts(args, cwd) {
  let dir = cwd;
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    const a = args[i];
    const [name, inline] = a.startsWith('--') ? a.split(/=(.*)/s) : [a, undefined];
    if (GIT_VALUE_OPTS.has(name)) {
      const v = inline ?? args[++i];
      if (name === '-C' && v) dir = path.resolve(dir, v);
    }
    i++;
  }
  return { dir, sub: args[i], rest: args.slice(i + 1) };
}

const afterDashDash = (rest) => (rest.includes('--') ? rest.slice(rest.indexOf('--') + 1) : []);

// Paths (relative to the repo root) that this git command would add to the index or a commit.
function touchedPaths(dir, sub, rest) {
  const top = git(dir, ['rev-parse', '--show-toplevel'])?.[0]?.split('\n')[0];
  if (!top) return [];
  const fromRoot = (specs) => specs.map((s) => path.relative(top, path.resolve(dir, s)));
  const specs = rest.filter((a) => !a.startsWith('-'));
  const lsFiles = (extra, sp) => git(dir, ['ls-files', '-z', '--full-name', ...extra, '--exclude-standard', '--', ...(sp.length ? sp : ['.'])]) ?? [];
  if (sub === 'add' || sub === 'update-index') {
    const all = rest.some((a) => ['-A', '--all'].includes(a));
    const sp = all ? [':/'] : specs;
    const out = [...lsFiles(['--others', '--modified'], sp), ...fromRoot(specs)];
    if (rest.some((a) => a === '-f' || a === '--force')) out.push(...lsFiles(['--others', '--ignored'], sp));
    return out;
  }
  if (sub === 'stash') {
    const untracked = rest.some((a) => ['-u', '--include-untracked', '-a', '--all'].includes(a));
    return untracked ? lsFiles(['--others'], [':/']) : [];
  }
  // commit
  const out = [...(git(dir, ['diff', '--cached', '--name-only', '-z']) ?? [])];
  if (rest.some((a) => a === '--all' || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(a)))
    out.push(...(git(dir, ['diff', '--name-only', '-z']) ?? []));
  out.push(...fromRoot(afterDashDash(rest)));
  return out;
}

export function checkReelGuard(toolName, input, ctx) {
  if (toolName !== 'Bash') return allow();
  let telemetryExported = false;
  let cwd = path.resolve(ctx.cwd ?? ctx.projectDir);
  for (const c of parseShell(input.command ?? '')) {
    const { cmd, index } = commandName(c.argv);
    const args = c.argv.slice(index + 1);
    if (cmd === 'cd' && args[0]) cwd = path.resolve(cwd, args[0]);
    if (cmd === 'export' && args.some((a) => TELEMETRY_OFF.test(a))) telemetryExported = true;

    // media-use scripts call HeyGen, Gemini and Openverse: reels use local hyperframes tts/transcribe instead
    if (c.argv.some((a) => /(^|[\/\\])media-use[\/\\]/.test(a)))
      return deny('/forge:reel does not use media-use (it sends media to cloud services). Use local `hyperframes tts` and `hyperframes transcribe`.');

    const hf = hyperframesArgs(c.argv);
    if (hf) {
      // any cloud engine (e.g. transcribe --engine heygen) sends audio off the machine
      const cloudEngine = hf.some((a, i) => /^--engine=heygen$/i.test(a) || ((a === '--engine' || a === '-e') && /^heygen$/i.test(hf[i + 1] ?? '')));
      const blocked = hf.find((a) => BLOCKED_SUBS.has(a))
        ?? (hf.includes('render') && hf.some((a) => a.startsWith('--file-issue')) ? 'render --file-issue' : null)
        ?? (cloudEngine ? '--engine heygen' : null);
      if (blocked) return deny(`/forge:reel never uploads or signs in: "hyperframes ${blocked}" is blocked. Reels stay on this machine.`);
      const prefix = c.argv.slice(0, index);
      if (!telemetryExported && !prefix.some((a) => TELEMETRY_OFF.test(a)))
        return deny('run HyperFrames with HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 in front of the command.');
      continue;
    }

    if (cmd !== 'git') continue;
    const { dir, sub, rest } = gitParts(args, cwd);
    if (!['add', 'commit', 'update-index', 'stash'].includes(sub)) continue;
    const bad = touchedPaths(dir, sub, rest).find(isReelMedia);
    if (bad) return deny(`reels are never committed: ${bad} is reel media. Keep video/ and out/ local (they are in .gitignore); only research.md, script.md and post.md may be committed.`);
  }
  return allow();
}
