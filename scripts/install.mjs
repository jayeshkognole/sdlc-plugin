#!/usr/bin/env node
// Install Forge from this cloned repo into Claude Code.
//
//   node scripts/install.mjs                         # core profile, user scope
//   node scripts/install.mjs --profile core,design   # more profiles (or --profile all)
//   node scripts/install.mjs --scope project         # install for the current project only
//   node scripts/install.mjs --with-tools            # also install agent-browser CLI + Playwright chromium
//   node scripts/install.mjs --dry-run               # print what would happen
//   node scripts/install.mjs --uninstall
//
// Steps: check prerequisites -> validate the marketplace -> `claude plugin marketplace add <this repo>`
// -> `claude plugin install <plugin>@forge` for forge + the vendored plugins of the chosen profiles.
// If the claude CLI cannot be found it prints the equivalent /plugin commands to paste into Claude Code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const dryRun = args.includes('--dry-run');
const scope = opt('--scope', 'user');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor/vendor.json'), 'utf8'));
const allProfiles = Object.keys(manifest.profiles);
let profiles = opt('--profile', 'core').split(',').map((s) => s.trim()).filter(Boolean);
if (profiles.includes('all')) profiles = allProfiles;
if (!profiles.includes('core')) profiles.unshift('core');
const unknown = profiles.filter((p) => !allProfiles.includes(p));
if (unknown.length) die(`unknown profile(s): ${unknown.join(', ')}. Available: ${allProfiles.join(', ')}, all`);
if (!['user', 'project', 'local'].includes(scope)) die('--scope must be user, project or local');

function die(m) {
  console.error(`x ${m}`);
  process.exit(1);
}
const say = (m) => console.log(m);
const run = (cmd, a, o = {}) => {
  if (dryRun && !o.readOnly) {
    say(`  [dry-run] ${cmd} ${a.join(' ')}`);
    return { ok: true, out: '' };
  }
  const r = spawnSync(cmd, a, { encoding: 'utf8', timeout: o.timeout ?? 180000, stdio: o.inherit ? 'inherit' : 'pipe' });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), missing: r.error?.code === 'ENOENT' };
};

// 1. prerequisites
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 20)) die(`Node ${process.versions.node} found; Forge needs Node >= 22.20 (nvm install 22)`);
if (!run('git', ['--version'], { readOnly: true }).ok) die('git is required');
say(`Forge installer - repo ${ROOT}`);
say(`  profiles: ${profiles.join(', ')}   scope: ${scope}${dryRun ? '   (dry run)' : ''}`);

// 2. what to install
const wanted = [{ name: 'forge', vendor: null }];
const notVendored = [];
for (const v of manifest.vendors) {
  for (const p of v.plugins) {
    if (!profiles.includes(p.profile)) continue;
    if (fs.existsSync(path.join(ROOT, 'vendor', v.name, p.source))) wanted.push({ name: p.name, vendor: v.name });
    else notVendored.push(`${p.name} (${v.name})`);
  }
}
if (notVendored.length) {
  say(`  ! not vendored in this checkout yet, skipped: ${notVendored.join(', ')}`);
  say('    (maintainer: run `node scripts/sync-vendor.mjs` and commit vendor/)');
}
// regenerate marketplace.json so it matches what is on disk
if (!dryRun) spawnSync('node', [path.join(ROOT, 'scripts/build-marketplace.mjs')], { stdio: 'inherit' });

// 3. locate the claude CLI (PATH, native installer, or the binary bundled with the IDE extension)
function findClaude() {
  const w = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
  if (w.status === 0 && w.stdout.trim()) return w.stdout.trim().split(/\r?\n/)[0];
  const home = os.homedir();
  const cands = [path.join(home, '.claude/local/claude'), path.join(home, '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  for (const extRoot of ['.vscode/extensions', '.vscode-insiders/extensions', '.cursor/extensions', '.windsurf/extensions']) {
    const dir = path.join(home, extRoot);
    if (!fs.existsSync(dir)) continue;
    const exts = fs
      .readdirSync(dir)
      .filter((d) => d.startsWith('anthropic.claude-code-'))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const e of exts) cands.push(path.join(dir, e, 'resources/native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude'));
  }
  return cands.find((c) => fs.existsSync(c)) ?? null;
}
const claude = process.env.CLAUDE_BIN || findClaude();

