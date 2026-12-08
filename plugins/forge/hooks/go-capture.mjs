#!/usr/bin/env node
// UserPromptSubmit hook. Only a human-typed prompt reaches this hook, so it is the
// one place (besides the human's own terminal) where a GO or an approval is recorded.
//   GO PROJ-123            -> brainstorm/PROJ-123.md status: confirmed (+ .forge/go-log.jsonl)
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
      const r = confirmTicket(projectDir, intent.key, { via: 'prompt' });
      context(
        r.ok
          ? `${r.message} The human has said GO for ${intent.key} only. Run /forge:go ${intent.key} (if not already running) and commit brainstorm/${intent.key}.md and .forge/go-log.jsonl on the forge branch.`
          : `GO for ${intent.key} was NOT recorded: ${r.message}`,
      );
    } else {
      const r = approveSpecGate(projectDir, intent.gate, { via: 'prompt' });
      context(r.ok ? `${r.message} Continue with the next new-app step.` : `Approval NOT recorded: ${r.message}`);
    }
  }
} catch (err) {
  context(`go-capture error: ${err.message}`);
}
