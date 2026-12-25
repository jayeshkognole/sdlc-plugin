#!/usr/bin/env node
// /forge:doctor environment checks.
//   node doctor.mjs [--project dir] [--profile core,design,...] [--quick] [--json]
// Jira (Atlassian MCP) cannot be checked from a shell; the doctor skill checks it with MCP tools.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const projectDir = path.resolve(opt('--project', process.env.CLAUDE_PROJECT_DIR || process.cwd()));
const profiles = new Set(opt('--profile', 'core').split(',').map((s) => s.trim()));
const quick = args.includes('--quick');
const asJson = args.includes('--json');

const results = [];
const add = (area, status, detail, fix = '') => results.push({ area, status, detail, fix });
const run = (cmd, a = [], o = {}) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', timeout: 20000, cwd: projectDir, ...o });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), missing: r.error?.code === 'ENOENT' };
};
const semverGte = (v, min) => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
};

// --- Claude Code ------------------------------------------------------------
function findClaude() {
  const which = run('which', ['claude']);
  if (which.ok) return which.out.split('\n')[0];
  const cands = [path.join(os.homedir(), '.claude/local/claude'), path.join(os.homedir(), '.local/bin/claude')];
  for (const extRoot of ['.vscode/extensions', '.cursor/extensions', '.vscode-insiders/extensions', '.windsurf/extensions']) {
    const dir = path.join(os.homedir(), extRoot);
    if (!fs.existsSync(dir)) continue;
    const exts = fs.readdirSync(dir).filter((d) => d.startsWith('anthropic.claude-code-')).sort().reverse();
    for (const e of exts) cands.push(path.join(dir, e, 'resources/native-binary/claude'));
  }
  return cands.find((c) => fs.existsSync(c)) ?? null;
}
const claude = findClaude();
if (claude) {
  const v = run(claude, ['--version']);
  add('Claude Code', v.ok ? 'pass' : 'warn', v.ok ? v.out.split('\n')[0] : 'found but --version failed', 'Update Claude Code');
  const list = run(claude, ['plugin', 'list', '--json']);
  if (list.ok) {
    try {
      const ids = JSON.parse(list.out).map((p) => p.id);
      const forge = ids.find((i) => i.startsWith('forge@'));
      add('Forge plugin', forge ? 'pass' : 'warn', forge ? `${forge} installed` : 'forge plugin not installed (running from source?)', 'node scripts/install.mjs in the Forge repo');
      const sp = ids.filter((i) => i.startsWith('superpowers@'));
      if (sp.length > 1) add('Duplicate skills', 'warn', `superpowers installed twice: ${sp.join(', ')}`, `claude plugin uninstall ${sp.find((s) => s !== 'superpowers@forge')}`);
    } catch {
      /* ignore */
    }
  }
} else {
  add('Claude Code', 'warn', 'claude CLI not on PATH (fine inside the IDE extension)', 'Install the CLI: https://docs.claude.com/en/docs/claude-code');
}

// --- Git / GitHub -----------------------------------------------------------
const gitV = run('git', ['--version']);
add('git', gitV.ok ? 'pass' : 'fail', gitV.ok ? gitV.out : 'git not installed', 'Install git');
if (gitV.ok) {
  const inRepo = run('git', ['rev-parse', '--show-toplevel']);
  add('git repo', inRepo.ok ? 'pass' : 'fail', inRepo.ok ? inRepo.out : `${projectDir} is not a git repository`, 'git init');
  if (inRepo.ok) {
    const remote = run('git', ['remote', 'get-url', 'origin']);
    add('git remote', remote.ok ? 'pass' : 'warn', remote.ok ? remote.out.replace(/\/\/[^@/]+@/, '//***@') : 'no origin remote (PRs need one)', 'git remote add origin <url>');
    const name = run('git', ['config', 'user.name']);
    add('git identity', name.ok && name.out ? 'pass' : 'fail', name.ok && name.out ? `user.name = ${name.out}` : 'git user.name not set (GO records need it)', 'git config --global user.name "Your Name"');
  }
}
const gh = run('gh', ['--version']);
if (gh.missing) add('GitHub CLI', 'pass', 'gh not installed (optional: without it Forge pushes the branch and you open the PR from the printed link)', '');
else {
  const auth = run('gh', ['auth', 'status']);
  add('GitHub CLI', auth.ok ? 'pass' : 'warn', auth.ok ? 'gh authenticated (Forge can open the PR)' : 'gh installed but not authenticated (optional)', 'gh auth login');
}

// --- Node / Python ----------------------------------------------------------
const nodeV = process.versions.node;
add('Node', semverGte(nodeV, '22.20.0') ? 'pass' : 'fail', `node ${nodeV}`, 'nvm install 22 && nvm use 22');

