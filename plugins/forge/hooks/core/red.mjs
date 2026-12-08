import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { matchAny } from './glob.mjs';
import { git, readText, NON_CODE } from './common.mjs';
import { sign, verifySigned, sha256 } from './sign.mjs';

// TDD evidence. `forge.mjs red KEY` runs the unit tests, requires them to FAIL (and to
// fail on assertions, not on load errors), and writes a signed .forge/red/KEY.json with
// the hash of every new / changed test file. The red-first guard then accepts a
// `test(KEY): red` commit only if it adds tests, contains no production code, and its
// test files are exactly the ones that were seen failing.

export const redFile = (key) => `.forge/red/${key}.json`;

// Output that means the tests never ran: not a real red.
export const LOAD_ERRORS = [
  /SyntaxError:/,
  /IndentationError:/,
  /collected 0 items/,
  /No test files found/,
  /No tests found/,
  /Failed to load (?:url|config)/,
  /error TS\d+:/,
  /ERR_UNKNOWN_FILE_EXTENSION/,
];

function projectHas(projectDir, name) {
  if (!projectDir || !name) return false;
  const top = name.split('.')[0];
  const dirs = [projectDir];
  for (const e of fs.readdirSync(projectDir, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') dirs.push(path.join(projectDir, e.name));
  return dirs.some((d) => fs.existsSync(path.join(d, top)) || fs.existsSync(path.join(d, `${top}.py`)));
}

/**
 * Why a failing run is not a real red, or null if it is.
 * A missing module of the project itself (the code the tests are about to drive) is a real red;
 * a missing dependency, a syntax error or a runner / config problem is not.
 */
export function loadErrorIn(output, projectDir = null) {
  const hard = LOAD_ERRORS.find((re) => re.test(output));
  if (hard) return String(hard);
  for (const m of output.matchAll(/Cannot find (module|package) '([^']+)'/g)) {
    const spec = m[2];
    const internal = m[1] === 'module' && (spec.startsWith('.') || (projectDir && path.resolve(spec).startsWith(path.resolve(projectDir) + path.sep) && !spec.includes(`${path.sep}node_modules${path.sep}`)));
    if (!internal) return `dependency not installed: ${spec}`;
  }
  for (const m of output.matchAll(/No module named '([^']+)'/g)) {
    if (!projectHas(projectDir, m[1])) return `dependency not installed: ${m[1]}`;
  }
  return null;
}

const isTest = (rel, cfg) => matchAny(rel, cfg.testPatterns);
const isNonCode = (rel) => matchAny(rel, NON_CODE);

/** New or changed test files in the working tree (vs HEAD), with content hashes. */
export function workingTestFiles(projectDir, cfg) {
  const changed = new Set();
  const diff = git(projectDir, ['diff', '--name-only', '--diff-filter=AM', 'HEAD']);
  if (diff.ok) diff.out.split('\n').filter(Boolean).forEach((f) => changed.add(f));
  const untracked = git(projectDir, ['ls-files', '--others', '--exclude-standard']);
  if (untracked.ok) untracked.out.split('\n').filter(Boolean).forEach((f) => changed.add(f));
  const out = {};
  for (const f of [...changed].sort()) {
    if (!isTest(f, cfg)) continue;
    const text = readText(path.join(projectDir, f));
    if (text != null) out[f] = sha256(text);
  }
  return out;
}

export function writeRedEvidence(projectDir, key, { exit, output, testFiles }) {
  const rec = sign({ type: 'red', key, at: new Date().toISOString(), exit, testFiles, outputTail: output.split('\n').slice(-40).join('\n') });
  const f = path.join(projectDir, redFile(key));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(rec, null, 2)}\n`);
  return rec;
}

export function findRedCommit(projectDir, key) {
  const log = git(projectDir, ['log', '-n', '300', '--format=%H %s', 'HEAD']);
  if (!log.ok) return null;
  const line = log.out.split('\n').find((l) => l.slice(41).startsWith(`test(${key}): red`));
  return line ? line.slice(0, 40) : null;
}

/** { ok, reason } for the red-first rule. */
export function checkRedEvidence(projectDir, key, cfg) {
  const sha = findRedCommit(projectDir, key);
  if (!sha) return { ok: false, reason: `no \`test(${key}): red\` commit on this branch yet` };
  const files = git(projectDir, ['diff-tree', '--no-commit-id', '--name-only', '--diff-filter=AM', '-r', sha]);
  const all = files.ok ? files.out.split('\n').filter(Boolean) : [];
  const tests = all.filter((f) => isTest(f, cfg));
  const prod = all.filter((f) => !isTest(f, cfg) && !isNonCode(f));
  if (!tests.length) return { ok: false, reason: `the \`test(${key}): red\` commit ${sha.slice(0, 8)} adds no test files` };
  if (prod.length) return { ok: false, reason: `the red commit ${sha.slice(0, 8)} contains production code (${prod.slice(0, 3).join(', ')}); red commits hold tests only` };
  const raw = git(projectDir, ['show', `${sha}:${redFile(key)}`]);
  const text = raw.ok ? raw.out : readText(path.join(projectDir, redFile(key)));
  if (!text) return { ok: false, reason: `no red-run evidence: run \`node <forge>/scripts/forge.mjs red ${key}\` before committing the red tests, and commit ${redFile(key)} with them` };
  let ev;
  try {
    ev = JSON.parse(text);
  } catch {
    return { ok: false, reason: `${redFile(key)} is not valid JSON` };
  }
  const s = verifySigned(ev);
  if (!s.ok) return { ok: false, reason: `${redFile(key)}: ${s.reason}` };
  if (ev.key !== key || !ev.exit) return { ok: false, reason: `${redFile(key)} does not record a failing run for ${key}` };
  for (const t of tests) {
    // raw blob (git() trims the trailing newline)
    const blob = spawnSync('git', ['-C', projectDir, 'show', `${sha}:${t}`], { encoding: 'utf8' });
    if (blob.status !== 0 || ev.testFiles?.[t] !== sha256(blob.stdout)) {
      return { ok: false, reason: `${t} in the red commit is not the version seen failing by \`forge.mjs red ${key}\`; rerun it and recommit` };
    }
  }
  return { ok: true, sha };
}
