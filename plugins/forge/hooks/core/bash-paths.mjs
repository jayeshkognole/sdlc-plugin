import fs from 'node:fs';
import path from 'node:path';
import { parseShell, commandName } from './shell.mjs';
import { inlineScripts } from './inline.mjs';

// Commands whose path arguments are written / modified.
const WRITE_CMDS = new Set(['rm', 'rmdir', 'mv', 'cp', 'touch', 'mkdir', 'tee', 'truncate', 'ln', 'chmod', 'chown', 'dd', 'install', 'rsync', 'unlink', 'shred']);
// git subcommands that do not dump arbitrary file contents and take refs, not paths.
const GIT_SAFE = new Set(['add', 'commit', 'push', 'pull', 'fetch', 'status', 'branch', 'switch', 'checkout', 'log', 'rev-parse', 'remote', 'config', 'merge-base', 'tag', 'stash', 'init', 'clone', 'reset', 'restore', 'worktree', 'ls-files', 'symbolic-ref', 'describe', 'shortlog', 'blame']);

/**
 * Analyse a Bash command for file paths it reads or writes.
 * Returns [{ path, write, cmd }] where path is as written in the command.
 */
export function bashPathRefs(command, cwd) {
  const refs = [];
  let cur = cwd; // `cd X && cmd` runs cmd in X
  for (const c of parseShell(command)) {
    for (const r of c.redirects) {
      if (r.op === '<<<') continue;
      refs.push({ path: r.target, write: r.op !== '<', cmd: 'redirect', cwd: cur });
    }
    const { cmd, index } = commandName(c.argv);
    if (!cmd) continue;
    const args = c.argv.slice(index + 1);
    if (cmd === 'cd') {
      // cd reads no content; remember where later commands run
      const t = args.find((a) => !a.startsWith('-'));
      if (t && !t.includes('$') && !t.includes('`')) cur = path.resolve(cur, t.replace(/^~(?=\/|$)/, process.env.HOME ?? '~'));
      continue;
    }
    const isWriteCmd = WRITE_CMDS.has(cmd) || (cmd === 'sed' && args.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) || (cmd === 'perl' && args.some((a) => /^-[a-zA-Z]*i/.test(a)));

    // Executing a script by path: ./x.sh or scripts/x.sh
    const exe = c.argv[index];
    if (exe.includes('/')) refs.push({ path: exe, write: false, cmd, cwd: cur });

    let afterDoubleDash = false;
    let gitSub = null;
    if (cmd === 'git') {
      gitSub = args.find((a) => !a.startsWith('-'));
    }
    for (let k = 0; k < args.length; k++) {
      let a = args[k];
      if (a === '--') {
        afterDoubleDash = true;
        continue;
      }
      if (a.startsWith('-') && !afterDoubleDash) {
        const eq = a.indexOf('=');
        if (eq < 0) continue;
        a = a.slice(eq + 1);
      }
      if (!looksLikePath(a, cur)) continue;
      if (cmd === 'git' && !afterDoubleDash) {
        // git refs like origin/main look like paths; only count args that exist on disk
        if (!fs.existsSync(path.resolve(cur, a))) continue;
        if (GIT_SAFE.has(gitSub) && a !== gitSub) {
          // `git add .` / `git checkout -- file` style - adding is not reading contents
          if (['add', 'commit', 'status', 'ls-files', 'stash'].includes(gitSub)) continue;
        }
      }
      if (cmd === 'git' && a === gitSub) continue;
      refs.push({ path: a, write: isWriteCmd || (cmd === 'git' && ['rm', 'mv', 'checkout', 'restore'].includes(gitSub)), cmd: gitSub ? `git ${gitSub}` : cmd, cwd: cur });
    }
  }
  // Paths named inside interpreter code (node -e, python3 -c, heredocs, script files).
  for (const s of inlineScripts(command, cwd)) {
    for (const p of s.paths) refs.push({ path: p, write: s.writes, cmd: `${s.interp} (${s.source})`, cwd: s.cwd });
  }
  return refs;
}

/** Interpreter code that writes files but names no path Forge can check. */
export function opaqueWrites(command, cwd) {
  return inlineScripts(command, cwd).filter((s) => s.writes && s.source !== 'file' && !s.paths.length);
}

function looksLikePath(a, cwd) {
  if (!a || a.length > 4096) return false;
  if (a.includes('$') || a.includes('`')) return false; // dynamic - cannot evaluate
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(a)) return false; // URL
  if (/^[\w.-]+@[\w.-]+:/.test(a)) return false; // git@host:repo
  if (/^\d+(\.\d+)*$/.test(a)) return false;
  if (a.startsWith('/') || a.startsWith('./') || a.startsWith('../') || a.startsWith('~') || a === '.' || a === '..') return true;
  const staticPart = a.split(/[*?[{]/)[0];
  if (staticPart && fs.existsSync(path.resolve(cwd, staticPart))) return true;
  if (a.includes('/')) {
    // new file in an existing top-level directory: src/new/file.ts
    const first = a.split('/')[0];
    return !!first && fs.existsSync(path.resolve(cwd, first));
  }
  return false;
}
