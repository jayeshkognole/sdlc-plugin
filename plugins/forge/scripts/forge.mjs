#!/usr/bin/env node
// Forge state CLI used by the skills.
//   forge.mjs status [--json]          where is this project in the lifecycle?
//   forge.mjs gate KEY                 stage-0 check for /forge:go (exit 1 if not GO'd)
//   forge.mjs access [check <path>...] show the allowlist, or check paths
//   forge.mjs new-brainstorm KEY [--type feature|bug] [--title "..."]
//   forge.mjs discovery-entry KEY         print a discovery.md block skeleton for KEY
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forgeEnabled, loadPolicy, loadConfig, readText, parseFrontmatter, currentBranch, git, HARD_DENY, WRITE_DENY } from '../hooks/core/common.mjs';
import { verifyGo, KEY_RE, readGoLog } from '../hooks/core/confirm.mjs';
import { classifyPath } from '../hooks/core/path-allowlist.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES = path.join(HERE, '..', 'templates');
const args = process.argv.slice(2);
const pi = args.indexOf('--project');
const projectDir = path.resolve(pi >= 0 ? args[pi + 1] : process.env.CLAUDE_PROJECT_DIR || process.cwd());
const json = args.includes('--json');
const positional = args.filter((a, i) => !a.startsWith('--') && !['--project', '--type', '--title'].includes(args[i - 1]));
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
  const hasCode = ['package.json', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle', 'requirements.txt'].some(exists);
  const s = {
    projectDir,
    forgeEnabled: forgeEnabled(projectDir),
    branch: currentBranch(projectDir),
    dirtyFiles: dirty ? dirty.split('\n').length : 0,
    newApp: {
      spec: exists('spec.md') ? spec.spec_status ?? 'draft' : 'missing',
      mockup: exists('mockups/ux.html') ? spec.mockup_status ?? 'draft' : 'missing',
      schema: exists('db/schema.md') ? spec.schema_status ?? 'draft' : 'missing',
      scaffold: hasCode ? 'present' : 'missing',
    },
    tickets,
    watchdog: readText(path.join(projectDir, '.forge/watch/state.json')) ? JSON.parse(readText(path.join(projectDir, '.forge/watch/state.json'))) : null,
    lastGo: readGoLog(projectDir).slice(-1)[0] ?? null,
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
  if (n.spec === 'missing' && n.scaffold === 'missing') return 'New app: start with /forge:spec.';
  if (n.spec === 'draft') return 'Finish /forge:spec; the human approves with "APPROVE SPEC".';
  if (n.spec === 'approved' && n.mockup !== 'approved') return n.mockup === 'missing' ? 'Next: /forge:mockup.' : 'Iterate on the mockup; the human approves with "APPROVE MOCKUP".';
  if (n.mockup === 'approved' && n.schema !== 'approved') return n.schema === 'missing' ? 'Next: /forge:db.' : 'Review db/schema.md; the human approves with "APPROVE SCHEMA".';
  if (n.schema === 'approved' && n.scaffold === 'missing') return 'Next: /forge:scaffold.';
  return 'Pick a Jira ticket: /forge:brainstorm KEY. After a merge: append a discovery update (/forge:go Stage 8) and /forge:launch.';
}

function gate(key) {
  if (!KEY_RE.test(key ?? '')) return { ok: false, reason: 'usage: forge.mjs gate PROJ-123' };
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

let out;
let code = 0;
try {
  switch (cmd) {
    case 'status':
      out = status();
      break;
    case 'gate':
      out = gate(rest[0]);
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
    default:
      out = 'usage: forge.mjs status|gate KEY|access [check <path>...]|new-brainstorm KEY|discovery-entry KEY [--project dir] [--json]';
      code = 2;
  }
} catch (e) {
  out = { error: e.message };
  code = 2;
}
if (typeof out === 'string') console.log(out);
else console.log(json || typeof out !== 'object' ? JSON.stringify(out) : JSON.stringify(out, null, 2));
process.exit(code);
