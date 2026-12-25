# /forge:reel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `/forge:reel`, a skill that turns notes plus generic web research into a short marketing reel (problems, market gaps, what to do), rendered locally with vendored HyperFrames, with hooks that stop reels being posted or committed.

**Architecture:** One SKILL.md drives the stages. Enforcement lives in a new hook module `core/reel-guard.mjs`, wired into `guard.mjs`. There are two small helper scripts (loudness, frame strip), a `.gitignore` addition in init, optional doctor checks and a vendor entry in the gtm profile.

**Tech Stack:** Node >= 22.20, no npm dependencies, node:test, ffmpeg/ffprobe (external), HyperFrames CLI v0.10.66 (npx, pinned by the vendored manifest).

**Spec:** `docs/superpowers/specs/2026-12-25-forge-reel-design.md`

## Global Constraints

- No npm dependencies in `plugins/forge/`. Node >= 22.20.
- Change files only with Edit/Write. Bash is for running commands, never for modifying files.
- Guards are active only when `.forge/allowed-paths` exists (`forgeEnabled`), like the existing guards.
- Reel media extensions: `.mp4 .mov .webm .wav .mp3 .m4a .png .jpg .gif`. Under `gtm/reels/`, anything inside `video/` or `out/` is media too.
- Committable under `gtm/reels/<topic>/`: `research.md`, `script.md`, `post.md` (plus `gtm/reels/notes/**` that isn't media).
- Blocked HyperFrames subcommands: `share publish cloud lambda cloudrun auth login events`, and `render` with `--file-issue`.
- Every HyperFrames call carries `HYPERFRAMES_NO_TELEMETRY=1` (the skill also sets `DO_NOT_TRACK=1`).
- Loudness target: −14 LUFS integrated, true peak ≤ −1 dBTP.
- Research: ≤ ~12 searches and 15 page reads per topic. Queries are generic, with no app name, spec feature names or note details.
- Never hand-edit `.claude-plugin/marketplace.json` or `THIRD_PARTY.md`. Run `node scripts/build-marketplace.mjs` instead.
- Commits on `feat/forge-reel` end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **`git add .` / `git add -A` / `git commit -a` with a rendered reel present but not gitignored** (for example, a project initialised before this change). These must still be denied, so the guard expands pathspecs against the working tree and doesn't rely only on the literal argument. Test in Task 1.
2. **A HyperFrames call hidden behind a wrapper** (`npx --yes hyperframes@0.10.66 share`, `node …/plugin-cli.mjs publish`, `bunx hyperframes cloud`). Must be denied. Test in Task 1.
3. **Telemetry env given via `env HYPERFRAMES_NO_TELEMETRY=1 npx hyperframes …` or `export … &&` earlier in the chain.** Must be allowed, not falsely blocked. Test in Task 1.
4. **Committing `research.md`/`post.md` beside media in the same folder.** The text files must stay allowed when named alone. Test in Task 1.
5. **Running `init` twice.** The reel `.gitignore` lines must appear once. Test in Task 2.

---

### Task 1: Reel guard (media in git, upload commands, telemetry)

**Files:**
- Create: `plugins/forge/hooks/core/reel-guard.mjs`
- Modify: `plugins/forge/hooks/guard.mjs` (import, then add `checkReelGuard(toolName, toolInput, ctx)` to the `combine([...])` list)
- Test: `tests/hooks.test.mjs` (append; use the existing `pre(dir, tool, input)` and `makeProject`, `write`, `sh` helpers)

**Interfaces:**
- Consumes: `parseShell`, `commandName` from `core/shell.mjs`; `allow`, `deny` from `core/common.mjs`; `ctx.projectDir`.
- Produces: `export function isReelMedia(relPath: string): boolean` and `export function checkReelGuard(toolName: string, input: object, ctx: {projectDir: string}): {decision, reason}`.

- [ ] **Step 1: Write the failing tests**

```js
test('reel guard: media under gtm/reels never reaches git', () => {
  const dir = makeProject();
  write(dir, 'gtm/reels/gaps/out/reel.mp4', 'x');
  write(dir, 'gtm/reels/gaps/video/index.html', 'x');
  write(dir, 'gtm/reels/gaps/research.md', 'x');
  write(dir, 'gtm/reels/gaps/post.md', 'x');
  assert.equal(pre(dir, 'Bash', { command: 'git add gtm/reels/gaps/out/reel.mp4' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add gtm/reels/gaps/video' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add .' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add -A' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'git add gtm/reels/gaps/research.md gtm/reels/gaps/post.md' }), 'allow');
  sh(dir, 'git', ['add', '-f', 'gtm/reels/gaps/out/reel.mp4']);
  assert.equal(pre(dir, 'Bash', { command: 'git commit -m "docs: x"' }), 'deny');
});

test('reel guard: hyperframes upload commands are denied', () => {
  const dir = makeProject();
  for (const c of ['npx --yes hyperframes@0.10.66 share', 'hyperframes publish', 'bunx hyperframes cloud deploy',
    'node skills/hyperframes/scripts/plugin-cli.mjs lambda', 'hyperframes auth', 'hyperframes login', 'hyperframes events',
    'hyperframes render --file-issue', 'hyperframes cloudrun'])
    assert.equal(pre(dir, 'Bash', { command: `HYPERFRAMES_NO_TELEMETRY=1 ${c}` }), 'deny', c);
});

test('reel guard: hyperframes needs telemetry off', () => {
  const dir = makeProject();
  assert.equal(pre(dir, 'Bash', { command: 'npx hyperframes check --json' }), 'deny');
  assert.equal(pre(dir, 'Bash', { command: 'HYPERFRAMES_NO_TELEMETRY=1 npx hyperframes check --json' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'env HYPERFRAMES_NO_TELEMETRY=1 hyperframes render' }), 'allow');
  assert.equal(pre(dir, 'Bash', { command: 'export HYPERFRAMES_NO_TELEMETRY=1 && hyperframes render' }), 'allow');
});

test('reel guard: off in non-Forge projects', () => {
  const dir = makeProject({ init: false });
  assert.equal(pre(dir, 'Bash', { command: 'hyperframes share' }), 'allow');
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test --test-name-pattern="reel guard" tests/hooks.test.mjs`
Expected: FAIL (the first three tests return `allow`).

- [ ] **Step 3: Implement `reel-guard.mjs`**

- `isReelMedia(rel)`: normalise to forward slashes. It's true when the path starts with `gtm/reels/` and either has a media extension or has a `video` or `out` path segment below the topic.
- Detecting HyperFrames: `commandName(argv).cmd` is `hyperframes`, or the cmd is `npx`/`bunx`/`pnpx` and the first non-flag arg matches `/^hyperframes(@|$)/`, or the cmd is `node` and an arg ends with `plugin-cli.mjs`. The subcommand is the first non-flag arg after that.
- Telemetry is considered on unless the segment's env assignments (as parsed by `parseShell`, or a leading `env` argv) or an earlier `export HYPERFRAMES_NO_TELEMETRY=1` in the same command set it to `1`. Deny with: `run HyperFrames with HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1`.
- `git add <specs>`: resolve the paths with `git ls-files --others --modified --exclude-standard -z -- <specs>` (or `.` for `-A`/`--all`/no specs with `-u`) in `ctx.projectDir`, then deny if any `isReelMedia`.
- `git commit`: check `git diff --cached --name-only -z`, plus `git diff --name-only -z` when `-a`/`--all` is given, plus any pathspecs after `--`. Deny with a message naming the first offending path and saying that reels are never committed.
- Use `execFileSync` with a 5 s timeout. If git fails, return `allow()` and leave the decision to the other guards.

- [ ] **Step 4: Wire it into `guard.mjs`, then run the tests**

Run: `node --test --test-name-pattern="reel guard" tests/hooks.test.mjs && npm test`
Expected: all PASS.

- [ ] **Step 5: Commit**

`git add plugins/forge/hooks/core/reel-guard.mjs plugins/forge/hooks/guard.mjs tests/hooks.test.mjs && git commit -m "feat(reel): guard blocks reel media in git, HyperFrames uploads and telemetry"`

---

### Task 2: Init ignores reel media

**Files:**
- Modify: `plugins/forge/scripts/init-project.mjs:148` (add a second `appendLines('.gitignore', ['gtm/reels/**/video/', 'gtm/reels/**/out/'], '# forge: reels stay local')`)
- Test: `tests/scripts.test.mjs`

- [ ] **Step 1: Failing test** `init adds reel ignores once`: run init twice on a fresh project, then assert that `.gitignore` contains `gtm/reels/**/video/` and `gtm/reels/**/out/` exactly once each (`split('\n').filter(l => l === '…').length === 1`).
- [ ] **Step 2:** `node --test --test-name-pattern="reel ignores" tests/scripts.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Add the `appendLines` call. `appendLines` is already idempotent; the test confirms it.
- [ ] **Step 4:** Run the same command again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(reel): init gitignores reel video and out folders`.

---

### Task 3: Loudness and frame-strip helpers

**Files:**
- Create: `plugins/forge/scripts/reel-loudness.mjs`, `plugins/forge/scripts/reel-frames.mjs`, `plugins/forge/scripts/lib/ffmpeg.mjs`
- Test: `tests/scripts.test.mjs` (skip these tests with `{ skip: !hasFfmpeg }` when `ffmpeg -version` fails)

**Interfaces:**
- `lib/ffmpeg.mjs`: `export function findFfmpeg(): {ffmpeg: string, ffprobe: string}`. It checks the `HYPERFRAMES_FFMPEG_PATH`/`HYPERFRAMES_FFPROBE_PATH` env vars, then PATH. It throws `Error('ffmpeg not found: install it or set HYPERFRAMES_FFMPEG_PATH')`.
- `reel-loudness.mjs <in.mp4> [out.mp4]`: by default the output is `<in>` with `.norm.mp4`. It prints one JSON line, `{"in":{"I":n,"TP":n},"out":{"I":n,"TP":n},"file":path}`, and exits 0. If ffmpeg is missing it exits 2 with the error above on stderr.
- `reel-frames.mjs <mp4> <t...> [--out strip.jpg]`: writes one horizontal strip JPG of the frames at the given seconds, prints its path, and exits 0.

- [ ] **Step 1: Failing tests**
  - `reel-loudness normalises to -14 LUFS`: generate a 3 s test clip with `ffmpeg -f lavfi -i sine=f=440:d=3 -f lavfi -i color=c=black:s=320x568:d=3 -shortest -c:v libx264 -c:a aac` in a temp dir and run the script. Assert `Math.abs(out.I + 14) <= 1` and `out.TP <= -1`.
  - `reel-loudness exits 2 without ffmpeg`: run with `PATH=''` and the env var unset. Assert status 2 and that stderr matches `/ffmpeg not found/`.
  - `reel-frames writes a strip`: run on the same clip with `0.5 1.5 2.5`. Assert the file exists and is larger than 0 bytes.
- [ ] **Step 2:** Run `node --test --test-name-pattern="reel-" tests/scripts.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Loudness is a two-pass `loudnorm`. Pass 1 uses `-af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null -` and parses the last `{…}` from stderr. Pass 2 uses `measured_I/TP/LRA/thresh/offset` with `linear=true` and `-c:v copy`. Then measure the output again with pass 1 to report the values. Frames use `-ss t -frames:v 1` for each timestamp into a temp dir, then `-filter_complex hstack=inputs=N`. Use `execFileSync` with a 120 s timeout.
- [ ] **Step 4:** Run the command again. Expected: PASS (or SKIP if there's no ffmpeg; say so in the task report).
- [ ] **Step 5:** Commit: `feat(reel): loudness and frame-strip helpers`.

---

### Task 4: Vendor HyperFrames (gtm)

**Files:**
- Modify: `vendor/vendor.json` (new entry after `hermes`). Then the generated files: `vendor/vendor.lock.json`, `vendor/hyperframes/**`, `.claude-plugin/marketplace.json`, `THIRD_PARTY.md`.
- Modify: `scripts/install.mjs` or wherever the gtm profile description lives (`grep -rn "gtm" scripts/install.mjs INSTALL.md`). Append "marketing reels (HyperFrames)".

Entry:
```json
{
  "name": "hyperframes",
  "repo": "heygen-com/hyperframes",
  "ref": "v0.10.66",
  "license": "Apache-2.0",
  "include": [".claude-plugin/plugin.json", "plugin.json", "LICENSE", "skills/hyperframes", "skills/hyperframes-cli", "skills/media-use"],
  "plugins": [{ "name": "hyperframes", "source": ".", "profile": "gtm" }]
}
```
If `v0.10.66` isn't a tag, use the commit sha of the v0.10.66 release.

- [ ] **Step 1:** Run `node scripts/sync-vendor.mjs --update hyperframes`. Expected: `vendor/hyperframes/` holds only the included paths.
- [ ] **Step 2:** Check that `vendor/hyperframes/skills/hyperframes/scripts/plugin-cli.mjs` reads `0.10.66` from the manifest: `grep -rn "0.10.66" vendor/hyperframes/plugin.json vendor/hyperframes/.claude-plugin/plugin.json`.
- [ ] **Step 3:** Run `node scripts/build-marketplace.mjs && claude plugin validate .`. Expected: valid. `THIRD_PARTY.md` lists hyperframes Apache-2.0.
- [ ] **Step 4: Stop for human review** (CLAUDE.md rule). Show `git diff --stat` and the full diff of every vendored `SKILL.md` and script. Wait for an OK.
- [ ] **Step 5:** After the OK, commit: `feat(reel): vendor HyperFrames v0.10.66 in the gtm profile`.

---

### Task 5: Doctor reel checks

**Files:**
- Modify: `plugins/forge/scripts/doctor.mjs` (a new block `if (profiles.has('gtm')) { … }` before the vendored-skills check)
- Test: `tests/scripts.test.mjs`

Checks are all `warn` on failure and never `fail`:
- **ffmpeg/ffprobe:** use `findFfmpeg` from Task 3. Fix: `brew install ffmpeg`, or set `HYPERFRAMES_FFMPEG_PATH`.
- **kokoro-onnx + soundfile:** run `${HYPERFRAMES_PYTHON || '~/.cache/forge/reel-venv/bin/python'} -c "import kokoro_onnx, soundfile"`. Fix: `uv venv ~/.cache/forge/reel-venv && uv pip install --python ~/.cache/forge/reel-venv kokoro-onnx soundfile`.
- **Pinned HyperFrames:** read `version` from the installed plugin's `plugin.json`, if found. Report it, or warn "hyperframes plugin not installed: ./install.sh --profile gtm".

- [ ] **Step 1: Failing test** `doctor gtm adds reel checks`: run `doctor.mjs --profile core,gtm --json --quick` on a temp project. Assert `results` has entries named `ffmpeg`, `Reel voice (kokoro)` and `HyperFrames`, each with status `pass` or `warn`. Also assert that `--profile core` has none of them.
- [ ] **Step 2:** Run `node --test --test-name-pattern="doctor gtm" tests/scripts.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement with the existing `add(name, status, detail, fix)`.
- [ ] **Step 4:** Run the command again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(reel): doctor checks for ffmpeg, kokoro and HyperFrames in gtm`.

---

### Task 6: The skill and docs

**Files:**
- Create: `plugins/forge/skills/reel/SKILL.md`
- Modify: `README.md` (add a `/forge:reel` row after the `/forge:launch` row at line 173, HyperFrames in the gtm plugin table near line 221, and `gtm/reels/<topic>/` in the paths table near line 293)
- Modify: `plugins/forge/skills/forge/SKILL.md` (router: add "reel / short video about problems or gaps → /forge:reel")

SKILL.md follows the format of `skills/launch/SKILL.md`: frontmatter `name: reel` and a description that starts "Short vertical marketing reel about the problems, market gaps and what to do in the app's space…" and ends "Nothing is posted or committed." After that come an inputs/outputs table, the 10 stages, the preflight and downloads rules, and the rules list. Copy these from the spec verbatim:
- the generic-query rule, with an example query;
- the traceability rule (no research id means the claim is cut);
- the script must be approved before render;
- the app is shown only if the brief says so;
- GSAP is copied into `video/assets/` and no CDN `<script src>` is used;
- the env prefix `HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1` on every call and no `hyperframes events`;
- check loop ≤ 5 rounds, review loop ≤ 3;
- `node ${CLAUDE_PLUGIN_ROOT}/scripts/reel-loudness.mjs` and `reel-frames.mjs` usage;
- the final report: reel path, frame strip, claim → source table, and the measured LUFS/TP.

- [ ] **Step 1:** Write SKILL.md and the README rows.
- [ ] **Step 2:** Run `claude plugin validate plugins/forge && npm test`. Expected: valid and all PASS.
- [ ] **Step 3: Dry run in the scratchpad.** In a copy of travel-test under `/private/tmp/claude-501/s/204942176044/scratchpad/`, run init, then try `git add -A` with a fake `gtm/reels/x/out/reel.mp4` through the guard (Task 1 behaviour). Confirm that `.gitignore` has the reel lines.
- [ ] **Step 4:** Commit: `feat(reel): /forge:reel skill, router entry and README`.

---

### Task 7: Version bump and final verification

**Files:** `plugins/forge/.claude-plugin/plugin.json` (bump 0.1.16 → 0.1.17), then run `node scripts/build-marketplace.mjs`.

- [ ] **Step 1:** Run `npm test && claude plugin validate . && claude plugin validate plugins/forge`. Expected: all pass. Paste the output.
- [ ] **Step 2:** Commit: `chore(reel): bump forge to 0.1.17`. Don't push unless the user asks.
