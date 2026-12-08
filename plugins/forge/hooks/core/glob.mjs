// Minimal, dependency-free glob matching with gitignore-like semantics.
//   **      any number of path segments (including none)
//   *       anything except "/"
//   ?       one character except "/"
//   {a,b}   alternation
//   dir/    trailing slash means "everything under dir"
// A pattern without "/" matches the basename at any depth (like .gitignore).

const SPECIAL = /[.+^$()|[\]\\]/;

function toRegexSource(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{') {
      const end = glob.indexOf('}', i);
      if (end > i) {
        const alts = glob.slice(i + 1, end).split(',').map(toRegexSource);
        re += `(?:${alts.join('|')})`;
        i = end;
      } else {
        re += '\\{';
      }
    } else if (SPECIAL.test(c)) {
      re += `\\${c}`;
    } else {
      re += c;
    }
  }
  return re;
}

export function normalizeGlob(glob) {
  let g = String(glob).trim();
  if (g.startsWith('./')) g = g.slice(2);
  if (g.startsWith('/')) g = g.slice(1);
  if (g.endsWith('/')) g += '**';
  return g;
}

const cache = new Map();

export function globToRegExp(glob) {
  const g = normalizeGlob(glob);
  if (cache.has(g)) return cache.get(g);
  const anchored = g.includes('/');
  const src = toRegexSource(g);
  const re = new RegExp(anchored ? `^${src}$` : `^(?:.*/)?${src}$`);
  cache.set(g, re);
  return re;
}

export function matchGlob(relPath, glob) {
  const p = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  return globToRegExp(glob).test(p);
}

export function matchAny(relPath, globs) {
  return globs.some((g) => matchGlob(relPath, g));
}

// A directory is "covered" when every file below it would be allowed.
// We approximate this with a probe path that only a recursive pattern can match.
const PROBE = 'forge-probe-dir/forge-probe-file.forge-probe';
export function dirCovered(relDir, globs) {
  const d = relDir.replace(/\/+$/, '').replace(/^\.\/?/, '');
  const probe = d ? `${d}/${PROBE}` : PROBE;
  return matchAny(probe, globs);
}

// Parse a list file: one glob per line, "#" comments, blank lines ignored.
export function parseGlobList(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+#.*$/, '').trim())
    .filter((l) => l && !l.startsWith('#'));
}
