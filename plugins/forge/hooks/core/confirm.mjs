import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, readText, parseFrontmatter, setFrontmatterFields } from './common.mjs';
import { sign, verifySigned, sha256 } from './sign.mjs';

export const KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

// Signed records live as one-line JSON frontmatter fields of the file they approve:
//   brainstorm/KEY.md  go_record  (human GO)
//   spec.md            <gate>_record (human approval)
// No separate log file. The status guard keeps Claude from editing these fields.
export const GO_FIELD = 'go_record';
export const approvalField = (gate) => `${gate}_record`;

export function readRecord(fm, field) {
  try {
    return fm[field] ? JSON.parse(fm[field]) : null;
  } catch {
    return null;
  }
}

export function humanName(projectDir) {
  const r = git(projectDir, ['config', 'user.name']);
  return (r.ok && r.out) || process.env.USER || os.userInfo().username;
}

// Sections of brainstorm/KEY.md that the human GO covers. Changing them after GO needs a new GO.
export const CONTRACT_SECTIONS = ['hypothesis', 'what was asked', 'what jira asked', 'non-goals', 'alternatives rejected', 'questions and answers', 'decisions', 'acceptance criteria', 'test plan'];

export function contractHash(text) {
  const body = String(text ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const sections = {};
  let cur = null;
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) {
      cur = h[1].toLowerCase();
      sections[cur] ??= [];
      continue;
    }
    if (cur) sections[cur].push(line);
  }
  const norm = (lines) => (lines ?? []).join('\n').replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();
  return sha256(CONTRACT_SECTIONS.map((n) => `${n}\n${norm(sections[n])}`).join('\n'));
}

/** Record the human GO for one ticket. Called only from the UserPromptSubmit hook or the human's terminal. */
export function confirmTicket(projectDir, key, { by = humanName(projectDir), via = 'prompt', now = new Date() } = {}) {
  if (!KEY_RE.test(key)) return { ok: false, message: `"${key}" is not a ticket key like PROJ-123.` };
  const file = path.join(projectDir, 'brainstorm', `${key}.md`);
  const text = readText(file);
  if (text == null) return { ok: false, message: `brainstorm/${key}.md does not exist. Run /forge:brainstorm ${key} first.` };
  const fm = parseFrontmatter(text);
  if (fm.status && fm.status !== 'draft') {
    // A GO that no longer verifies (unsigned, other machine, ACs changed) may be given again.
    const v = verifyGo(projectDir, key);
    if (v.ok) return { ok: false, message: `brainstorm/${key}.md is already "${fm.status}" (confirmed by ${fm.confirmed_by || 'unknown'}). No change.` };
  }
  const at = now.toISOString();
  const rec = sign({ type: 'go', key, by, at, via, contractSha256: contractHash(text) });
  const updated = setFrontmatterFields(text, { status: fm.status && fm.status !== 'draft' ? fm.status : 'confirmed', confirmed_by: by, confirmed_at: at, [GO_FIELD]: JSON.stringify(rec) });
  fs.writeFileSync(file, updated);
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
  if (fm[`${g}_status`] === 'approved' && verifyApproval(projectDir, g).ok) return { ok: false, message: `${g} is already approved by ${fm[`${g}_approved_by`]}.` };
  const at = now.toISOString();
  const rec = sign({ type: 'approve', gate: g, by, at, via });
  fs.writeFileSync(file, setFrontmatterFields(text, { [`${g}_status`]: 'approved', [`${g}_approved_by`]: by, [`${g}_approved_at`]: at, [approvalField(g)]: JSON.stringify(rec) }));
  return { ok: true, message: `${g} approval recorded by ${by} at ${at}.` };
}

