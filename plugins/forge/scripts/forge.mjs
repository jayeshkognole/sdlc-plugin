#!/usr/bin/env node
// Forge state CLI used by the skills.
//   forge.mjs status [--json]          where is this project in the lifecycle?
//   forge.mjs gate KEY                 stage-0 check for /forge:go (exit 1 if not GO'd)
//   forge.mjs access [check <path>...] show the allowlist, or check paths
//   forge.mjs new-brainstorm KEY [--type feature|bug] [--title "..."]
//   forge.mjs discovery-entry KEY         print a discovery.md block skeleton for KEY
//   forge.mjs red KEY                     run the unit tests, require a real failure, sign red_record in brainstorm/KEY.md
//   forge.mjs ticket new --title "..." [--type feature|bug|chore] [--feature F-01] [--priority P1] [--depends APP-1,APP-2]
//   forge.mjs ticket list | ticket set KEY <todo|in-progress|review|done>      local tracker (backlog/)
//   forge.mjs readiness                   unchecked required items in ops/readiness.md (exit 1 if any)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forgeEnabled, loadPolicy, loadConfig, readText, parseFrontmatter, currentBranch, git, HARD_DENY, WRITE_DENY } from '../hooks/core/common.mjs';
import { verifyGo, verifyApproval, KEY_RE } from '../hooks/core/confirm.mjs';
import { keysFromBranch } from '../hooks/core/git-guard.mjs';
import { workingTestFiles, workingProductionFiles, lockedByRed, writeRedEvidence, loadErrorIn, redFile } from '../hooks/core/red.mjs';
import { setFrontmatterFields } from '../hooks/core/common.mjs';
import { classifyPath } from '../hooks/core/path-allowlist.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES = path.join(HERE, '..', 'templates');
const args = process.argv.slice(2);
const pi = args.indexOf('--project');
const projectDir = path.resolve(pi >= 0 ? args[pi + 1] : process.env.CLAUDE_PROJECT_DIR || process.cwd());
const json = args.includes('--json');
const VALUE_FLAGS = ['--project', '--type', '--title', '--feature', '--priority', '--depends'];
const positional = args.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1]));
const [cmd, ...rest] = positional;
const opt = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};

function exists(rel) {
  return fs.existsSync(path.join(projectDir, rel));
}

function status() {
  const spec = parseFrontmatter(readText(path.join(projectDir, 'spec.md')) ?? '');
  const bdir = path.join(projectDir, 'brainstorm');
  const tickets = fs.existsSync(bdir)
    ? fs
        .readdirSync(bdir)
        .filter((f) => f.endsWith('.md'))
        .map((f) => {
          const fm = parseFrontmatter(readText(path.join(bdir, f)));
          return { key: path.basename(f, '.md'), status: fm.status ?? 'unknown', type: fm.type ?? '' };
        })
    : [];
  const dirty = git(projectDir, ['status', '--porcelain']).out;
  const hasCode = ['package.json', 'pyproject.toml', 'requirements.txt'].some(exists) || exists('.forge/scaffold.json');
  // an approval counts only when backed by a signed human record
  const gateState = (g, file) => (!exists(file) ? 'missing' : spec[`${g}_status`] === 'approved' ? (verifyApproval(projectDir, g).ok ? 'approved' : 'unverified') : spec[`${g}_status`] ?? 'draft');
  const s = {
    projectDir,
    forgeEnabled: forgeEnabled(projectDir),
    branch: currentBranch(projectDir),
    dirtyFiles: dirty ? dirty.split('\n').length : 0,
    newApp: {
      spec: gateState('spec', 'spec.md'),
      mockup: exists('spec.md') ? gateState('mockup', 'mockups/ux.html') : 'missing',
      schema: exists('spec.md') ? gateState('schema', 'db/schema.md') : 'missing',
      scaffold: hasCode ? 'present' : 'missing',
      backlog: listTickets().length,
    },
    tickets,
    backlog: listTickets().filter((t) => t.status !== 'done').slice(0, 20),
    cost: costMode(loadConfig(projectDir)),
    watchdog: readText(path.join(projectDir, '.forge/watch/state.json')) ? JSON.parse(readText(path.join(projectDir, '.forge/watch/state.json'))) : null,
  };
  s.suggestion = suggest(s);
  return s;
}

