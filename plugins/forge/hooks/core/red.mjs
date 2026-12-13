import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { matchAny } from './glob.mjs';
import { git, readText, parseFrontmatter, setFrontmatterFields, NON_CODE } from './common.mjs';
import { sign, verifySigned, sha256 } from './sign.mjs';

// TDD evidence. `forge.mjs red KEY` runs the unit tests, requires them to FAIL (and to
// fail on assertions, not on load errors), and signs a one-line `red_record` field in the
// frontmatter of brainstorm/KEY.md with the hash of every new / changed test file (no
// separate evidence file). It refuses once production code has changed, so the evidence
// proves the tests came first. The red-first guard then accepts that evidence (no commit
// needed), and test protection locks the listed test files.

export const RED_FIELD = 'red_record';
export const redFile = (key) => `brainstorm/${key}.md`;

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

// The failing summary goes into ## Test evidence (by the skill), not into the record.
export function writeRedEvidence(projectDir, key, { exit, testFiles }) {
  const head = git(projectDir, ['rev-parse', 'HEAD']);
  const rec = sign({ type: 'red', key, at: new Date().toISOString(), head: head.ok ? head.out : null, exit, testFiles });
  const f = path.join(projectDir, redFile(key));
  const text = readText(f);
  if (text == null) throw new Error(`${redFile(key)} not found: run /forge:brainstorm ${key} first`);
  fs.writeFileSync(f, setFrontmatterFields(text, { [RED_FIELD]: JSON.stringify(rec) }));
  return rec;
}

/** New or changed production files in the working tree (vs HEAD): not tests, not docs / config. */
export function workingProductionFiles(projectDir, cfg) {
  const changed = new Set();
  const diff = git(projectDir, ['diff', '--name-only', '--diff-filter=AM', 'HEAD']);
  if (diff.ok) diff.out.split('\n').filter(Boolean).forEach((f) => changed.add(f));
  const untracked = git(projectDir, ['ls-files', '--others', '--exclude-standard']);
  if (untracked.ok) untracked.out.split('\n').filter(Boolean).forEach((f) => changed.add(f));
  return [...changed].filter((f) => !isTest(f, cfg) && !isNonCode(f)).sort();
}

/** The signed red evidence for KEY in the working tree: { ok, ev } or { ok: false, reason }. */
export function readRedEvidence(projectDir, key) {
  const raw = parseFrontmatter(readText(path.join(projectDir, redFile(key))) ?? '')[RED_FIELD];
  if (!raw) return { ok: false, reason: `no red-run evidence: write the failing tests, then run \`node <forge>/scripts/forge.mjs red ${key}\`` };
  let ev;
  try {
    ev = JSON.parse(raw);
  } catch {
    return { ok: false, reason: `${RED_FIELD} in ${redFile(key)} is not valid JSON` };
  }
  const s = verifySigned(ev);
  if (!s.ok) return { ok: false, reason: `${redFile(key)}: ${s.reason}` };
  if (ev.key !== key || !ev.exit) return { ok: false, reason: `${redFile(key)} does not record a failing run for ${key}` };
  if (!Object.keys(ev.testFiles ?? {}).length) return { ok: false, reason: `${redFile(key)} lists no test files` };
  if (ev.head) {
    const anc = spawnSync('git', ['-C', projectDir, 'merge-base', '--is-ancestor', ev.head, 'HEAD']);
    if (anc.status !== 0) return { ok: false, reason: `${redFile(key)} was recorded on another history (${String(ev.head).slice(0, 8)}); rerun \`forge.mjs red ${key}\`` };
  }
  return { ok: true, ev };
}

/** Test files signed by a valid red run of any of these keys. */
export function lockedByRed(projectDir, keys) {
  const out = new Set();
  for (const k of keys) {
    const r = readRedEvidence(projectDir, k);
    if (r.ok) Object.keys(r.ev.testFiles).forEach((f) => out.add(f));
  }
  return out;
}

/**
 * { ok, reason } for the red-first rule. No commit is needed: `forge.mjs red KEY` signs the
 * evidence only when no production code has changed yet, and the test files it lists stay
 * locked (test-protection.mjs) from then on.
 */
export function checkRedEvidence(projectDir, key) {
  return readRedEvidence(projectDir, key);
}
