#!/usr/bin/env node
// HUMAN-ONLY: record a GO or an approval from your own terminal (outside Claude Code).
//   node forge-confirm.mjs PROJ-123            # GO for a ticket
//   node forge-confirm.mjs --approve mockup    # approve spec | mockup | schema
// Claude is blocked from running this script by the Forge guard hook.
// Inside Claude Code you can simply type:  GO PROJ-123   or   APPROVE MOCKUP
import path from 'node:path';
import { confirmTicket, approveSpecGate } from '../hooks/core/confirm.mjs';

const args = process.argv.slice(2);
const pi = args.indexOf('--project');
const projectDir = path.resolve(pi >= 0 ? args[pi + 1] : process.cwd());
const ai = args.indexOf('--approve');
const r = ai >= 0 ? approveSpecGate(projectDir, args[ai + 1] ?? '', { via: 'terminal' }) : confirmTicket(projectDir, (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--project') ?? '').toUpperCase(), { via: 'terminal' });
console.log(r.message);
process.exit(r.ok ? 0 : 1);
