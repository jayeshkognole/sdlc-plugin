import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Signing key for GO / approval / red records: a throwaway one per test run, shared with spawned hooks.
process.env.FORGE_KEY_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), 'forge-key-'));
export const PLUGIN_ROOT = path.join(REPO_ROOT, 'plugins', 'forge');

export function sh(cwd, cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', ...opts });
  if (r.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.stderr}`);
  return r;
}

/** A temp git repo with Forge initialised the way /forge:init does it. */
export function makeProject({ init = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'forge-test-')));
  sh(dir, 'git', ['init', '-q', '-b', 'master']);
  sh(dir, 'git', ['config', 'user.name', 'Test Human']);
  sh(dir, 'git', ['config', 'user.email', 'human@example.com']);
  sh(dir, 'git', ['config', 'commit.gpgsign', 'false']);
  write(dir, 'README.md', '# test\n');
  write(dir, 'src/app.ts', 'export const x = 1;\n');
  write(dir, 'tests/app.test.ts', 'test("x", () => {});\n');
  write(dir, 'private/notes.txt', 'outside allowlist\n');
  write(dir, '.env', 'SECRET=1\n');
  if (init) {
    sh(dir, 'node', [path.join(PLUGIN_ROOT, 'scripts', 'init-project.mjs'), '--project', dir, '--quiet']);
  }
  sh(dir, 'git', ['add', '-A']);
  sh(dir, 'git', ['commit', '-q', '-m', 'init']);
  return dir;
}

export function write(dir, rel, content) {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
}

export function runHook(script, input, env = {}) {
  const r = spawnSync('node', [path.join(PLUGIN_ROOT, 'hooks', script)], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, CLAUDE_PROJECT_DIR: input.cwd, ...env },
  });
  const out = r.stdout.trim();
  return { status: r.status, stderr: r.stderr, json: out ? JSON.parse(out) : null };
}

export function decisionOf(res) {
  return res.json?.hookSpecificOutput?.permissionDecision ?? 'allow';
}

export function brainstorm(key, status = 'draft', extra = '') {
  return `---\nkey: ${key}\ntype: feature\nstatus: ${status}\nconfirmed_by:\nconfirmed_at:\n${extra}---\n\n## What Jira asked\nSomething.\n`;
}
