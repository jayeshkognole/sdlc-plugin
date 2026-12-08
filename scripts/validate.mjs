#!/usr/bin/env node
// Offline + CLI validation: marketplace/THIRD_PARTY up to date, every vendored dir pinned, every plugin source
// exists, every hook script exists, then `claude plugin validate` on the marketplace and the forge plugin.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildMarketplace, buildThirdParty } from './build-marketplace.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warns = [];
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));

// 1. generated files match what is on disk
const { marketplace } = buildMarketplace();
const diskMp = readJson('.claude-plugin/marketplace.json');
if (JSON.stringify(diskMp) !== JSON.stringify(marketplace)) errors.push('.claude-plugin/marketplace.json is stale: run `node scripts/build-marketplace.mjs`');
const tp = path.join(ROOT, 'THIRD_PARTY.md');
if (!fs.existsSync(tp) || fs.readFileSync(tp, 'utf8') !== buildThirdParty()) errors.push('THIRD_PARTY.md is stale: run `node scripts/build-marketplace.mjs`');

// 2. every marketplace plugin source exists; vendored ones are pinned
const lock = readJson('vendor/vendor.lock.json');
for (const p of diskMp.plugins) {
  const src = typeof p.source === 'string' ? p.source : null;
  if (src && !fs.existsSync(path.join(ROOT, src))) errors.push(`plugin ${p.name}: source ${src} missing`);
  if (src?.startsWith('./vendor/')) {
    const vendor = src.split('/')[2];
    if (!lock[vendor]?.commit) errors.push(`plugin ${p.name}: vendor ${vendor} has no pinned commit in vendor.lock.json`);
  }
}

// 3. hook scripts referenced by hooks.json exist
const hooks = readJson('plugins/forge/hooks/hooks.json');
for (const groups of Object.values(hooks.hooks ?? {}))
  for (const g of groups)
    for (const h of g.hooks ?? []) {
      const m = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/.exec(h.command ?? '');
      if (m && !fs.existsSync(path.join(ROOT, 'plugins/forge', m[1]))) errors.push(`hook script missing: ${m[1]}`);
    }

// 4. every skill has SKILL.md with name + description (case-sensitive filename)
const skillsDir = path.join(ROOT, 'plugins/forge/skills');
for (const d of fs.readdirSync(skillsDir)) {
  const f = path.join(skillsDir, d, 'SKILL.md');
  if (!fs.existsSync(f)) { errors.push(`skill ${d}: SKILL.md missing`); continue; }
  const head = fs.readFileSync(f, 'utf8').split('---')[1] ?? '';
  if (!/^name:\s*\S/m.test(head) || !/^description:\s*\S/m.test(head)) errors.push(`skill ${d}: frontmatter needs name and description`);
}
if (!fs.existsSync(path.join(ROOT, 'LICENSE'))) warns.push('no LICENSE file at the repo root');

// 5. claude plugin validate (skipped with a warning if the CLI cannot be found)
function findClaude() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const w = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
  if (w.status === 0 && w.stdout.trim()) return w.stdout.trim().split(/\r?\n/)[0];
  const home = os.homedir();
  const cands = [path.join(home, '.claude/local/claude'), path.join(home, '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  for (const extRoot of ['.vscode/extensions', '.vscode-insiders/extensions', '.cursor/extensions', '.windsurf/extensions']) {
    const dir = path.join(home, extRoot);
    if (!fs.existsSync(dir)) continue;
    for (const e of fs.readdirSync(dir).filter((x) => x.startsWith('anthropic.claude-code-')).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })))
      cands.push(path.join(dir, e, 'resources/native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude'));
  }
  return cands.find((c) => fs.existsSync(c)) ?? null;
}
const claude = findClaude();
if (!claude) warns.push('claude CLI not found: skipped `claude plugin validate`');
else
  for (const target of ['.', 'plugins/forge']) {
    const r = spawnSync(claude, ['plugin', 'validate', target], { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) errors.push(`claude plugin validate ${target} failed:\n${(r.stdout + r.stderr).trim()}`);
  }

for (const w of warns) console.log(`WARN  ${w}`);
for (const e of errors) console.log(`FAIL  ${e}`);
console.log(errors.length ? `\n${errors.length} problem(s)` : 'OK: marketplace, pins, hooks, skills and plugin validation pass');
process.exit(errors.length ? 1 : 0);
