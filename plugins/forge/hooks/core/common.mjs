import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { matchAny, parseGlobList } from './glob.mjs';

export const FORGE_DIR = '.forge';
export const ALLOWLIST_FILE = '.forge/allowed-paths';
export const DECOYS_FILE = '.forge/decoys';
export const CONFIG_FILE = '.forge/config.json';

// Never readable or writable by Claude, whatever the allowlist says.
export const HARD_DENY = [
  '.env',
  '.env.*',
  '**/.env',
  '**/.env.*',
  '**/*.pem',
  '**/*.key',
  '**/*.p12',
  '**/*.pfx',
  '**/id_rsa*',
  '**/id_ed25519*',
  'secrets/**',
  '**/secrets/**',
  '**/.aws/credentials',
  '**/.npmrc',
  '**/.pypirc',
  '**/.config/forge/**', // Forge signing key: GO / approval / red-run records are signed with it
];
// Exceptions to HARD_DENY (templates that are meant to be read).
export const HARD_DENY_EXCEPTIONS = ['**/.env.example', '**/.env.sample', '**/.env.template', '.env.example', '.env.sample', '.env.template'];

// Readable but never writable by Claude: only the human widens access or confirms GO.
export const WRITE_DENY = [
  '.forge/allowed-paths',
  '.forge/decoys',
  '.forge/config.json',
  'verify.sh',
  '.forge/verify/**',
  '.github/workflows/forge-verify.yml',
  '.claude/settings.json',
  '.claude/settings.local.json',
  '.gitattributes',
];

// Files that are never "production code" for the TDD red-first rule.
export const NON_CODE = ['**/*.md', 'brainstorm/**', 'backlog/**', 'spec/**', 'gtm/**', 'ops/**', '.forge/**', '**/package.json', '**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock', '**/*.lock', '**/*.toml', '**/*.yml', '**/*.yaml', '**/*.config.*', '**/.gitignore', '**/.env.example'];

export const DEFAULT_CONFIG = {
  baseBranch: 'main',
  testPatterns: [
    '**/*.test.*',
    '**/*.spec.*',
    '**/__tests__/**',
    '**/tests/**',
    '**/test/**',
    '**/e2e/**',
    '**/__snapshots__/**',
    '**/*.snap',
    '**/test_*.py',
    '**/*_test.py',
    '**/conftest.py',
    '**/*.feature',
  ],
  askOnUncoveredSearch: true,
  cost: 'lean',
  worktree: false,
  models: { brainstorm: 'inherit', implement: 'inherit', test: 'inherit' },
  effort: { brainstorm: 'inherit', implement: 'inherit', test: 'inherit' },
  brainstorm: { freshReview: 'auto' },
  tracker: { type: 'local', prefix: 'APP' },
  gates: {
    changedLineCoverage: 90,
    mutationScore: 70,
    allowNoMutationReport: false,
    blockSeverities: ['high', 'critical'],
  },
  coverage: { lcov: 'coverage/lcov.info' },
  mutation: { tool: 'stryker', report: 'reports/mutation/mutation.json' },
  e2e: { command: 'npx playwright test', resultsDir: 'test-results' },
  verify: {
    packages: [],
    commands: {},
    require: ['lint', 'typecheck', 'unit', 'deps', 'licences', 'secrets', 'sast'],
    timeoutMinutes: 30,
  },
  security: { ignore: [] },
  licences: {
    allowed: ['MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Unlicense', 'CC0-1.0', 'CC-BY-4.0', 'BlueOak-1.0.0', 'Python-2.0', 'PSF-2.0', 'Zlib', 'MPL-2.0'],
    exceptions: [],
  },
  nfr: { bundle: [], lighthouse: null, k6: null },
  deploy: { target: 'undecided', environments: ['staging', 'production'] },
  watchdog: { trigger: 'both', intervalMinutes: 15, maxAttempts: 3 },
  jira: { projectKey: '', doneTransition: 'Done', reviewTransition: 'In Review' },
};