function suggest(s) {
  if (!s.forgeEnabled) return 'Run /forge:init to enable Forge in this project, then /forge:doctor.';
  const n = s.newApp;
  const building = s.tickets.find((t) => t.status === 'confirmed');
  if (building) return `GO given for ${building.key}: run /forge:go ${building.key}.`;
  const drafts = s.tickets.filter((t) => t.status === 'draft');
  if (drafts.length) return `Brainstorm ${drafts.map((t) => t.key).join(', ')} is waiting: answer open questions, then the human types "GO ${drafts[0].key}".`;
  const unverified = ['spec', 'mockup', 'schema'].find((g) => n[g] === 'unverified');
  if (unverified) return `spec.md says ${unverified} is approved but no signed human approval exists: the human types "APPROVE ${unverified.toUpperCase()}".`;
  if (n.spec === 'missing' && n.scaffold === 'missing' && !s.backlog.length) return 'New app: start with /forge:spec.';
  if (n.spec === 'draft') return 'Finish /forge:spec; the human approves with "APPROVE SPEC".';
  if (n.spec === 'approved' && n.mockup !== 'approved') return n.mockup === 'missing' ? 'Next: /forge:mockup.' : 'Iterate on the mockup; the human approves with "APPROVE MOCKUP".';
  if (n.mockup === 'approved' && n.schema !== 'approved') return n.schema === 'missing' ? 'Next: /forge:db.' : 'Review db/schema.md; the human approves with "APPROVE SCHEMA".';
  if (n.schema === 'approved' && n.scaffold === 'missing') return 'Next: /forge:scaffold.';
  if (n.spec === 'approved' && n.scaffold === 'present' && n.backlog === 0) return 'Next: /forge:backlog (split spec.md into tickets).';
  const next = s.backlog.find((t) => t.status === 'todo');
  if (next) return `Next ticket: /forge:brainstorm ${next.key} (${next.title}). After a merge: discovery update (/forge:go Stage 8), /forge:launch; before going live: /forge:ship.`;
  return 'Pick a ticket: /forge:brainstorm KEY (or /forge:add-ticket). After a merge: discovery update (/forge:go Stage 8) and /forge:launch; before going live: /forge:ship and /forge:ops.';
}

// gate APP-1 [APP-2 ...]: every ticket built together needs its own valid GO
// lean (default): fewer tokens, one commit, no /forge:secure in go. full: accuracy first, every check.
const costMode = (cfg) => (cfg.cost === 'full' ? 'full' : 'lean');

function gate(keys) {
  if (!keys.length || !keys.every((k) => KEY_RE.test(k))) return { ok: false, reason: 'usage: forge.mjs gate PROJ-123 [PROJ-124 ...]' };
  const cost = costMode(loadConfig(projectDir));
  if (keys.length === 1) return { ...gateOne(keys[0]), cost };
  const results = keys.map((k) => ({ key: k, ...gateOne(k) }));
  const failed = results.filter((r) => !r.ok);
  return failed.length ? { ok: false, reason: failed.map((r) => `${r.key}: ${r.reason}`).join(' | '), results, cost } : { ok: true, results, cost };
}

function gateOne(key) {
  if (!forgeEnabled(projectDir)) return { ok: false, reason: 'Forge is not initialised here (/forge:init).' };
  const v = verifyGo(projectDir, key);
  if (!v.ok) return { ...v, reason: `${v.reason}. Nothing may be implemented until the human types "GO ${key}".` };
  return v;
}

function access(paths) {
  const ctx = { projectDir, cwd: projectDir, policy: loadPolicy(projectDir), config: loadConfig(projectDir) };
  if (!paths.length) return { allowlist: ctx.policy.allow, hardDeny: [...HARD_DENY, ...ctx.policy.decoys], humanOnly: WRITE_DENY };
  return paths.map((p) => ({ path: p, read: classifyPath(ctx, p).decision, write: classifyPath(ctx, p, { write: true }).decision }));
}

