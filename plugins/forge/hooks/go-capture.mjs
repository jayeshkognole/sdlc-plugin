#!/usr/bin/env node
// UserPromptSubmit hook. Only a human-typed prompt reaches this hook, so it is the
// one place (besides the human's own terminal) where a GO or an approval is recorded.
//   GO PROJ-123            -> brainstorm/PROJ-123.md status: confirmed (+ signed .forge/go-log.jsonl entry)
//   GO APP-1 APP-2         -> the same for each ticket
//   /forge:go PROJ-123     -> same, then the skill runs
//   APPROVE SPEC|MOCKUP|SCHEMA -> spec.md <gate>_status: approved
import { readStdinJson, projectDirFrom, forgeEnabled } from './core/common.mjs';
import { parseHumanPrompt, confirmTicket, approveSpecGate } from './core/confirm.mjs';

function context(text) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: `[forge] ${text}` } }));
}

try {
  const input = await readStdinJson();
  const projectDir = projectDirFrom(input);
  const intent = parseHumanPrompt(input.prompt);
  if (intent && forgeEnabled(projectDir)) {
    if (intent.kind === 'go') {
      const keys = intent.keys ?? [intent.key];
      const results = keys.map((k) => ({ k, r: confirmTicket(projectDir, k, { via: 'prompt' }) }));
      const ok = results.filter((x) => x.r.ok).map((x) => x.k);
      const lines = results.map((x) => (x.r.ok ? x.r.message : `GO for ${x.k} was NOT recorded: ${x.r.message}`));
      if (ok.length) {
        lines.push(
          ok.length > 1
            ? `The human has said GO for ${ok.join(', ')} only. Build them together: /forge:go ${ok.join(' ')} (one branch, one commit), unless the human asked for them one at a time. Do not commit yet.`
            : `The human has said GO for ${ok[0]} only. Run /forge:go ${ok[0]}. Do not commit yet.`,
        );
      }
      context(lines.join(' '));
    } else {
      const r = approveSpecGate(projectDir, intent.gate, { via: 'prompt' });
      context(r.ok ? `${r.message} Continue with the next new-app step.` : `Approval NOT recorded: ${r.message}`);
    }
  }
} catch (err) {
  context(`go-capture error: ${err.message}`);
}
