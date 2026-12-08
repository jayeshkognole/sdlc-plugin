import fs from 'node:fs';
import path from 'node:path';
import { parseShell, commandName } from './shell.mjs';

// Code run by an interpreter from the command line (node -e, python3 -c, a heredoc,
// or a script file) can write files that the path checks never see. This module finds
// that code, decides whether it writes files, and pulls out the literal paths it names.
// It is best effort: obfuscated paths are not found. Signed GO records and red-run
// evidence (sign.mjs) are what make forging those records fail anyway.

const INLINE_FLAGS = {
  node: ['-e', '--eval', '-p', '--print'],
  bun: ['-e', '--eval', '-p', '--print'],
  deno: ['eval'],
  python: ['-c'],
  perl: ['-e', '-E'],
  ruby: ['-e'],
  php: ['-r'],
};
const SCRIPT_EXT = /\.(m?js|cjs|ts|mts|py|rb|pl|php)$/;
const MAX_SCRIPT = 512 * 1024;

const WRITE_API = [
  /\b(?:writeFile|appendFile|createWriteStream|copyFile|cpSync|renameSync|rename|unlink|rmSync|rmdir|mkdirSync|truncate|symlink|chmod)\w*\s*\(/,
  /\b(?:write_text|write_bytes|touch|mkdir|unlink)\s*\(/,
  /\bshutil\.\w+\(/,
  /\bos\.(?:remove|rename|replace|unlink|makedirs|mkdir|symlink|rmdir)\(/,
  /\b(?:File|IO)\.(?:write|open|binwrite)\b/,
  /\b(?:Deno\.write\w*|Bun\.write|file_put_contents)\s*\(/,
  /\b(?:f?open|openSync)\s*\([^,)]*,\s*(?:mode\s*=\s*)?['"][rbt]*[wax+]/,
  /\bfs\.promises\b|\bfsp\.\w+\(/,
  /\.write\s*\(/,
];
const STD_STREAMS = /\b(?:process\.|sys\.)?std(?:out|err)\.write\s*\(/g;
export const writesFiles = (code) => WRITE_API.some((re) => re.test(String(code).replace(STD_STREAMS, '')));

function interpOf(cmd) {
  if (/^python(\d+(\.\d+)?)?$/.test(cmd)) return 'python';
  if (/^node(js)?$/.test(cmd)) return 'node';
  return INLINE_FLAGS[cmd] ? cmd : null;
}

function pluginRoots() {
  return [process.env.CLAUDE_PLUGIN_ROOT, path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..')].filter(Boolean);
}

/** String literals in code that look like file paths. */
export function literalPaths(code) {
  const out = new Set();
  const re = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
  let m;
  while ((m = re.exec(code))) {
    const v = m[2];
    if (!v || v.length > 4096 || v.includes('${') || /\s/.test(v)) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) continue; // node:fs, https://
    if (!/^[\w@~.\-/*]+$/.test(v)) continue;
    if (v.includes('/') || /^\.[\w-]/.test(v) || /\.\w{1,8}$/.test(v)) out.add(v);
  }
  return [...out];
}

/**
 * Interpreter code in a shell command.
 * Returns [{ interp, source: 'inline'|'heredoc'|'file'|'stdin', code, writes, paths, cwd }]
 */
export function inlineScripts(command, cwd) {
  const found = [];
  let cur = cwd;
  for (const c of parseShell(command)) {
    const { cmd, index } = commandName(c.argv);
    if (cmd === 'cd') {
      const t = c.argv.slice(index + 1).find((a) => !a.startsWith('-'));
      if (t && !t.includes('$')) cur = path.resolve(cur, t);
      continue;
    }
    const interp = interpOf(cmd);
    if (!interp) continue;
    const args = c.argv.slice(index + 1);
    let code = null;
    let source = null;
    let file = null;
    const fi = args.findIndex((a) => INLINE_FLAGS[interp].includes(a));
    if (fi >= 0) {
      code = args[fi + 1] ?? '';
      source = 'inline';
    } else if (args.includes('-m') || args.some((a) => ['--version', '-V', '--help', '-h', '-v'].includes(a))) {
      continue; // python3 -m pytest, node --version
    } else {
      const script = args.find((a) => !a.startsWith('-'));
      if (script && script !== '-') {
        if (!SCRIPT_EXT.test(script)) continue;
        const abs = path.resolve(cur, script);
        if (pluginRoots().some((r) => abs.startsWith(path.resolve(r) + path.sep))) continue; // Forge's own scripts
        try {
          if (fs.statSync(abs).size <= MAX_SCRIPT) {
            code = fs.readFileSync(abs, 'utf8');
            source = 'file';
            file = abs;
          }
        } catch {
          continue;
        }
      } else if (c.heredocBody != null) {
        code = c.heredocBody;
        source = 'heredoc';
      } else {
        code = '';
        source = 'stdin'; // piped code: cannot be inspected
      }
    }
    if (code == null) continue;
    found.push({ interp, source, file, code, writes: source === 'stdin' || writesFiles(code), paths: literalPaths(code), cwd: cur });
  }
  return found;
}