function newBrainstorm(key) {
  if (!KEY_RE.test(key ?? '')) throw new Error('usage: forge.mjs new-brainstorm PROJ-123');
  const rel = `brainstorm/${key}.md`;
  if (exists(rel)) return { created: false, path: rel };
  const tpl = fs
    .readFileSync(path.join(TEMPLATES, 'brainstorm.md'), 'utf8')
    .replaceAll('{{KEY}}', key)
    .replaceAll('{{TYPE}}', opt('--type') ?? 'feature')
    .replaceAll('{{TITLE}}', opt('--title') ?? '')
    .replaceAll('{{DATE}}', new Date().toISOString().slice(0, 10));
  fs.mkdirSync(path.join(projectDir, 'brainstorm'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, rel), tpl);
  return { created: true, path: rel };
}

function discoveryEntry(key) {
  const fm = parseFrontmatter(readText(path.join(projectDir, 'brainstorm', `${key}.md`)) ?? '');
  return fs
    .readFileSync(path.join(TEMPLATES, 'discovery-entry.md'), 'utf8')
    .replaceAll('{{KEY}}', key)
    .replaceAll('{{DATE}}', new Date().toISOString().slice(0, 10))
    .replaceAll('{{STATUS}}', fm.status ?? '');
}

function listTickets() {
  const dir = path.join(projectDir, 'backlog');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^[A-Z][A-Z0-9_]+-\d+\.md$/.test(f))
    .map((f) => {
      const fm = parseFrontmatter(readText(path.join(dir, f)));
      return { key: fm.key ?? path.basename(f, '.md'), title: fm.title ?? '', type: fm.type ?? '', status: fm.status ?? 'todo', feature: fm.feature ?? '', priority: fm.priority ?? '', depends_on: fm.depends_on ?? '' };
    })
    .sort((a, b) => Number(a.key.split('-').pop()) - Number(b.key.split('-').pop()));
}

function ticket(sub, restArgs) {
  const cfg = loadConfig(projectDir);
  if (sub === 'list') return listTickets();
  if (sub === 'set') {
    const [key, st] = restArgs;
    if (!['todo', 'in-progress', 'review', 'done'].includes(st)) throw new Error('status must be todo | in-progress | review | done');
    const f = path.join(projectDir, 'backlog', `${key}.md`);
    const text = readText(f);
    if (text == null) throw new Error(`backlog/${key}.md not found`);
    fs.writeFileSync(f, setFrontmatterFields(text, { status: st }));
    return { key, status: st };
  }
  if (sub === 'new') {
    if (cfg.tracker.type !== 'local') throw new Error(`tracker is ${cfg.tracker.type}: create the ticket there (/forge:add-ticket)`);
    const title = opt('--title');
    if (!title) throw new Error('--title is required');
    const prefix = cfg.tracker.prefix;
    const n = Math.max(0, ...listTickets().filter((t) => t.key.startsWith(`${prefix}-`)).map((t) => Number(t.key.split('-').pop()))) + 1;
    const key = `${prefix}-${n}`;
    const text = fs
      .readFileSync(path.join(TEMPLATES, 'ticket.md'), 'utf8')
      .replaceAll('{{KEY}}', key)
      .replaceAll('{{TYPE}}', opt('--type') ?? 'feature')
      .replaceAll('{{TITLE}}', title.replace(/\n/g, ' '))
      .replaceAll('{{FEATURE}}', opt('--feature') ?? '')
      .replaceAll('{{PRIORITY}}', opt('--priority') ?? '')
      .replaceAll('{{DEPENDS}}', opt('--depends') ?? '')
      .replaceAll('{{DATE}}', new Date().toISOString().slice(0, 10));
    fs.mkdirSync(path.join(projectDir, 'backlog'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'backlog', `${key}.md`), text);
    return { created: true, key, path: `backlog/${key}.md` };
  }
  throw new Error('usage: forge.mjs ticket new --title "..." | list | set KEY status');
}