/** Is the spec / mockup / schema approval in spec.md backed by a signed human record? */
export function verifyApproval(projectDir, gate) {
  const fm = parseFrontmatter(readText(path.join(projectDir, 'spec.md')) ?? '');
  if (fm[`${gate}_status`] !== 'approved') return { ok: false, reason: `${gate} is not approved` };
  const entry = readRecord(fm, approvalField(gate));
  if (entry?.type !== 'approve' || entry.gate !== gate) return { ok: false, reason: `no approval record for ${gate}` };
  const s = verifySigned(entry);
  if (!s.ok) return { ok: false, reason: `${gate} approval: ${s.reason}` };
  if (entry.by !== fm[`${gate}_approved_by`] || entry.at !== fm[`${gate}_approved_at`]) return { ok: false, reason: `${gate} approval fields do not match the record` };
  return { ok: true };
}

/** Does the GO for `key` look genuine? Used by /forge:go stage 0. */
export function verifyGo(projectDir, key) {
  const text = readText(path.join(projectDir, 'brainstorm', `${key}.md`));
  if (text == null) return { ok: false, reason: `brainstorm/${key}.md not found` };
  const fm = parseFrontmatter(text);
  if (!['confirmed', 'built', 'merged'].includes(fm.status)) return { ok: false, reason: `status is "${fm.status ?? 'missing'}", not confirmed`, status: fm.status };
  const entry = readRecord(fm, GO_FIELD);
  if (entry?.type !== 'go' || entry.key !== key) return { ok: false, reason: `no signed GO record (${GO_FIELD}) for ${key}; the status line was not set by the human GO`, status: fm.status };
  const s = verifySigned(entry);
  if (!s.ok) return { ok: false, reason: `GO record for ${key}: ${s.reason}`, status: fm.status };
  if (entry.by !== fm.confirmed_by || entry.at !== fm.confirmed_at) return { ok: false, reason: 'confirmed_by / confirmed_at do not match the signed GO record', status: fm.status };
  if (entry.contractSha256 && entry.contractSha256 !== contractHash(text)) {
    return { ok: false, reason: `the GO'd parts of brainstorm/${key}.md (hypothesis, decisions, acceptance criteria, non-goals, test plan, Q&A) changed after the GO`, status: fm.status };
  }
  return { ok: true, status: fm.status, by: entry.by, at: entry.at };
}

// Prompts the human may type.
//   GO PROJ-1                          one ticket
//   GO APP-1 APP-2, APP-3              several tickets at once (also "APP-1 and APP-2", "&", "+")
//   GO APP-1 APP-2 all at once         trailing words are fine...
//   GO APP-1 not yet / but wait ...    ...unless they hold the GO back: then nothing is recorded
//   /forge:go PROJ-1 [...]             the same, then the skill runs
const GO_LEAD = /^\s*(?:\/forge:go|go)\s+/i;
const GO_KEY = /^([A-Za-z][A-Za-z0-9_]+-\d+)(?![A-Za-z0-9_-])/;
const GO_SEP = /^(?:\s*(?:,|&|\+|\band\b)\s*|\s+)/i;
const GO_HOLD = /\b(?:not|no|don'?t|do not|wait|later|hold|stop|unless|except|but|after|until|cancel|instead)\b|\?/i;
const APPROVE_PROMPT = /^\s*approve\s+(spec|mockup|schema)\s*[.!]?\s*$/i;

function parseGo(p) {
  const lead = p.match(GO_LEAD);
  if (!lead) return null;
  let rest = p.slice(lead[0].length);
  const keys = [];
  for (let k = rest.match(GO_KEY); k; k = rest.match(GO_KEY)) {
    keys.push(k[1].toUpperCase());
    rest = rest.slice(k[0].length);
    const sep = rest.match(GO_SEP);
    if (!sep) break;
    rest = rest.slice(sep[0].length);
  }
  if (!keys.length) return null;
  if (GO_HOLD.test(rest)) return null; // "GO APP-1 but not yet": no GO
  const uniq = [...new Set(keys)];
  return uniq.length === 1 ? { kind: 'go', key: uniq[0] } : { kind: 'go', key: uniq[0], keys: uniq };
}

export function parseHumanPrompt(prompt) {
  const p = String(prompt ?? '');
  const go = parseGo(p);
  if (go) return go;
  const m = p.match(APPROVE_PROMPT);
  if (m) return { kind: 'approve', gate: m[1].toLowerCase() };
  return null;
}
