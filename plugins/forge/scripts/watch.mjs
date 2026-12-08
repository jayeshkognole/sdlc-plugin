#!/usr/bin/env node
// Playwright watchdog for /forge:watch. Run it in the background (Bash run_in_background).
//   node watch.mjs [--project dir] [--trigger change|timer|both] [--interval 15] [--once] [--max-attempts 3]
//   node watch.mjs --reset              clear attempt counters after a human takes over
//
// It loops quietly while e2e tests pass. It EXITS when attention is needed, so Claude is re-invoked:
//   exit 1  real failure  -> report at .forge/watch/failure.json (Claude: reproduce, red test, fix, PR)
//   exit 3  escalate      -> the same failure survived max attempts (Claude: stop, comment on Jira, tell the human)
//   exit 0  --once run passed
//   exit 2  setup error
// Failures that pass on an immediate retry are treated as flaky: quarantined in .forge/watch/quarantine.json, not "fixed".
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { loadConfig } from '../hooks/core/common.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const projectDir = path.resolve(opt('--project', process.env.CLAUDE_PROJECT_DIR || process.cwd()));
const cfg = loadConfig(projectDir);
const trigger = opt('--trigger', cfg.watchdog.trigger);
const intervalMs = Number(opt('--interval', cfg.watchdog.intervalMinutes)) * 60_000;
const maxAttempts = Number(opt('--max-attempts', cfg.watchdog.maxAttempts));
const once = args.includes('--once');
const watchDir = path.join(projectDir, '.forge/watch');
const statePath = path.join(watchDir, 'state.json');
const jsonReport = path.join(watchDir, 'last-run.json');
fs.mkdirSync(watchDir, { recursive: true });

const readJson = (f, d) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return d;
  }
};
const writeJson = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
const log = (m) => console.log(`[forge-watch ${new Date().toISOString()}] ${m}`);

if (args.includes('--reset')) {
  writeJson(statePath, { attempts: {}, lastPass: null });
  log('attempt counters reset');
  process.exit(0);
}

function runE2E(extra = []) {
  const [cmd, ...base] = cfg.e2e.command.split(/\s+/);
  const r = spawnSync(cmd, [...base, '--reporter=line,json', ...extra], {
    cwd: projectDir,
    encoding: 'utf8',
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: jsonReport, CI: '1' },
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.error) return { setupError: r.error.message };
  return { status: r.status, output: `${r.stdout}\n${r.stderr}`.slice(-20000), report: readJson(jsonReport, null) };
}

function failures(report) {
  const out = [];
  const walk = (suite, titles) => {
    for (const s of suite.suites ?? []) walk(s, [...titles, s.title].filter(Boolean));
    for (const spec of suite.specs ?? []) {
      if (spec.ok) continue;
      for (const t of spec.tests ?? []) {
        const last = t.results?.[t.results.length - 1];
        if (!last || ['passed', 'skipped'].includes(last.status)) continue;
        out.push({
          id: `${spec.file}:${spec.line} ${[...titles, spec.title].join(' > ')} [${t.projectName ?? ''}]`,
          file: spec.file,
          line: spec.line,
          title: [...titles, spec.title].join(' > '),
          project: t.projectName,
          status: last.status,
          error: (last.error?.message ?? last.errors?.[0]?.message ?? '').slice(0, 4000),
          attachments: (last.attachments ?? []).filter((a) => a.path).map((a) => ({ name: a.name, path: path.relative(projectDir, a.path) })),
        });
      }
    }
  };
  if (report) walk(report, []);
  return out;
}

function cycle() {
  const branch = spawnSync('git', ['-C', projectDir, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const first = runE2E();
  if (first.setupError) {
    log(`cannot run "${cfg.e2e.command}": ${first.setupError}`);
    process.exit(2);
  }
  if (first.status === 0) {
    const st = readJson(statePath, { attempts: {} });
    writeJson(statePath, { attempts: {}, lastPass: new Date().toISOString(), resolved: Object.keys(st.attempts ?? {}) });
    log('e2e green');
    return 'pass';
  }
  let failed = failures(first.report);
  if (!failed.length) {
    writeJson(path.join(watchDir, 'failure.json'), { at: new Date().toISOString(), branch, kind: 'run-error', output: first.output });
    log('e2e run errored without test results (config/build problem). See .forge/watch/failure.json');
    return 'fail';
  }
  // retry failing tests once to separate flaky from real
  const retry = runE2E(['--last-failed']);
  const stillFailing = new Set(failures(retry.report).map((f) => f.id));
  const flaky = retry.status === 0 ? failed : failed.filter((f) => !stillFailing.has(f.id));
  if (flaky.length) {
    const q = readJson(path.join(watchDir, 'quarantine.json'), []);
    for (const f of flaky) if (!q.some((x) => x.id === f.id)) q.push({ id: f.id, firstSeen: new Date().toISOString(), error: f.error.slice(0, 500) });
    writeJson(path.join(watchDir, 'quarantine.json'), q);
    log(`${flaky.length} flaky test(s) quarantined (reported, not deleted)`);
  }
  failed = failed.filter((f) => !flaky.includes(f));
  if (!failed.length) return 'pass';

  const signature = crypto.createHash('sha1').update(failed.map((f) => f.id).sort().join('\n')).digest('hex').slice(0, 12);
  const st = readJson(statePath, { attempts: {} });
  st.attempts ??= {};
  st.attempts[signature] = (st.attempts[signature] ?? 0) + 1;
  writeJson(statePath, st);
  const attempt = st.attempts[signature];
  const escalate = attempt > maxAttempts;
  writeJson(path.join(watchDir, 'failure.json'), { at: new Date().toISOString(), branch, signature, attempt, maxAttempts, escalate, failures: failed, output: first.output });
  log(`${failed.length} failing e2e test(s); signature ${signature}; attempt ${attempt}/${maxAttempts}${escalate ? ' -> ESCALATE to human' : ''}`);
  return escalate ? 'escalate' : 'fail';
}

function finish(result) {
  if (result === 'fail') process.exit(1);
  if (result === 'escalate') process.exit(3);
}

let result = cycle();
if (once) {
  finish(result);
  process.exit(0);
}
finish(result);

let timer = null;
let running = false;
const schedule = (why, delay) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (running) return;
    running = true;
    log(`run (${why})`);
    result = cycle();
    running = false;
    finish(result);
  }, delay);
};
if (trigger === 'change' || trigger === 'both') {
  const ignore = /(^|\/)(node_modules|\.git|\.forge|test-results|playwright-report|coverage|dist|build|\.next|reports)(\/|$)/;
  fs.watch(projectDir, { recursive: true }, (_e, file) => {
    if (!file || ignore.test(String(file).split(path.sep).join('/'))) return;
    schedule(`change: ${file}`, 3000);
  });
}
if (trigger === 'timer' || trigger === 'both') setInterval(() => schedule('timer', 0), intervalMs);
log(`watching (${trigger}${trigger !== 'change' ? `, every ${intervalMs / 60000} min` : ''}); exits when a real failure needs attention`);
