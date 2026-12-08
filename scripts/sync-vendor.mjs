#!/usr/bin/env node
// Vendor third-party skills into vendor/<name>/ at a pinned commit.
//
//   node scripts/sync-vendor.mjs                 # (re)create every vendor at its locked commit (or ref if never locked)
//   node scripts/sync-vendor.mjs --update        # move every vendor to the latest commit of its ref
//   node scripts/sync-vendor.mjs --update impeccable superpowers   # only these
//   node scripts/sync-vendor.mjs --profile core,design            # only vendors used by these profiles
//
// Why not git subtree: several upstream repos are large (thousands of files) and we only need a few
// folders from each. A sparse, pinned copy keeps the repo self-contained and small, and every bump is a
// normal reviewable diff (the weekly workflow opens one PR per vendor).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = path.join(ROOT, 'vendor');
const MANIFEST = path.join(VENDOR, 'vendor.json');
const LOCK = path.join(VENDOR, 'vendor.lock.json');

const args = process.argv.slice(2);
const update = args.includes('--update');
const pi = args.indexOf('--profile');
const profiles = pi >= 0 ? new Set(args[pi + 1].split(',')) : null;
const only = new Set(args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--profile'));

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const lock = fs.existsSync(LOCK) ? JSON.parse(fs.readFileSync(LOCK, 'utf8')) : {};

function git(cwd, a) {
  const r = spawnSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

function detectLicense(dir) {
  const f = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE'].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
  if (!f) return 'unknown';
  const t = fs.readFileSync(f, 'utf8').slice(0, 3000);
  if (/MIT License|Permission is hereby granted, free of charge/i.test(t)) return 'MIT';
  if (/Apache License,?\s+Version 2\.0/i.test(t)) return 'Apache-2.0';
  if (/Attribution-ShareAlike 4\.0/i.test(t)) return 'CC-BY-SA-4.0';
  if (/Attribution 4\.0/i.test(t)) return 'CC-BY-4.0';
  if (/BSD 3-Clause|Redistribution and use in source and binary forms/i.test(t)) return 'BSD';
  if (/ISC License/i.test(t)) return 'ISC';
  return 'other (read LICENSE)';
}

function copyFiltered(src, dest, excludes, rel = '') {
  const st = fs.lstatSync(src);
  // "name" excludes that folder/file name anywhere; "a/b" excludes that repo-relative path
  const segs = rel.split('/');
  if (excludes.some((e) => (e.includes('/') ? rel === e || rel.startsWith(`${e}/`) : segs.includes(e)))) return 0;
  if (st.isSymbolicLink()) return 0;
  if (st.isDirectory()) {
    if (path.basename(src) === '.git') return 0;
    fs.mkdirSync(dest, { recursive: true });
    let n = 0;
    for (const e of fs.readdirSync(src)) n += copyFiltered(path.join(src, e), path.join(dest, e), excludes, rel ? `${rel}/${e}` : e);
    return n;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return 1;
}

function syncOne(v) {
  const target = update ? v.ref : lock[v.name]?.commit ?? v.ref;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `forge-vendor-${v.name}-`));
  try {
    git(tmp, ['init', '-q']);
    git(tmp, ['remote', 'add', 'origin', `https://github.com/${v.repo}.git`]);
    const include = v.include ?? ['.'];
    const sparse = !include.includes('.');
    if (sparse) {
      git(tmp, ['sparse-checkout', 'init', '--no-cone']);
      git(tmp, ['sparse-checkout', 'set', '--no-cone', ...include.map((p) => `/${p}`)]);
    }
    git(tmp, ['fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', target]);
    git(tmp, ['checkout', '-q', 'FETCH_HEAD']);
    const commit = git(tmp, ['rev-parse', 'HEAD']);
    const date = git(tmp, ['log', '-1', '--format=%cI']);

    const dest = path.join(VENDOR, v.name);
    fs.rmSync(dest, { recursive: true, force: true });
    let files = 0;
    for (const p of include) {
      const src = path.join(tmp, p);
      if (!fs.existsSync(src)) {
        console.warn(`  ! ${v.name}: ${p} not found upstream`);
        continue;
      }
      files += copyFiltered(src, p === '.' ? dest : path.join(dest, p), v.exclude ?? [], p === '.' ? '' : p);
    }
    // Installed plugins are copied without their parent folders: keep the licence with each plugin.
    const rootLicense = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((n) => path.join(dest, n)).find((f) => fs.existsSync(f));
    for (const p of v.plugins) {
      const pdir = path.join(dest, p.source);
      if (rootLicense && p.source !== '.' && fs.existsSync(pdir) && !fs.readdirSync(pdir).some((f) => /^LICEN[CS]E/i.test(f))) {
        fs.copyFileSync(rootLicense, path.join(pdir, path.basename(rootLicense)));
        files++;
      }
    }
    const detected = detectLicense(fs.existsSync(path.join(dest, 'LICENSE')) ? dest : tmp);
    if (detected !== v.license) console.warn(`  ! ${v.name}: manifest says ${v.license}, LICENSE file looks like ${detected}`);
    lock[v.name] = { repo: v.repo, ref: v.ref, commit, committedAt: date, license: v.license, detectedLicense: detected, files, syncedAt: new Date().toISOString() };
    console.log(`  ${v.name.padEnd(26)} ${commit.slice(0, 12)} ${files} files ${detected}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const selected = manifest.vendors.filter((v) => (!only.size || only.has(v.name)) && (!profiles || v.plugins.some((p) => profiles.has(p.profile))));
console.log(`${update ? 'Updating' : 'Syncing'} ${selected.length} vendor(s)...`);
let failed = 0;
for (const v of selected) {
  try {
    syncOne(v);
  } catch (e) {
    failed++;
    console.error(`  x ${v.name}: ${e.message}`);
  }
}
const sorted = Object.fromEntries(Object.entries(lock).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(LOCK, `${JSON.stringify(sorted, null, 2)}\n`);
const b = spawnSync('node', [path.join(ROOT, 'scripts/build-marketplace.mjs')], { stdio: 'inherit' });
process.exit(failed || b.status ? 1 : 0);
