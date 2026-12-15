import path from 'node:path';
import { matchGlob } from './glob.mjs';
import { bashPathRefs } from './bash-paths.mjs';
import { locate, readText, parseFrontmatter, simulateWrite, allow, ask, deny, toolFilePath, WRITE_TOOLS } from './common.mjs';
import { contractHash } from './confirm.mjs';

// Human-only state transitions recorded in files.
//   brainstorm/KEY.md : status -> confirmed (the GO), confirmed_by, confirmed_at, go_record; red_record (forge.mjs red)
//   spec.md           : spec_status / mockup_status / schema_status -> approved, *_approved_by / *_approved_at / *_record
//   discovery.md      : append-only

const BRAINSTORM = 'brainstorm/*.md';
const SPEC = 'spec.md';
const DISCOVERY = 'discovery.md';
const SPEC_GATES = ['spec', 'mockup', 'schema'];
const BUILD_STATES = new Set(['confirmed', 'built', 'merged']);

const HOW_TO_GO = (key) =>
  `Only the human can confirm a brainstorm. The human types \`GO ${key}\` in Claude Code (or runs forge-confirm in a terminal).`;

export function checkBrainstormTransition(oldText, newText, rel) {
  const key = path.basename(rel, '.md');
  const before = parseFrontmatter(oldText ?? '');
  const after = parseFrontmatter(newText ?? '');
  const was = before.status ?? (oldText == null ? null : 'draft');
  const now = after.status ?? 'draft';
  if (oldText == null && now !== 'draft') return deny(`new brainstorm files must start with status: draft. ${HOW_TO_GO(key)}`);
  if (now === 'confirmed' && was !== 'confirmed') return deny(HOW_TO_GO(key));
  if (BUILD_STATES.has(now) && !BUILD_STATES.has(was ?? 'draft')) return deny(`cannot move ${key} from ${was} to ${now} without a GO. ${HOW_TO_GO(key)}`);
  if ((before.red_record ?? '') !== (after.red_record ?? '')) {
    return deny(`red_record is the signed red-run evidence: only \`forge.mjs red ${key}\` writes it.`);
  }
  for (const f of ['confirmed_by', 'confirmed_at', 'go_record']) {
    if ((before[f] ?? '') !== (after[f] ?? '') && !(now === 'draft' && !after[f])) {
      return deny(`${f} records the human GO and cannot be edited by Claude.`);
    }
  }
  if (BUILD_STATES.has(was) && BUILD_STATES.has(now) && contractHash(oldText) !== contractHash(newText)) {
    return deny(
      `${key} has a GO: its hypothesis, Q&A, decisions, non-goals, alternatives, acceptance criteria and test plan are frozen. ` +
        'For a scope change set status: draft and clear confirmed_by / confirmed_at in the same edit, record the question, and ask the human for a new GO.',
    );
  }
  return allow();
}

export function checkSpecTransition(oldText, newText) {
  const before = parseFrontmatter(oldText ?? '');
  const after = parseFrontmatter(newText ?? '');
  for (const g of SPEC_GATES) {
    const f = `${g}_status`;
    if (after[f] === 'approved' && before[f] !== 'approved') {
      return deny(`only the human approves the ${g}: they type \`APPROVE ${g.toUpperCase()}\` in Claude Code.`);
    }
    for (const lock of [`${g}_approved_by`, `${g}_approved_at`, `${g}_record`]) {
      if ((before[lock] ?? '') !== (after[lock] ?? '') && after[f] === 'approved') {
        return deny(`${lock} records a human approval and cannot be edited by Claude.`);
      }
    }
  }
  return allow();
}

export function checkAppendOnly(oldText, newText, rel) {
  if (oldText == null) return allow();
  if (newText.startsWith(oldText)) return allow();
  // tolerate a missing trailing newline being added before the new block
  if (newText.startsWith(oldText.replace(/\n+$/, ''))) {
    const rest = newText.slice(oldText.replace(/\n+$/, '').length);
    if (/^\n/.test(rest)) return allow();
  }
  return deny(`${rel} is append-only: add a new block at the end, never edit or remove existing entries.`);
}

export function checkStatusGuard(toolName, input, ctx) {
  const file = toolFilePath(toolName, input);
  if (file && WRITE_TOOLS.has(toolName)) {
    const loc = locate(ctx.projectDir, file, ctx.cwd);
    if (!loc.inside) return allow();
    const watched = matchGlob(loc.rel, BRAINSTORM) || loc.rel === SPEC || loc.rel === DISCOVERY;
    if (!watched) return allow();
    const oldText = readText(loc.abs);
    const newText = simulateWrite(toolName, input, oldText);
    if (matchGlob(loc.rel, BRAINSTORM)) return checkBrainstormTransition(oldText, newText, loc.rel);
    if (loc.rel === SPEC) return checkSpecTransition(oldText, newText);
    return checkAppendOnly(oldText, newText, loc.rel);
  }
  if (toolName !== 'Bash') return allow();

  const command = input.command ?? '';
  if (/forge-confirm/.test(command)) return deny('forge-confirm records a human GO; only the human may run it.');
  for (const ref of bashPathRefs(command, ctx.cwd)) {
    if (!ref.write) continue;
    const loc = locate(ctx.projectDir, ref.path, ctx.cwd);
    if (!loc.inside) continue;
    if (loc.rel === DISCOVERY && ref.cmd === 'redirect') continue; // checked below
    if (matchGlob(loc.rel, BRAINSTORM) || loc.rel === SPEC || loc.rel === DISCOVERY) {
      return ask(`${loc.rel} carries human approvals / append-only history; edit it with the Edit tool so Forge can check the change.`);
    }
  }
  // `> discovery.md` truncates; `>> discovery.md` appends.
  if (/(^|[^>])>\s*['"]?(\.\/)?discovery\.md\b/.test(command)) return deny('discovery.md is append-only: use >> or the Edit tool to add a block at the end.');
  return allow();
}