const pyProject = ['pyproject.toml', 'requirements.txt', 'setup.py'].some((f) => fs.existsSync(path.join(projectDir, f)));
const py = run('python3', ['--version']);
if (pyProject || profiles.has('python')) {
  const v = py.out.match(/(\d+\.\d+\.\d+)/)?.[1] ?? '0.0.0';
  add('Python', py.ok && semverGte(v, '3.11.0') ? 'pass' : 'fail', py.ok ? py.out : 'python3 not found', 'Install Python 3.11+');
} else {
  add('Python', py.ok ? 'pass' : 'skip', py.ok ? `${py.out} (not required: no Python project files)` : 'not required');
}

// --- verify.sh toolchain (scanners and helpers) ---------------------------------
if (!quick) {
  const tool = (area, cmd, args, fix, why) => {
    const r = run(cmd, args);
    add(area, r.ok ? 'pass' : 'warn', r.ok ? r.out.split('\n')[0].slice(0, 80) : `${cmd} not found (${why})`, fix);
  };
  tool('gitleaks', 'gitleaks', ['version'], 'brew install gitleaks', 'secret scan in verify.sh');
  tool('semgrep', 'semgrep', ['--version'], 'brew install semgrep  (or pipx install semgrep)', 'SAST in verify.sh');
  if (pyProject) {
    tool('pip-audit', 'pip-audit', ['--version'], 'pipx install pip-audit  (or install uv: uvx pip-audit)', 'Python dependency audit');
    tool('uv', 'uv', ['--version'], 'curl -LsSf https://astral.sh/uv/install.sh | sh', 'Python envs, uvx tools, cookiecutter templates');
  }
}

// --- Forge records -------------------------------------------------------------------------
{
  const { keyPath } = await import('../hooks/core/sign.mjs');
  const kp = keyPath();
  add('Signing key', fs.existsSync(kp) ? 'pass' : 'warn', fs.existsSync(kp) ? `${kp} (signs GO / approvals / red runs)` : `${kp} not created yet (made on the first GO)`, 'Type a GO or APPROVE in Claude Code once');
}

// --- Playwright / agent-browser ----------------------------------------------
if (!quick) {
  const pw = run('npx', ['--no-install', 'playwright', '--version']);
  add('Playwright', pw.ok ? 'pass' : 'warn', pw.ok ? pw.out : 'not installed in this project', 'npm i -D @playwright/test && npx playwright install chromium');
  const cacheDirs = [process.env.PLAYWRIGHT_BROWSERS_PATH, path.join(os.homedir(), 'Library/Caches/ms-playwright'), path.join(os.homedir(), '.cache/ms-playwright'), path.join(os.homedir(), 'AppData/Local/ms-playwright')].filter(Boolean);
  const browsers = cacheDirs.flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((x) => /^(chromium|firefox|webkit)/.test(x)) : []));
  add('Playwright browsers', browsers.length ? 'pass' : 'warn', browsers.length ? browsers.join(', ') : 'no browsers downloaded', 'npx playwright install chromium');
  const ab = run('agent-browser', ['--version']);
  add('agent-browser', ab.ok ? 'pass' : 'warn', ab.ok ? ab.out : 'agent-browser CLI not found', 'npm i -g agent-browser && agent-browser install');
}

// --- Docker (security profile only) -------------------------------------------
if (profiles.has('security')) {
  const d = run('docker', ['info', '--format', '{{.ServerVersion}}']);
  add('Docker', d.ok ? 'pass' : 'warn', d.ok ? `docker ${d.out}` : 'Docker not running (only needed for PentAGI)', 'Start Docker Desktop');
}

