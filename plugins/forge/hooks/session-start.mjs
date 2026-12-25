#!/usr/bin/env node
// SessionStart hook: in Forge-enabled projects, tell Claude where Forge lives and the current state.
import fs from 'node:fs';
import path from 'node:path';
import { readStdinJson, projectDirFrom, forgeEnabled, currentBranch, parseFrontmatter, readText } from './core/common.mjs';

try {
  const input = await readStdinJson();
  const projectDir = projectDirFrom(input);
  if (forgeEnabled(projectDir)) {
    const root = process.env.CLAUDE_PLUGIN_ROOT ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const dir = path.join(projectDir, 'brainstorm');
    const tickets = fs.existsSync(dir)
      ? fs
          .readdirSync(dir)
          .filter((f) => f.endsWith('.md'))
          .map((f) => `${path.basename(f, '.md')}=${parseFrontmatter(readText(path.join(dir, f))).status ?? '?'}`)
      : [];
    const lines = [
      `Forge is active in this project. Forge scripts: ${root}/scripts (run with node).`,
      `Branch: ${currentBranch(projectDir) || 'unknown'}. Brainstorms: ${tickets.length ? tickets.join(', ') : 'none'}.`,
      'Rules: no code before the human GO (they type "GO KEY"); tests first: write failing tests, run forge.mjs red KEY (no commit), then code; ' +
        'brainstorm never commits; /forge:go KEY [KEY...] (several tickets = one branch, one commit) makes ONE commit, only after the human OKs the changes and the full test suite passes, then ./verify.sh must pass before the push (no PR); ' +
        'committed or red-signed tests and test / lint / coverage config are protected; stay inside .forge/allowed-paths; never push to main, merge or deploy to production; ' +
        'record every change in brainstorm/KEY.md and discovery.md. Use /forge to find the next step.',
      'Scale rule (applies to every change and every decision): assume at least 100,000 (1 lakh) users will use this, many at once. Bound every list and query, index every filter / sort / join, avoid N+1, add rate limits, timeouts and idempotency, move slow work to background jobs, keep services stateless, make migrations safe online, and test hot paths under load. State the scale assumptions in spec.md or brainstorm/KEY.md.',
      'Edit rule (applies to every tool, skill and plugin): change files only with the Edit / Write tools. Use Bash to run commands, never to modify files (no sed -i, heredocs, echo > or scripts that rewrite files).',
      'Subagent rule (applies to every tool, skill and plugin): spawn a subagent only when there is independent work that must run in parallel. Sequential, dependent or single-threaded work (reviews, planning, one stage after another) is done in this session, never delegated.',
      'Output rule (applies to every tool, skill and plugin): reply with only the necessary text. No preamble, no recap, no filler, no restating the request, no explaining what you are about to do. Short results, exact paths, commands and numbers only. Elaborate only if asked.',
    ];
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.join('\n') } }));
  }
} catch {
  // never block a session start
}
