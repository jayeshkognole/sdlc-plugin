// Best-effort shell command parser for guard hooks.
// It is NOT a full POSIX shell parser. It splits a command line into simple
// commands (on ; && || | & newlines), handles quotes, escapes, $(...) and
// heredocs, and records redirections. Guards built on it are a second layer:
// .claude/settings.json deny rules are the hard floor.

export function parseShell(cmd) {
  const commands = [];
  let cur = { argv: [], redirects: [] };
  let word = null;
  let pendingRedirect = null;
  const heredocs = [];
  let i = 0;
  const s = String(cmd ?? '');

  const pushWord = () => {
    if (word === null) return;
    if (pendingRedirect) {
      cur.redirects.push({ op: pendingRedirect, target: word });
      pendingRedirect = null;
    } else {
      cur.argv.push(word);
    }
    word = null;
  };
  const endCmd = () => {
    pushWord();
    if (cur.argv.length || cur.redirects.length) commands.push(cur);
    cur = { argv: [], redirects: [] };
  };

  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      const end = j < 0 ? s.length : j;
      word = (word ?? '') + s.slice(i + 1, end);
      i = end + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let out = '';
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\' && j + 1 < s.length && '"\\$`'.includes(s[j + 1])) {
          out += s[j + 1];
          j += 2;
        } else if (s[j] === '$' && s[j + 1] === '(') {
          const k = matchParen(s, j + 1);
          out += s.slice(j, k + 1);
          j = k + 1;
        } else {
          out += s[j];
          j++;
        }
      }
      word = (word ?? '') + out;
      i = j + 1;
      continue;
    }
    if (c === '\\' && i + 1 < s.length) {
      if (s[i + 1] === '\n') {
        i += 2;
        continue;
      }
      word = (word ?? '') + s[i + 1];
      i += 2;
      continue;
    }
    if (c === '$' && s[i + 1] === '(') {
      const k = matchParen(s, i + 1);
      word = (word ?? '') + s.slice(i, k + 1);
      i = k + 1;
      continue;
    }
    if (c === '#' && word === null) {
      // comment until end of line
      const nl = s.indexOf('\n', i);
      i = nl < 0 ? s.length : nl;
      continue;
    }
    if (c === '\n') {
      endCmd();
      i++;
      while (heredocs.length) {
        const { delim, owner } = heredocs.shift();
        const body = [];
        while (i < s.length) {
          const nl = s.indexOf('\n', i);
          const line = s.slice(i, nl < 0 ? s.length : nl);
          i = nl < 0 ? s.length : nl + 1;
          if (line.replace(/^\t+/, '').trim() === delim) break;
          body.push(line);
        }
        // kept so guards can inspect code fed to an interpreter (python3 - <<EOF)
        owner.heredocBody = (owner.heredocBody ? `${owner.heredocBody}\n` : '') + body.join('\n');
      }
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      pushWord();
      i++;
      continue;
    }
    if (c === '&' && s[i + 1] === '>') {
      pushWord();
      i += 2;
      if (s[i] === '>') i++;
      pendingRedirect = '>';
      continue;
    }
    if (c === ';' || c === '&' || c === '|' || c === '(' || c === ')' || c === '{' && word === null || c === '}' && word === null) {
      endCmd();
      i += s[i + 1] === c && (c === '&' || c === '|') ? 2 : 1;
      continue;
    }
    if (c === '<' && s[i + 1] === '<') {
      pushWord();
      let j = i + 2;
      if (s[j] === '<') {
        pendingRedirect = '<<<';
        i = j + 1;
        continue;
      }
      if (s[j] === '-') j++;
      while (s[j] === ' ') j++;
      const m = s.slice(j).match(/^(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/);
      if (m) {
        heredocs.push({ delim: m[2], owner: cur });
        cur.heredoc = true;
        i = j + m[0].length;
      } else {
        i = j;
      }
      continue;
    }
    if (c === '>' || c === '<') {
      if (word !== null && /^\d+$/.test(word)) word = null;
      else pushWord();
      let op = c;
      i++;
      if (c === '>' && s[i] === '>') {
        op = '>>';
        i++;
      }
      if (s[i] === '&') {
        // fd duplication such as 2>&1 - not a file
        i++;
        while (i < s.length && /[0-9-]/.test(s[i])) i++;
        continue;
      }
      if (s[i] === '|') i++;
      pendingRedirect = op;
      continue;
    }
    word = (word ?? '') + c;
    i++;
  }
  endCmd();

  // Expand nested shells: bash -c "...", sh -c '...'
  const out = [];
  for (const c of commands) {
    out.push(c);
    const name = commandName(c.argv);
    if (['bash', 'sh', 'zsh'].includes(name.cmd)) {
      const idx = c.argv.indexOf('-c', name.index);
      if (idx > 0 && c.argv[idx + 1]) out.push(...parseShell(c.argv[idx + 1]));
    }
  }
  return out;
}

function matchParen(s, openIdx) {
  let depth = 0;
  for (let j = openIdx; j < s.length; j++) {
    if (s[j] === '(') depth++;
    else if (s[j] === ')') {
      depth--;
      if (depth === 0) return j;
    }
  }
  return s.length - 1;
}

const WRAPPERS = new Set(['sudo', 'env', 'time', 'nice', 'nohup', 'command', 'exec', 'xargs', 'timeout', 'stdbuf']);

// Returns the effective command name, skipping VAR=x prefixes and wrappers.
export function commandName(argv) {
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) {
      i++;
      continue;
    }
    const base = a.split('/').pop();
    if (WRAPPERS.has(base)) {
      i++;
      // skip wrapper flags and timeout durations
      while (i < argv.length && (argv[i].startsWith('-') || /^\d+[smhd]?$/.test(argv[i]))) i++;
      continue;
    }
    return { cmd: base, index: i };
  }
  return { cmd: '', index: argv.length };
}

// Extract the subject line of `git commit -m ...` (handles heredoc in $(cat <<EOF)).
export function extractCommitMessage(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    let msg = null;
    if (a === '-m' || a === '--message') msg = argv[i + 1];
    else if (a.startsWith('--message=')) msg = a.slice('--message='.length);
    else if (/^-[a-zA-Z]*m$/.test(a) && a.length > 2) msg = argv[i + 1]; // e.g. -am
    if (msg == null) continue;
    const heredoc = msg.match(/<<-?\s*['"]?([A-Za-z_]+)['"]?\s*\n([\s\S]*?)\n\s*\1/);
    if (heredoc) msg = heredoc[2];
    if (msg.includes('$(') && !heredoc) return null; // cannot evaluate
    return msg.split('\n').map((l) => l.trim()).find((l) => l) ?? '';
  }
  return null;
}