// Stage models. Accepts: inherit | opus | sonnet | haiku | fable, optionally with a version
// (opus-5.5, opus-5-5, claude-opus-5-5). The Agent tool takes only the family alias, which
// resolves to the latest model of that family, so the alias is what is returned; a version that
// is not the current one cannot be pinned and yields a warning. Invalid values return null.
export const CURRENT_MODELS = { opus: '5.5', sonnet: '5.5', haiku: '5.5', fable: '5.2' };
export function parseModel(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'inherit') return { alias: 'inherit' };
  const m = /^(?:claude-)?(opus|sonnet|haiku|fable)(?:[- ]?(\d+)(?:[.-](\d+))?)?$/.exec(v);
  if (!m) return null;
  const alias = m[1];
  if (!m[2]) return { alias };
  const version = m[3] ? `${m[2]}.${m[3]}` : `${m[2]}.0`;
  const cur = CURRENT_MODELS[alias];
  return version === cur || (!m[3] && cur.startsWith(`${m[2]}.`))
    ? { alias }
    : { alias, warning: `${alias} ${version} cannot be pinned: subagents take only the alias, which is the latest (${alias} ${cur})` };
}

// Thinking effort per stage, as in Claude Code: inherit (the session's) | low | medium | high | xhigh | max.
// Subagents take it as the Agent tool's `effort`. "ultrathink" is accepted as max. Invalid values return null.
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export function parseEffort(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'inherit') return 'inherit';
  if (v === 'ultrathink') return 'max';
  return EFFORTS.includes(v) ? v : null;
}

export function projectDirFrom(input) {
  return path.resolve(process.env.CLAUDE_PROJECT_DIR || input?.cwd || process.cwd());
}

// /forge:go builds each branch in its own git worktree here (forge.mjs worktree add/remove).
export const WORKTREES_DIR = '.forge/worktrees';

// The worktree root that contains abs, or null. Guards check paths against it,
// while policy and config still come from the main checkout (human-owned).
export function worktreeOf(projectDir, abs) {
  if (!abs) return null;
  const base = path.join(realish(path.resolve(projectDir)), WORKTREES_DIR) + path.sep;
  const real = realish(path.resolve(abs));
  if (!real.startsWith(base)) return null;
  const name = real.slice(base.length).split(path.sep)[0];
  return name ? base + name : null;
}

export function forgeEnabled(projectDir) {
  return fs.existsSync(path.join(projectDir, ALLOWLIST_FILE));
}

export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export function loadConfig(projectDir) {
  const raw = readText(path.join(projectDir, CONFIG_FILE));
  let user = {};
  if (raw) {
    try {
      user = JSON.parse(raw);
    } catch {
      user = {};
    }
  }
  return deepMerge(DEFAULT_CONFIG, user);
}

function deepMerge(a, b) {
  if (Array.isArray(b) || typeof b !== 'object' || b === null) return b === undefined ? a : b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = typeof v === 'object' && v !== null && !Array.isArray(v) && typeof a?.[k] === 'object' ? deepMerge(a[k], v) : v;
  }
  return out;
}

export function loadPolicy(projectDir) {
  const allow = parseGlobList(readText(path.join(projectDir, ALLOWLIST_FILE)) ?? '');
  const decoys = parseGlobList(readText(path.join(projectDir, DECOYS_FILE)) ?? '');
  return { allow, hardDeny: [...HARD_DENY, ...decoys], writeDeny: WRITE_DENY, decoys };
}

export function isHardDenied(rel, policy) {
  return matchAny(rel, policy.hardDeny) && !matchAny(rel, HARD_DENY_EXCEPTIONS);
}

export function isWriteDenied(rel, policy) {
  return matchAny(rel, policy.writeDeny);
}

// Resolve a path relative to the project. Returns { abs, rel, inside }.
export function locate(projectDir, p, cwd = projectDir) {
  let expanded = String(p);
  if (expanded === '~' || expanded.startsWith('~/')) expanded = path.join(os.homedir(), expanded.slice(1));
  const abs = path.resolve(cwd, expanded);
  const real = realish(abs);
  const root = realish(projectDir);
  const rel = path.relative(root, real).split(path.sep).join('/');
  const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  return { abs: real, rel: rel === '' ? '.' : rel, inside };
}

