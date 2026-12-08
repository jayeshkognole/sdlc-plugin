#!/usr/bin/env node
// /forge:scaffold helper: pick, verify and copy a pinned production boilerplate into the project.
//   scaffold.mjs list [--stack react,python,...] [--json]     rank templates by stack overlap
//   scaffold.mjs check <id> [...]                               live check: licence, activity, stars, archived
//   scaffold.mjs fetch <id> [--into <dir>] [--name <slug>]      clone at the pinned SHA and copy into the project
//   scaffold.mjs baseline [--key scaffold]                      run the template's own checks before any cleanup
//   scaffold.mjs allowlist                                      lines to add to .forge/allowed-paths for the copied files
// Never copies .git, AI-agent folders (.claude, .cursor, ...) or .env files from a template.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadPolicy, loadConfig } from '../hooks/core/common.mjs';
import { classifyPath } from '../hooks/core/path-allowlist.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATES_FILE = path.join(HERE, '..', 'templates', 'templates.json');
const STATE = '.forge/scaffold.json';

export function loadTemplates(file = TEMPLATES_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Rank templates by overlap with the wanted stack words. */
export function rankTemplates(catalog, stack = []) {
  const want = stack.map((s) => s.trim().toLowerCase()).filter(Boolean);
  return catalog.templates
    .map((t) => ({ ...t, score: want.filter((w) => t.stack.includes(w)).length, missing: want.filter((w) => !t.stack.includes(w)) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** Evaluate GitHub repo metadata against the catalogue policy. */
export function evaluateRepo(meta, t, defaults, now = Date.now()) {
  const problems = [];
  const licence = t.licence_override ?? meta.license?.spdx_id;
  if (!defaults.allowed_licences.includes(licence)) problems.push(`licence ${licence ?? 'none'} not in allowed_licences`);
  const days = Math.floor((now - Date.parse(meta.pushed_at)) / 86400000);
  if (!(days <= defaults.max_days_since_commit)) problems.push(`last push ${days} days ago (max ${defaults.max_days_since_commit})`);
  if (!(meta.stargazers_count >= defaults.min_stars)) problems.push(`${meta.stargazers_count} stars (min ${defaults.min_stars})`);
  if (meta.archived) problems.push('repository is archived');
  return { ok: problems.length === 0, licence, stars: meta.stargazers_count, daysSincePush: days, problems };
}

async function githubMeta(repo) {
  const headers = { 'User-Agent': 'forge-scaffold', Accept: 'application/vnd.github+json' };
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`https://api.github.com/repos/${repo}`, { headers });
  if (!r.ok) throw new Error(`GitHub API ${r.status}${r.status === 403 ? ' (rate limit: set GH_TOKEN)' : ''}`);
  return r.json();
}

function sh(cwd, cmd, args) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), missing: r.error?.code === 'ENOENT' };
}

/** Copy src into dest. Existing files are never overwritten; .gitignore lines are merged. */
export function copyTemplate(src, dest, neverCopy, { conflictsDir }) {
  const copied = [];
  const conflicts = [];
  const skipped = [];
  const walk = (rel) => {
    const from = path.join(src, rel);
    const st = fs.lstatSync(from);
    const base = path.basename(rel);
    if (rel && neverCopy.includes(base)) {
      skipped.push(rel);
      return;
    }
    if (st.isSymbolicLink()) {
      skipped.push(`${rel} (symlink)`);
      return;
    }
    if (st.isDirectory()) {
      for (const e of fs.readdirSync(from).sort()) walk(rel ? path.join(rel, e) : e);
      return;
    }
    const to = path.join(dest, rel);
    const relOut = rel.split(path.sep).join('/');
    if (fs.existsSync(to)) {
      if (base === '.gitignore') {
        const cur = fs.readFileSync(to, 'utf8');
        const add = fs.readFileSync(from, 'utf8').split(/\r?\n/).filter((l) => l && !cur.split(/\r?\n/).includes(l));
        if (add.length) fs.appendFileSync(to, `${cur.endsWith('\n') ? '' : '\n'}# from boilerplate\n${add.join('\n')}\n`);
        return;
      }
      const keep = path.join(conflictsDir, rel);
      fs.mkdirSync(path.dirname(keep), { recursive: true });
      fs.copyFileSync(from, keep);
      conflicts.push(relOut);
      return;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    fs.chmodSync(to, st.mode & 0o777);
    copied.push(relOut);
  };
  walk('');
  return { copied, conflicts, skipped };
}

/** Top-level allowlist lines covering the copied files that the allowlist does not cover yet. */
export function allowlistSuggestions(projectDir, files) {
  const ctx = { projectDir, cwd: projectDir, policy: loadPolicy(projectDir), config: loadConfig(projectDir) };
  const lines = new Set();
  for (const f of files) {
    if (classifyPath(ctx, f, { write: true }).decision !== 'ask') continue; // allowed already, or hard-denied (secrets)
    const parts = f.split('/');
    lines.add(parts.length > 1 ? `${parts[0]}/**` : parts[0]);
  }
  return [...lines].sort();
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : d;
  };
  const projectDir = path.resolve(opt('--project', process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  const positional = args.filter((a, i) => !a.startsWith('--') && !['--project', '--stack', '--into', '--name', '--key'].includes(args[i - 1]));
  const [cmd, ...rest] = positional;
  const catalog = loadTemplates();
  const byId = (id) => catalog.templates.find((t) => t.id === id) ?? (() => {
    throw new Error(`unknown template "${id}". Known: ${catalog.templates.map((t) => t.id).join(', ')}`);
  })();
  const out = (o) => console.log(typeof o === 'string' ? o : JSON.stringify(o, null, 2));

  if (cmd === 'list') {
    const ranked = rankTemplates(catalog, (opt('--stack') ?? '').split(','));
    if (args.includes('--json')) return out(ranked);
    for (const t of ranked) out(`${t.id.padEnd(24)} score ${t.score}  ${t.repo}@${t.ref}\n  ${t.includes.join(', ')}\n  ${t.notes}${t.missing.length ? `\n  lacks: ${t.missing.join(', ')}` : ''}`);
    return;
  }
  if (cmd === 'check') {
    let bad = 0;
    for (const id of rest.length ? rest : catalog.templates.map((t) => t.id)) {
      const t = byId(id);
      try {
        const r = evaluateRepo(await githubMeta(t.repo), t, catalog.defaults);
        if (!r.ok) bad++;
        out(`${r.ok ? 'PASS' : 'FAIL'} ${id} (${t.repo}): ${r.licence}, ${r.stars} stars, pushed ${r.daysSincePush}d ago${r.problems.length ? ` - ${r.problems.join('; ')}` : ''}`);
      } catch (e) {
        bad++;
        out(`UNVERIFIED ${id} (${t.repo}): ${e.message}`);
      }
    }
    process.exit(bad ? 1 : 0);
  }
  if (cmd === 'fetch') {
    const t = byId(rest[0]);
    const into = path.resolve(projectDir, opt('--into', '.'));
    const name = opt('--name', path.basename(projectDir)).toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-scaffold-'));
    try {
      let src;
      if (t.kind === 'cookiecutter') {
        const ccArgs = [`https://github.com/${t.repo}`, '--checkout', t.sha, '--no-input', '-o', tmp, `project_slug=${name}`, `project_name=${name}`];
        let r = sh(tmp, 'uvx', ['cookiecutter', ...ccArgs]);
        if (r.missing) r = sh(tmp, 'cookiecutter', ccArgs);
        if (!r.ok) throw new Error(`cookiecutter failed: ${r.missing ? 'install uv or cookiecutter' : r.out.split('\n').slice(-5).join(' ')}`);
        src = path.join(tmp, fs.readdirSync(tmp).find((d) => fs.statSync(path.join(tmp, d)).isDirectory()));
      } else {
        const repo = path.join(tmp, 'repo');
        for (const a of [['init', '-q', repo], ['-C', repo, 'remote', 'add', 'origin', `https://github.com/${t.repo}.git`], ['-C', repo, 'fetch', '-q', '--depth', '1', 'origin', t.sha], ['-C', repo, 'checkout', '-q', 'FETCH_HEAD']]) {
          const r = sh(tmp, 'git', a);
          if (!r.ok) throw new Error(`git ${a.slice(-3).join(' ')} failed: ${r.out}`);
        }
        const head = sh(repo, 'git', ['rev-parse', 'HEAD']).out;
        if (head !== t.sha) throw new Error(`checked out ${head}, expected pinned ${t.sha}`);
        src = t.path ? path.join(repo, t.path) : repo;
        if (!fs.existsSync(src)) throw new Error(`${t.path} not found in ${t.repo}@${t.sha}`);
      }
      const licenceFile = ['LICENSE', 'LICENSE.md', 'LICENCE', 'LICENSE.txt'].map((f) => path.join(src, f)).find((f) => fs.existsSync(f)) ?? ['LICENSE', 'LICENSE.md'].map((f) => path.join(tmp, 'repo', f)).find((f) => fs.existsSync(f));
      const never = [...catalog.never_copy, 'LICENSE', 'LICENSE.md', 'LICENCE', 'LICENSE.txt'];
      const conflictsDir = path.join(projectDir, '.forge/scaffold/conflicts');
      const res = copyTemplate(src, into, never, { conflictsDir });
      // keep the boilerplate's licence notice without making it the product's licence
      if (licenceFile) {
        const dst = path.join(projectDir, 'THIRD_PARTY_NOTICES', `${t.id}-LICENSE`);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(licenceFile, dst);
      }
      const rel = (f) => path.relative(projectDir, path.join(into, f)).split(path.sep).join('/');
      const state = {
        id: t.id,
        repo: t.repo,
        ref: t.ref,
        sha: t.sha,
        path: t.path ?? null,
        into: path.relative(projectDir, into) || '.',
        at: new Date().toISOString(),
        copied: res.copied.length,
        conflicts: res.conflicts.map(rel),
        skipped: res.skipped,
        licenceNotice: licenceFile ? `THIRD_PARTY_NOTICES/${t.id}-LICENSE` : null,
        baseline: null,
      };
      fs.mkdirSync(path.join(projectDir, '.forge'), { recursive: true });
      fs.writeFileSync(path.join(projectDir, STATE), `${JSON.stringify(state, null, 2)}\n`);
      const allow = allowlistSuggestions(projectDir, res.copied.map(rel));
      out({ ...state, allowlistToAdd: allow, conflictsSavedIn: res.conflicts.length ? '.forge/scaffold/conflicts/' : null, requires: t.requires ?? [] });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    return;
  }
  if (cmd === 'baseline') {
    const statePath = path.join(projectDir, STATE);
    if (!fs.existsSync(statePath)) throw new Error('no .forge/scaffold.json: run scaffold.mjs fetch first');
    const { verify } = await import('./verify.mjs');
    const r = await verify({ projectDir, key: opt('--key', 'scaffold'), only: ['format', 'lint', 'typecheck', 'build', 'unit'], quiet: true });
    const rows = r.gates.filter((g) => !g.gate.startsWith('Coverage') && !g.gate.startsWith('Mutation'));
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    state.baseline = { at: new Date().toISOString(), ok: rows.every((g) => g.pass), results: rows.map((g) => ({ gate: g.gate, pass: g.pass, result: g.result })) };
    fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
    for (const g of rows) out(`${g.pass ? 'PASS' : 'FAIL'} ${g.gate}: ${g.result}${g.pass ? '' : `\n${(g.detail ?? []).join('\n')}`}`);
    out(state.baseline.ok ? 'BASELINE GREEN: the boilerplate passes its own checks. Clean up next.' : 'BASELINE RED: fix setup (install, env, services) before removing anything.');
    process.exit(state.baseline.ok ? 0 : 1);
  }
  if (cmd === 'allowlist') {
    const files = spawnSync('git', ['-C', projectDir, 'ls-files', '--others', '--cached', '--exclude-standard'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
    out(allowlistSuggestions(projectDir, files).join('\n') || 'allowlist already covers every file');
    return;
  }
  out('usage: scaffold.mjs list [--stack a,b] | check <id>... | fetch <id> [--into dir] [--name slug] | baseline | allowlist  [--project dir]');
  process.exit(2);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error(`scaffold: ${e.message}`);
    process.exit(2);
  });
}