// --- Forge in this project ---------------------------------------------------------
const has = (rel) => fs.existsSync(path.join(projectDir, rel));
if (has('.forge/allowed-paths')) {
  add('Forge init', 'pass', '.forge/allowed-paths present (guards active)');
  const settings = has('.claude/settings.json') ? fs.readFileSync(path.join(projectDir, '.claude/settings.json'), 'utf8') : '';
  add('Hard-deny rules', settings.includes('Edit(./.forge/allowed-paths)') ? 'pass' : 'fail', settings ? 'checked .claude/settings.json' : '.claude/settings.json missing', 'Re-run /forge:init');
  const attrs = has('.gitattributes') ? fs.readFileSync(path.join(projectDir, '.gitattributes'), 'utf8') : '';
  add('Ledger merge', attrs.includes('discovery.md merge=union') ? 'pass' : 'warn', 'discovery.md merge=union', 'Re-run /forge:init');
} else {
  add('Forge init', 'warn', 'Forge not initialised in this project (guards inactive)', '/forge:init');
}
const hooksJson = path.join(PLUGIN_ROOT, 'hooks/hooks.json');
let hooksOk = false;
try {
  const h = JSON.parse(fs.readFileSync(hooksJson, 'utf8')).hooks;
  hooksOk = !!(h.PreToolUse && h.UserPromptSubmit);
} catch {
  hooksOk = false;
}
add('Forge hooks', hooksOk ? 'pass' : 'fail', hooksOk ? 'guard + GO capture registered in plugin' : 'hooks.json missing or invalid', 'Reinstall the forge plugin');
const selfTest = spawnSync('node', [path.join(PLUGIN_ROOT, 'hooks/guard.mjs')], { input: JSON.stringify({ cwd: projectDir, tool_name: 'Read', tool_input: { file_path: path.join(projectDir, '.env') } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir } });
if (has('.forge/allowed-paths')) {
  const blocked = /"permissionDecision":"deny"/.test(selfTest.stdout);
  add('Guard self-test', blocked ? 'pass' : 'fail', blocked ? 'reading .env is denied' : `guard did not deny .env (${selfTest.stderr || selfTest.stdout || 'no output'})`, 'Check node is on PATH for Claude Code');
}

// --- Reels (gtm profile only; warnings, never failures) -----------------------------
if (profiles.has('gtm')) {
  const { findFfmpeg } = await import('./lib/ffmpeg.mjs');
  try {
    const f = findFfmpeg();
    add('ffmpeg', 'pass', `${f.ffmpeg}, ${f.ffprobe}`);
  } catch (e) {
    add('ffmpeg', 'warn', `${e.message} (needed by /forge:reel)`, 'brew install ffmpeg, or set HYPERFRAMES_FFMPEG_PATH and HYPERFRAMES_FFPROBE_PATH');
  }
  const venv = path.join(os.homedir(), '.cache/forge/reel-venv');
  const py = process.env.HYPERFRAMES_PYTHON || path.join(venv, 'bin/python');
  const k = fs.existsSync(py) ? run(py, ['-c', 'import kokoro_onnx, soundfile']) : { ok: false };
  add('Reel voice (kokoro)', k.ok ? 'pass' : 'warn', k.ok ? `kokoro-onnx and soundfile in ${py}` : 'kokoro-onnx / soundfile not found (needed by hyperframes tts)', `uv venv ${venv} && uv pip install --python ${venv} kokoro-onnx soundfile`);
  let hf = null;
  if (claude) {
    const list = run(claude, ['plugin', 'list', '--json']);
    try {
      hf = list.ok ? JSON.parse(list.out).find((p) => String(p.id).startsWith('hyperframes@')) : null;
    } catch {
      /* ignore */
    }
  }
  add('HyperFrames', hf ? 'pass' : 'warn', hf ? `${hf.id} ${hf.version ?? ''}`.trim() : 'hyperframes plugin not installed', './install.sh --profile gtm (in the Forge repo)');
}

// --- Vendored skills (only when running from the Forge repo) ---------------------------
const repoRoot = path.resolve(PLUGIN_ROOT, '..', '..');
const manifest = path.join(repoRoot, 'vendor/vendor.json');
if (fs.existsSync(manifest)) {
  const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const lock = fs.existsSync(path.join(repoRoot, 'vendor/vendor.lock.json')) ? JSON.parse(fs.readFileSync(path.join(repoRoot, 'vendor/vendor.lock.json'), 'utf8')) : {};
  const wanted = m.vendors.filter((v) => v.plugins.some((p) => profiles.has(p.profile)));
  const missing = wanted.filter((v) => !fs.existsSync(path.join(repoRoot, 'vendor', v.name)) || !lock[v.name]);
  add('Vendored skills', missing.length ? 'warn' : 'pass', missing.length ? `not vendored yet: ${missing.map((v) => v.name).join(', ')}` : `${wanted.length} pinned repos present for ${[...profiles].join(',')}`, 'node scripts/sync-vendor.mjs (in the Forge repo), then commit');
}

let trackerType = 'local';
try {
  trackerType = JSON.parse(fs.readFileSync(path.join(projectDir, '.forge/config.json'), 'utf8')).tracker?.type ?? 'local';
} catch {
  /* not initialised */
}
if (trackerType === 'jira') add('Jira (Atlassian MCP)', 'manual', 'checked by the doctor skill with the Atlassian MCP tools', 'Connect the Atlassian connector (claude.ai Settings > Connectors) or `claude mcp add` the Atlassian remote MCP server');
else if (trackerType === 'github') add('Tracker', gh.missing ? 'fail' : 'pass', gh.missing ? 'tracker is github but gh is not installed' : 'GitHub Issues via gh', 'brew install gh && gh auth login');
else add('Tracker', 'pass', 'local backlog/ (no external tracker needed)');

// --- Output ------------------------------------------------------------------------
const icon = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', skip: 'SKIP', manual: 'TODO' };
if (asJson) console.log(JSON.stringify({ projectDir, profiles: [...profiles], results }, null, 2));
else {
  console.log(`Forge doctor - ${projectDir} - profiles: ${[...profiles].join(', ')}\n`);
  for (const r of results) console.log(`${icon[r.status].padEnd(5)} ${r.area.padEnd(20)} ${r.detail}${r.status === 'pass' || r.status === 'skip' || !r.fix ? '' : `\n${' '.repeat(27)}fix: ${r.fix}`}`);
  const fails = results.filter((r) => r.status === 'fail').length;
  console.log(`\n${fails ? `${fails} failing check(s).` : 'No failing checks.'}`);
}
process.exit(results.some((r) => r.status === 'fail') ? 1 : 0);