// realpath for the longest existing prefix (so new files resolve through symlinked dirs).
function realish(p) {
  let cur = p;
  const tail = [];
  while (cur && !fs.existsSync(cur)) {
    tail.unshift(path.basename(cur));
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  let base;
  try {
    base = fs.realpathSync(cur);
  } catch {
    base = cur;
  }
  return path.join(base, ...tail);
}

// Places outside the project that are always fine to touch.
export function trustedOutside(abs) {
  const roots = [
    process.env.CLAUDE_PLUGIN_ROOT,
    path.join(os.homedir(), '.claude', 'plugins'),
    path.join(os.homedir(), '.claude', 'skills'),
    os.tmpdir(),
    '/tmp',
    '/private/tmp',
    '/private/var/folders',
    '/var/folders',
  ].filter(Boolean);
  if (['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/tty'].includes(abs)) return true;
  return roots.some((r) => {
    const rr = realish(path.resolve(r));
    return abs === rr || abs.startsWith(rr + path.sep);
  });
}

export function git(projectDir, args) {
  const r = spawnSync('git', ['-C', projectDir, ...args], { encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

export function currentBranch(projectDir) {
  const r = git(projectDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return r.ok ? r.out : '';
}

export function isTrackedInHead(projectDir, rel) {
  return git(projectDir, ['cat-file', '-e', `HEAD:${rel}`]).ok;
}

// Frontmatter helpers (simple "key: value" YAML subset).
export function parseFrontmatter(text) {
  const m = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*?)\s*$/);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

export function setFrontmatterFields(text, fields) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) throw new Error('file has no frontmatter');
  let body = m[1];
  for (const [k, v] of Object.entries(fields)) {
    const re = new RegExp(`^${k}:.*$`, 'm');
    if (re.test(body)) body = body.replace(re, () => `${k}: ${v}`);
    else body += `\n${k}: ${v}`;
  }
  return text.replace(m[0], () => `---\n${body}\n---`);
}

// Apply an Edit / MultiEdit / Write tool input to the current file text.
export function simulateWrite(toolName, input, currentText) {
  if (toolName === 'Write') return input.content ?? '';
  const edits = toolName === 'MultiEdit' ? input.edits ?? [] : [input];
  let text = currentText ?? '';
  for (const e of edits) {
    const oldS = e.old_string ?? '';
    const newS = e.new_string ?? '';
    if (oldS === '') {
      text = newS + text;
    } else if (e.replace_all) {
      text = text.split(oldS).join(newS);
    } else {
      text = text.replace(oldS, () => newS);
    }
  }
  return text;
}

// ---- decisions ---------------------------------------------------------
const RANK = { allow: 0, ask: 1, deny: 2 };

export function combine(results) {
  let best = { decision: 'allow', reasons: [] };
  for (const r of results.filter(Boolean)) {
    if (RANK[r.decision] > RANK[best.decision]) best = { decision: r.decision, reasons: [r.reason] };
    else if (r.decision === best.decision && r.decision !== 'allow') best.reasons.push(r.reason);
  }
  return best;
}

export const allow = () => ({ decision: 'allow' });
export const ask = (reason) => ({ decision: 'ask', reason });
export const deny = (reason) => ({ decision: 'deny', reason });

export function emitPreToolUse(result) {
  if (result.decision === 'allow') return;
  const reason = `[forge] ${[...new Set(result.reasons)].join(' | ')}`;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: result.decision,
        permissionDecisionReason: reason,
      },
    }),
  );
}

export async function readStdinJson() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

// Which file paths does a file tool touch?
export function toolFilePath(toolName, input) {
  if (['Read', 'Edit', 'Write', 'MultiEdit'].includes(toolName)) return input.file_path;
  if (toolName === 'NotebookEdit' || toolName === 'NotebookRead') return input.notebook_path;
  return null;
}

export const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
