#!/usr/bin/env node
// Enable Forge in a project. Creates only what is missing; never overwrites
// existing files (so it cannot be used to reset the allowlist or GO records).
//
//   node init-project.mjs [--project <dir>] [--tracker local|github|jira] [--prefix APP] [--jira-project KEY] [--cost lean|full] [--model-brainstorm|--model-implement|--model-test inherit|opus|sonnet|haiku|fable]
//     [--effort-brainstorm|--effort-implement|--effort-test inherit|low|medium|high|xhigh|max] [--quiet]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseModel, parseEffort, EFFORTS } from '../hooks/core/common.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TPL = path.join(HERE, '..', 'templates', 'project');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const quiet = args.includes('--quiet');
const projectDir = path.resolve(opt('--project', process.env.CLAUDE_PROJECT_DIR || process.cwd()));
const jiraProject = opt('--jira-project', '');
const tracker = opt('--tracker', jiraProject ? 'jira' : 'local');
const prefix = opt('--prefix', '');
const log = (...m) => !quiet && console.log(...m);
const done = [];
const kept = [];

function create(rel, content) {
  const f = path.join(projectDir, rel);
  if (fs.existsSync(f)) {
    kept.push(rel);
    return;
  }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
  done.push(rel);
}

function appendLines(rel, lines, header) {
  const f = path.join(projectDir, rel);
  const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  const missing = lines.filter((l) => l && !cur.split(/\r?\n/).includes(l));
  if (!missing.length) return;
  const sep = cur && !cur.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(f, `${cur}${sep}${header ? `${header}\n` : ''}${missing.join('\n')}\n`);
  done.push(`${rel} (+${missing.length} lines)`);
}

if (!spawnSync('git', ['-C', projectDir, 'rev-parse', '--git-dir']).stdout?.length) {
  console.error(`${projectDir} is not a git repository. Run "git init" first.`);
  process.exit(2);
}

const tpl = (f) => fs.readFileSync(path.join(TPL, f), 'utf8');

// 1. Forge control files (human-owned after creation)
const config = JSON.parse(tpl('config.json'));
if (jiraProject) config.jira.projectKey = jiraProject;
if (!['local', 'github', 'jira'].includes(tracker)) {
  console.error(`--tracker must be local, github or jira (got ${tracker})`);
  process.exit(2);
}
config.tracker.type = tracker;
const cost = opt('--cost', 'lean');
if (!['lean', 'full'].includes(cost)) {
  console.error(`--cost must be lean or full (got ${cost})`);
  process.exit(2);
}
config.cost = cost;
const worktree = opt('--worktree', 'on');
if (!['on', 'off'].includes(worktree)) {
  console.error(`--worktree must be on or off (got ${worktree})`);
  process.exit(2);
}
config.worktree = worktree === 'on';
config.models = {};
for (const stage of ['brainstorm', 'implement', 'test']) {
  const m = opt(`--model-${stage}`, 'inherit');
  const p = parseModel(m);
  if (!p) {
    console.error(`--model-${stage} must be inherit, opus, sonnet, haiku or fable, optionally with a version such as opus-5.5 (got ${m})`);
    process.exit(2);
  }
  if (p.warning) console.error(`warning: --model-${stage}: ${p.warning}`);
  config.models[stage] = m.trim().toLowerCase();
}
config.effort = {};
for (const stage of ['brainstorm', 'implement', 'test']) {
  const e = parseEffort(opt(`--effort-${stage}`, 'inherit'));
  if (!e) {
    console.error(`--effort-${stage} must be inherit, ${EFFORTS.join(', ')} (got ${opt(`--effort-${stage}`)})`);
    process.exit(2);
  }
  config.effort[stage] = e;
}
if (prefix && !/^[A-Z][A-Z0-9_]+$/.test(prefix.toUpperCase())) {
  console.error('--prefix must be 2+ letters/digits starting with a letter, e.g. APP');
  process.exit(2);
}
if (prefix) config.tracker.prefix = prefix.toUpperCase();
else if (tracker === 'jira' && jiraProject) config.tracker.prefix = jiraProject.toUpperCase();
else if (tracker === 'github') config.tracker.prefix = 'GH';
// base branch: origin's default, else the current branch if it is main / master, else main
const base = spawnSync('git', ['-C', projectDir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { encoding: 'utf8' }).stdout?.trim();
const cur = spawnSync('git', ['-C', projectDir, 'symbolic-ref', '--short', 'HEAD'], { encoding: 'utf8' }).stdout?.trim(); // works before the first commit too
if (base) config.baseBranch = base.replace(/^origin\//, '');
else if (['main', 'master', 'trunk', 'develop'].includes(cur)) config.baseBranch = cur;
create('.forge/config.json', `${JSON.stringify(config, null, 2)}\n`);
create('.forge/allowed-paths', tpl('allowed-paths'));
create('.forge/decoys', tpl('decoys'));
create('verify.sh', tpl('verify.sh'));
if (done.includes('verify.sh')) fs.chmodSync(path.join(projectDir, 'verify.sh'), 0o755);

// Self-contained copy of the verifier (needs only node), committed so CI works without Forge or Claude.
const PLUGIN_ROOT = path.resolve(HERE, '..');
const BUNDLE = ['scripts/verify.mjs', 'scripts/gates.mjs', 'scripts/lib/security.mjs', 'scripts/lib/licences.mjs', 'hooks/core/common.mjs', 'hooks/core/glob.mjs'];
const refreshVerify = process.argv.includes('--refresh-verify');
if (refreshVerify || !fs.existsSync(path.join(projectDir, '.forge/verify/VERSION'))) {
  for (const rel of BUNDLE) {
    const dest = path.join(projectDir, '.forge/verify', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(PLUGIN_ROOT, rel), dest);
  }
  const version = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, '.claude-plugin/plugin.json'), 'utf8')).version;
  fs.writeFileSync(path.join(projectDir, '.forge/verify/VERSION'), `${version}\n`);
  done.push('.forge/verify/');
} else kept.push('.forge/verify/');
create('.github/workflows/forge-verify.yml', tpl('forge-verify.yml'));
if (refreshVerify) {
  // replace an old verify.sh that does not know about the bundle
  const vs = path.join(projectDir, 'verify.sh');
  if (fs.existsSync(vs) && !fs.readFileSync(vs, 'utf8').includes('.forge/verify/scripts/verify.mjs')) {
    fs.writeFileSync(vs, tpl('verify.sh'));
    fs.chmodSync(vs, 0o755);
    done.push('verify.sh (updated)');
  }
}

