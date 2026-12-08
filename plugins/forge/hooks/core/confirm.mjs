import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { git, readText, parseFrontmatter, setFrontmatterFields, GO_LOG_FILE } from './common.mjs';

export const KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

export function humanName(projectDir) {
  const r = git(projectDir, ['config', 'user.name']);
  return (r.ok && r.out) || process.env.USER || os.userInfo().username;
}

function appendLog(projectDir, entry) {
  const file = path.join(projectDir, GO_LOG_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

export function readGoLog(projectDir) {
  const raw = readText(path.join(projectDir, GO_LOG_FILE)) ?? '';
  return raw
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** Record the human GO for one ticket. Called only from the UserPromptSubmit hook or the human's terminal. */
export function confirmTicket(projectDir, key, { by = humanName(projectDir), via = 'prompt', now = new Date() } = {}) {
  if (!KEY_RE.test(key)) return { ok: false, message: `"${key}" is not a ticket key like PROJ-123.` };
  const file = path.join(projectDir, 'brainstorm', `${key}.md`);
  const text = readText(file);
  if (text == null) return { ok: false, message: `brainstorm/${key}.md does not exist. Run /forge:brainstorm ${key} first.` };
  const fm = parseFrontmatter(text);
  if (fm.status && fm.status !== 'draft') return { ok: false, message: `brainstorm/${key}.md is already "${fm.status}" (confirmed by ${fm.confirmed_by || 'unknown'}). No change.` };
  const at = now.toISOString();
  const updated = setFrontmatterFields(text, { status: 'confirmed', confirmed_by: by, confirmed_at: at });
  fs.writeFileSync(file, updated);
  const sha256 = crypto.createHash('sha256').update(text).digest('hex');
  appendLog(projectDir, { type: 'go', key, by, at, via, brainstormSha256: sha256 });
  return { ok: true, message: `GO recorded for ${key} by ${by} at ${at}.`, by, at };
}

/** Record a human approval of spec / mockup / schema in spec.md. */
export function approveSpecGate(projectDir, gate, { by = humanName(projectDir), via = 'prompt', now = new Date() } = {}) {
  const g = gate.toLowerCase();
  if (!['spec', 'mockup', 'schema'].includes(g)) return { ok: false, message: `unknown approval "${gate}". Use SPEC, MOCKUP or SCHEMA.` };
  const file = path.join(projectDir, 'spec.md');
  const text = readText(file);
  if (text == null) return { ok: false, message: 'spec.md does not exist. Run /forge:spec first.' };
  const fm = parseFrontmatter(text);
  if (fm[`${g}_status`] === 'approved') return { ok: false, message: `${g} is already approved by ${fm[`${g}_approved_by`]}.` };
  const at = now.toISOString();
  fs.writeFileSync(file, setFrontmatterFields(text, { [`${g}_status`]: 'approved', [`${g}_approved_by`]: by, [`${g}_approved_at`]: at }));
  appendLog(projectDir, { type: 'approve', gate: g, by, at, via });
  return { ok: true, message: `${g} approval recorded by ${by} at ${at}.` };
}

/** Does the GO for `key` look genuine? Used by /forge:go stage 0. */
export function verifyGo(projectDir, key) {
  const text = readText(path.join(projectDir, 'brainstorm', `${key}.md`));
  if (text == null) return { ok: false, reason: `brainstorm/${key}.md not found` };
  const fm = parseFrontmatter(text);
  if (!['confirmed', 'built', 'merged'].includes(fm.status)) return { ok: false, reason: `status is "${fm.status ?? 'missing'}", not confirmed`, status: fm.status };
  const entry = readGoLog(projectDir).reverse().find((e) => e.type === 'go' && e.key === key);
  if (!entry) return { ok: false, reason: `no GO entry for ${key} in ${GO_LOG_FILE}; the status line was not set by the human GO`, status: fm.status };
  if (entry.by !== fm.confirmed_by || entry.at !== fm.confirmed_at) return { ok: false, reason: 'confirmed_by / confirmed_at do not match the GO log', status: fm.status };
  return { ok: true, status: fm.status, by: entry.by, at: entry.at };
}

// Prompts the human may type.
const GO_PROMPT = /^\s*(?:\/forge:go|go)\s+([A-Za-z][A-Za-z0-9_]+-\d+)\s*[.!]?\s*$/i;
const SLASH_GO = /^\s*\/forge:go\s+([A-Za-z][A-Za-z0-9_]+-\d+)\b/i;
const APPROVE_PROMPT = /^\s*approve\s+(spec|mockup|schema)\s*[.!]?\s*$/i;

export function parseHumanPrompt(prompt) {
  const p = String(prompt ?? '');
  let m = p.match(GO_PROMPT) || p.match(SLASH_GO);
  if (m) return { kind: 'go', key: m[1].toUpperCase() };
  m = p.match(APPROVE_PROMPT);
  if (m) return { kind: 'approve', gate: m[1].toLowerCase() };
  return null;
}