if (!claude) {
  say('\nCould not find the claude CLI. Paste these into Claude Code instead:\n');
  say(`  /plugin marketplace add ${ROOT}`);
  for (const w of wanted) say(`  /plugin install ${w.name}@forge`);
  say('\nThen restart Claude Code and run /forge:doctor.');
  process.exit(0);
}
say(`  claude CLI: ${claude}`);

// uninstall
if (args.includes('--uninstall')) {
  const list = run(claude, ['plugin', 'list', '--json'], { readOnly: true });
  const ids = list.ok ? JSON.parse(list.out).map((p) => p.id).filter((id) => id.endsWith('@forge')) : wanted.map((w) => `${w.name}@forge`);
  for (const id of ids) say(`  ${run(claude, ['plugin', 'uninstall', id]).ok ? 'removed' : 'skip   '} ${id}`);
  run(claude, ['plugin', 'marketplace', 'remove', 'forge']);
  say('Forge uninstalled. Restart Claude Code.');
  process.exit(0);
}

// 4. validate
const val = run(claude, ['plugin', 'validate', ROOT], { readOnly: true });
if (!val.ok) die(`marketplace validation failed:\n${val.out}`);
say('  marketplace valid');

// 5. register marketplace (re-adding an existing one is refreshed instead)
const mlist = run(claude, ['plugin', 'marketplace', 'list', '--json'], { readOnly: true });
const known = mlist.ok && /"forge"/.test(mlist.out);
const madd = known ? run(claude, ['plugin', 'marketplace', 'update', 'forge']) : run(claude, ['plugin', 'marketplace', 'add', ROOT, '--scope', scope]);
if (!madd.ok) die(`could not ${known ? 'update' : 'add'} the marketplace:\n${madd.out}`);
say(`  marketplace "forge" ${known ? 'updated' : 'added'}`);

// 6. install plugins, skipping ones already installed from another marketplace (avoids duplicate skills)
const plist = run(claude, ['plugin', 'list', '--json'], { readOnly: true });
const installed = plist.ok && plist.out.startsWith('[') ? JSON.parse(plist.out).map((p) => p.id) : [];
let failures = 0;
for (const w of wanted) {
  const id = `${w.name}@forge`;
  const elsewhere = installed.find((i) => i.startsWith(`${w.name}@`) && i !== id);
  if (elsewhere) {
    say(`  skip    ${id} (already installed as ${elsewhere})`);
    continue;
  }
  const r = installed.includes(id) ? run(claude, ['plugin', 'update', id]) : run(claude, ['plugin', 'install', id, '--scope', scope]);
  if (r.ok) say(`  ${installed.includes(id) ? 'updated' : 'installed'} ${id}`);
  else {
    failures++;
    say(`  FAILED  ${id}: ${r.out.split('\n').slice(-3).join(' ')}`);
  }
}

// 7. optional tools
if (args.includes('--with-tools')) {
  say('\nInstalling tools...');
  if (!run('agent-browser', ['--version'], { readOnly: true }).ok) {
    run('npm', ['i', '-g', 'agent-browser'], { inherit: true });
    run('agent-browser', ['install'], { inherit: true });
  }
  run('npx', ['-y', 'playwright', 'install', 'chromium'], { inherit: true });
}

say(`\n${failures ? `${failures} plugin(s) failed to install (see above).` : 'Done.'}`);
say('Next:');
say('  1. Restart Claude Code so the plugins and hooks load.');
say('  2. In your project: /forge:init  then  /forge:doctor');
say('  3. Start: /forge  (router), /forge:spec for a new app, /forge:brainstorm PROJ-123 for a ticket.');
if (!args.includes('--with-tools')) say('  Tools: re-run with --with-tools to install the agent-browser CLI and Playwright chromium.');
process.exit(failures ? 1 : 0);