async function red(key) {
  if (!KEY_RE.test(key ?? '')) throw new Error('usage: forge.mjs red PROJ-123');
  const cfg = loadConfig(projectDir);
  // combined branch (feature/APP-1-APP-2-...): tests already signed for another ticket belong to that ticket
  const others = keysFromBranch(currentBranch(projectDir)).filter((k) => k !== key);
  const taken = lockedByRed(projectDir, others);
  const testFiles = Object.fromEntries(Object.entries(workingTestFiles(projectDir, cfg)).filter(([f]) => !taken.has(f)));
  if (!Object.keys(testFiles).length) return { ok: false, reason: `no new or changed test files in the working tree${taken.size ? ' (other than those already signed for another ticket on this branch)' : ''}: write the failing tests for ${key} first` };
  const prod = workingProductionFiles(projectDir, cfg);
  if (prod.length) return { ok: false, reason: `production code already changed (${prod.slice(0, 3).join(', ')}): a red run must come before any code. Move those changes out of the working tree, then rerun.` };
  const { verify } = await import('./verify.mjs');
  const r = await verify({ projectDir, key, only: ['unit'], quiet: true, redRun: true });
  if (!r.ranUnit) return { ok: false, reason: 'no unit test runner found (see verify.sh / verify.commands)', detail: r.steps?.map((s) => `${s.gate}: ${s.result}`) };
  if (r.unitExit === 0) return { ok: false, reason: 'the tests PASS: a red run must fail. New tests that pass before the code exists test nothing; rewrite them.' };
  const loadErr = loadErrorIn(r.unitOutput, projectDir);
  if (loadErr) return { ok: false, reason: `the tests did not run (${loadErr}): fix syntax, install missing dependencies or fix the runner config so the tests fail on assertions or on the not-yet-written project module.`, outputTail: r.unitOutput.split('\n').slice(-20).join('\n') };
  writeRedEvidence(projectDir, key, { exit: r.unitExit, output: r.unitOutput, testFiles });
  return { ok: true, evidence: redFile(key), testFiles: Object.keys(testFiles), next: 'write the production code (no commit yet; these tests are now locked)', outputTail: r.unitOutput.split('\n').slice(-15).join('\n') };
}

function readiness() {
  const f = path.join(projectDir, 'ops/readiness.md');
  const text = readText(f);
  if (text == null) return { ok: false, reason: 'ops/readiness.md missing: run /forge:ops (it copies the checklist)' };
  const items = [...text.matchAll(/^\s*-\s*\[( |x|X|n\/a|N\/A)\]\s*(\*\*required\*\*\s*)?(.+)$/gm)].map((m) => ({ done: m[1] !== ' ', required: !!m[2], text: m[3].trim() }));
  const open = items.filter((i) => i.required && !i.done);
  return { ok: open.length === 0, required: items.filter((i) => i.required).length, open: open.map((i) => i.text), optionalOpen: items.filter((i) => !i.required && !i.done).length };
}

let out;
let code = 0;
try {
  switch (cmd) {
    case 'status':
      out = status();
      break;
    case 'gate':
      out = gate(rest);
      code = out.ok ? 0 : 1;
      break;
    case 'access':
      out = access(rest[0] === 'check' ? rest.slice(1) : []);
      break;
    case 'new-brainstorm':
      out = newBrainstorm(rest[0]);
      break;
    case 'discovery-entry':
      out = discoveryEntry(rest[0]);
      break;
    case 'red':
      out = await red(rest[0]);
      code = out.ok ? 0 : 1;
      break;
    case 'ticket':
      out = ticket(rest[0], rest.slice(1));
      break;
    case 'readiness':
      out = readiness();
      code = out.ok ? 0 : 1;
      break;
    default:
      out = 'usage: forge.mjs status|gate KEY [KEY...]|access [check <path>...]|new-brainstorm KEY|discovery-entry KEY|red KEY|ticket new|list|set|readiness [--project dir] [--json]';
      code = 2;
  }
} catch (e) {
  out = { error: e.message };
  code = 2;
}
if (typeof out === 'string') console.log(out);
else console.log(json || typeof out !== 'object' ? JSON.stringify(out) : JSON.stringify(out, null, 2));
process.exit(code);
