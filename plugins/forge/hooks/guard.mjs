#!/usr/bin/env node
// Forge PreToolUse guard. Runs every Forge check and returns the strictest decision.
// It does nothing in projects that have not run /forge:init (no .forge/allowed-paths).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStdinJson, projectDirFrom, forgeEnabled, loadPolicy, loadConfig, currentBranch, combine, emitPreToolUse, ask } from './core/common.mjs';
import { checkPathAllowlist } from './core/path-allowlist.mjs';
import { checkTestProtection } from './core/test-protection.mjs';
import { checkStatusGuard } from './core/status-guard.mjs';
import { checkRedFirst } from './core/red-first.mjs';
import { checkGitGuard } from './core/git-guard.mjs';

export function evaluate(input) {
  const projectDir = projectDirFrom(input);
  if (!forgeEnabled(projectDir)) return { decision: 'allow', reasons: [] };
  const ctx = {
    projectDir,
    cwd: path.resolve(input.cwd || projectDir),
    policy: loadPolicy(projectDir),
    config: loadConfig(projectDir),
  };
  const toolName = input.tool_name;
  const toolInput = input.tool_input ?? {};
  ctx.branch = currentBranch(projectDir);
  return combine([
    checkPathAllowlist(toolName, toolInput, ctx),
    checkTestProtection(toolName, toolInput, ctx),
    checkStatusGuard(toolName, toolInput, ctx),
    checkRedFirst(toolName, toolInput, ctx),
    checkGitGuard(toolName, toolInput, ctx),
  ]);
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const input = await readStdinJson();
    emitPreToolUse(evaluate(input));
  } catch (err) {
    // Fail closed to the human, never silently allow.
    const r = ask(`guard error (${err.message}); please review this action yourself`);
    emitPreToolUse({ decision: r.decision, reasons: [r.reason] });
  }
}