// 2. Record files
create('discovery.md', tpl('discovery.md'));
create('brainstorm/.gitkeep', '');
create('backlog/.gitkeep', '');

// 3. Git plumbing
appendLines('.gitattributes', tpl('gitattributes').trim().split('\n'), '# forge: append-only ledgers merge cleanly');
appendLines('.gitignore', ['.forge/watch/', '.forge/reports/', '.forge/worktrees/', 'test-results/', 'playwright-report/', 'reports/', 'coverage/', 'mutants/', '.stryker-tmp/'], '# forge');
appendLines('.gitignore', ['gtm/reels/**/video/', 'gtm/reels/**/out/'], '# forge: reels stay local');

// 4. Claude Code hard-deny rules (merged into project settings)
const settingsFile = path.join(projectDir, '.claude', 'settings.json');
let settings = {};
if (fs.existsSync(settingsFile)) {
  try {
    settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  } catch {
    console.error('.claude/settings.json is not valid JSON; fix it and re-run.');
    process.exit(2);
  }
}
const deny = JSON.parse(tpl('settings-deny.json')).permissions.deny;
settings.permissions ??= {};
settings.permissions.deny ??= [];
const before = settings.permissions.deny.length;
for (const r of deny) if (!settings.permissions.deny.includes(r)) settings.permissions.deny.push(r);

// Teammates who open this project get prompted to install Forge from its GitHub repo.
const forgeRepoRoot = path.resolve(HERE, '..', '..', '..');
const origin = spawnSync('git', ['-C', forgeRepoRoot, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).stdout?.trim();
const gh = origin?.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/);
if (gh) {
  settings.extraKnownMarketplaces ??= {};
  settings.extraKnownMarketplaces.forge ??= { source: { source: 'github', repo: gh[1] } };
  settings.enabledPlugins ??= {};
  settings.enabledPlugins['forge@forge'] ??= true;
}
const changed = settings.permissions.deny.length !== before || gh;
if (changed || !fs.existsSync(settingsFile)) {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);
  done.push('.claude/settings.json (deny rules' + (gh ? ', forge marketplace' : '') + ')');
}

log('Forge initialised in', projectDir);
if (done.length) log('  created/updated:', done.join(', '));
if (kept.length) log('  kept existing:  ', kept.join(', '));
log('Next: review .forge/allowed-paths and .forge/config.json, commit them on a branch, then run /forge:doctor.');
