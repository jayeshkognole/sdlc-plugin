#!/usr/bin/env node
// Forge PreToolUse guard. Runs every Forge check and returns the strictest decision.
// It does nothing in projects that have not run /forge:init (no .forge/allowed-paths).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStdinJson, projectDirFrom, forgeEnabled, loadPolicy, loadConfig, currentBranch, combine, emitPreToolUse, ask, worktreeOf, toolFilePath } from './core/common.mjs';
import { checkPathAllowlist } from './core/path-allowlist.mjs';
import { checkTestProtection } from './core/test-protection.mjs';
import { checkStatusGuard } from './core/status-guard.mjs';
import { checkRedFirst } from './core/red-first.mjs';
import { checkGitGuard } from './core/git-guard.mjs';
import { checkReelGuard } from './core/reel-guard.mjs';

const WT_REF = /(?:^|[\s'"=:])((?:[^\s'"=:;&|()]*\/)?\.forge\/worktrees\/[^/\s'";&|()]+)/g;

function activeWorktree(projectDir, cwd, toolName, input) {
  const candidates = [toolFilePath(toolName, input), input.path];
  if (toolName === 'Bash') for (const m of String(input.command ?? '').matchAll(WT_REF)) candidates.push(m[1]);
  candidates.push(cwd);
  for (const c of candidates.filter(Boolean)) {
    const wt = worktreeOf(projectDir, path.resolve(cwd, c));
    if (wt) return wt;
  }
  return null;
}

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
  // inside a /forge:go worktree, paths, branch and red records are the worktree's
  const wt = activeWorktree(projectDir, ctx.cwd, toolName, toolInput);
  if (wt) ctx.projectDir = wt;
  ctx.branch = currentBranch(ctx.projectDir);
  return combine([
    checkPathAllowlist(toolName, toolInput, ctx),
    checkTestProtection(toolName, toolInput, ctx),
    checkStatusGuard(toolName, toolInput, ctx),
    checkRedFirst(toolName, toolInput, ctx),
    checkGitGuard(toolName, toolInput, ctx),
    checkReelGuard(toolName, toolInput, ctx),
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
