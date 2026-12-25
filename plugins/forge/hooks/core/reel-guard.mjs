// Reel guard: reels made by /forge:reel stay on this machine.
// 1. Reel media under gtm/reels/ never reaches git (add or commit).
// 2. HyperFrames upload / account / telemetry commands are denied.
// 3. Every HyperFrames call must run with HYPERFRAMES_NO_TELEMETRY=1.
import { execFileSync } from 'node:child_process';
import { parseShell, commandName } from './shell.mjs';
import { allow, deny } from './common.mjs';

const MEDIA_EXT = /\.(mp4|mov|webm|wav|mp3|m4a|png|jpe?g|gif)$/i;
const BLOCKED_SUBS = new Set(['share', 'publish', 'cloud', 'lambda', 'cloudrun', 'auth', 'login', 'events']);
const RUNNERS = new Set(['npx', 'bunx', 'pnpx']);
const TELEMETRY_OFF = /^HYPERFRAMES_NO_TELEMETRY=1$/;

export function isReelMedia(relPath) {
  const p = String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p.startsWith('gtm/reels/')) return false;
  if (MEDIA_EXT.test(p)) return true;
  const parts = p.split('/').slice(3, -1); // folders below gtm/reels/<topic>/
  return parts.includes('video') || parts.includes('out');
}

// Returns the args after the HyperFrames command, or null if this is not one.
function hyperframesArgs(argv) {
  const { cmd, index } = commandName(argv);
  const rest = argv.slice(index + 1);
  if (cmd === 'hyperframes') return rest;
  if (RUNNERS.has(cmd)) {
    const i = rest.findIndex((a) => !a.startsWith('-'));
    if (i >= 0 && /^hyperframes(@|$)/.test(rest[i])) return rest.slice(i + 1);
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

function afterDashDash(args) {
  const i = args.indexOf('--');
  return i >= 0 ? args.slice(i + 1) : [];
}

function stagedPaths(projectDir, sub, args) {
  const rest = args.slice(args.indexOf(sub) + 1);
  if (sub === 'add') {
    const all = rest.some((a) => ['-A', '--all', '-u', '--update'].includes(a));
    const specs = rest.filter((a) => !a.startsWith('-'));
    const files = git(projectDir, ['ls-files', '-z', '--others', '--modified', '--exclude-standard', '--', ...(all || !specs.length ? ['.'] : specs)]);
    // a forced add (-f) ignores .gitignore, so list ignored files too
    const forced = rest.some((a) => a === '-f' || a === '--force')
      ? git(projectDir, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', ...(specs.length ? specs : ['.'])])
      : [];
    return [...(files ?? []), ...(forced ?? []), ...specs];
  }
  const out = [...(git(projectDir, ['diff', '--cached', '--name-only', '-z']) ?? [])];
  if (rest.some((a) => a === '-a' || a === '--all' || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(a) && !a.startsWith('--')))
    out.push(...(git(projectDir, ['diff', '--name-only', '-z']) ?? []));
  out.push(...afterDashDash(rest));
  return out;
}

export function checkReelGuard(toolName, input, ctx) {
  if (toolName !== 'Bash') return allow();
  let telemetryExported = false;
  for (const c of parseShell(input.command ?? '')) {
    const { cmd, index } = commandName(c.argv);
    const args = c.argv.slice(index + 1);
    if (cmd === 'export' && args.some((a) => TELEMETRY_OFF.test(a))) telemetryExported = true;

    // media-use scripts call HeyGen, Gemini and Openverse: reels use local hyperframes tts/transcribe instead
    if (c.argv.some((a) => /(^|[\/\\])media-use[\/\\]/.test(a)))
      return deny('/forge:reel does not use media-use (it sends media to cloud services). Use local `hyperframes tts` and `hyperframes transcribe`.');

    const hf = hyperframesArgs(c.argv);
    if (hf) {
      const sub = hf.find((a) => !a.startsWith('-'));
      if (BLOCKED_SUBS.has(sub) || (sub === 'render' && hf.some((a) => a.startsWith('--file-issue'))))
        return deny(`/forge:reel never uploads or signs in: "hyperframes ${sub}${sub === 'render' ? ' --file-issue' : ''}" is blocked. Reels stay on this machine.`);
      const prefix = c.argv.slice(0, index);
      if (!telemetryExported && !prefix.some((a) => TELEMETRY_OFF.test(a)))
        return deny('run HyperFrames with HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 in front of the command.');
      continue;
    }

    if (cmd !== 'git') continue;
    const sub = args.find((a) => !a.startsWith('-'));
    if (sub !== 'add' && sub !== 'commit') continue;
    const bad = stagedPaths(ctx.projectDir, sub, args).find(isReelMedia);
    if (bad) return deny(`reels are never committed: ${bad} is reel media. Keep video/ and out/ local (they are in .gitignore); only research.md, script.md and post.md may be committed.`);
  }
  return allow();
}
