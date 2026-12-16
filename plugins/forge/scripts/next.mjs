#!/usr/bin/env node
// Forge "what's next": rank open tickets so the human starts on the right ones.
//   next.mjs [--input tickets.json] [--top 3] [--candidates 10] [--mine] [--project dir]
// Without --input it reads the local tracker (backlog/*.md). With --input, a JSON array the skill
// built from Jira / GitHub, each item: { key, title, type, status, priority, depends_on, assignee, created, hasAC, mine }.
// Read-only. Deterministic score; the skill adds code context to the top candidates.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readText, parseFrontmatter, git } from '../hooks/core/common.mjs';

export const MAX_TICKETS = 200;

const PRIORITY = { p0: 100, highest: 100, blocker: 100, critical: 100, p1: 70, high: 70, p2: 40, medium: 40, p3: 15, low: 15, p4: 5, lowest: 5, trivial: 5 };
const DONE = new Set(['done', 'closed', 'resolved', 'merged']);
const ACTIVE = new Set(['in-progress', 'in progress', 'review', 'in review']);

const norm = (s) => String(s ?? '').trim().toLowerCase();
const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\s,]+/)).map((s) => String(s).trim()).filter(Boolean);

export function readLocal(projectDir) {
  const dir = path.join(projectDir, 'backlog');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^[A-Z][A-Z0-9_]+-\d+\.md$/.test(f))
    .slice(0, MAX_TICKETS)
    .map((f) => {
      const text = readText(path.join(dir, f)) ?? '';
      const fm = parseFrontmatter(text);
      return { key: fm.key || path.basename(f, '.md'), title: fm.title ?? '', type: fm.type ?? '', status: fm.status ?? 'todo', priority: fm.priority ?? '', depends_on: fm.depends_on ?? '', created: fm.created ?? '', hasAC: /AC-\d+|\bGiven\b[\s\S]*\bThen\b/.test(text.replace(/<!--[\s\S]*?-->/g, '')) };
    });
}

// Tickets already being built: a Forge branch or worktree names them.
export function inFlightKeys(projectDir) {
  const keys = new Set();
  const r = git(projectDir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/feature/', 'refs/heads/bug/', 'refs/heads/forge/']);
  for (const b of r.ok ? r.out.split('\n') : []) for (const m of b.matchAll(/([A-Z][A-Z0-9_]+-\d+)/g)) keys.add(m[1]);
  return keys;
}

function brainstormState(projectDir, key) {
  return parseFrontmatter(readText(path.join(projectDir, 'brainstorm', `${key}.md`)) ?? '').status ?? null;
}

export function rank(tickets, { projectDir, inFlight = new Set(), mine = false, now = new Date(), top = 3, candidates = 10 } = {}) {
  const all = tickets.slice(0, MAX_TICKETS).map((t) => ({ ...t, key: String(t.key), status: norm(t.status) || 'todo', depends: list(t.depends_on) }));
  const byKey = new Map(all.map((t) => [t.key, t]));
  const open = all.filter((t) => !DONE.has(t.status));
  const unblocks = new Map();
  for (const t of open) for (const d of t.depends) unblocks.set(d, (unblocks.get(d) ?? 0) + 1);

  const skipped = [];
  const scored = [];
  for (const t of open) {
    if (mine && t.mine === false) continue;
    if (ACTIVE.has(t.status) || inFlight.has(t.key)) {
      skipped.push({ key: t.key, why: 'already in progress' });
      continue;
    }
    const blockers = t.depends.filter((d) => byKey.has(d) ? !DONE.has(byKey.get(d).status) : false);
    if (blockers.length) {
      skipped.push({ key: t.key, why: `blocked by ${blockers.join(', ')}` });
      continue;
    }
    const reasons = [];
    const p = PRIORITY[norm(t.priority)] ?? 30;
    reasons.push(`priority ${t.priority || 'unset'} (+${p})`);
    let score = p;
    const u = Math.min(3, unblocks.get(t.key) ?? 0);
    if (u) {
      score += 15 * u;
      reasons.push(`unblocks ${unblocks.get(t.key)} (+${15 * u})`);
    }
    if (norm(t.type) === 'bug') {
      score += 10;
      reasons.push('bug (+10)');
    }
    const bs = projectDir ? brainstormState(projectDir, t.key) : null;
    if (bs === 'confirmed') {
      score += 20;
      reasons.push('GO given (+20)');
    } else if (bs) {
      score += 10;
      reasons.push('brainstorm started (+10)');
    }
    if (t.hasAC) {
      score += 10;
      reasons.push('has acceptance criteria (+10)');
    }
    if (!String(t.title ?? '').trim()) {
      score -= 10;
      reasons.push('no title (-10)');
    }
    const created = Date.parse(t.created);
    if (!Number.isNaN(created)) {
      const age = Math.min(10, Math.floor((now - created) / (7 * 864e5)));
      if (age > 0) {
        score += age;
        reasons.push(`waiting ${age}+ weeks (+${age})`);
      }
    }
    scored.push({ key: t.key, title: t.title ?? '', type: t.type ?? '', priority: t.priority ?? '', score, reasons });
  }
  // ties: higher priority first, then the older (lower-numbered) key
  scored.sort((a, b) => b.score - a.score || (PRIORITY[norm(b.priority)] ?? 30) - (PRIORITY[norm(a.priority)] ?? 30) || Number(a.key.split('-').pop()) - Number(b.key.split('-').pop()));
  return { open: open.length, top: scored.slice(0, top), candidates: scored.slice(0, Math.max(top, candidates)), skipped: skipped.slice(0, 20), truncated: tickets.length > MAX_TICKETS };
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
  const projectDir = path.resolve(opt('--project', process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  try {
    const input = opt('--input');
    const tickets = input ? JSON.parse(fs.readFileSync(input === '-' ? 0 : input, 'utf8')) : readLocal(projectDir);
    if (!Array.isArray(tickets)) throw new Error('--input must be a JSON array of tickets');
    const out = rank(tickets, { projectDir, inFlight: inFlightKeys(projectDir), mine: args.includes('--mine'), top: Number(opt('--top', 3)), candidates: Number(opt('--candidates', 10)) });
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.log(JSON.stringify({ error: e.message }));
    process.exit(2);
  }
}
