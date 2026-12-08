---
name: watch
description: Start or handle the background Playwright watchdog that reruns e2e tests on file changes and/or a timer, quarantines flaky tests, and on a real regression reproduces it, writes a failing test, fixes it on a forge/fix-e2e-* branch and opens a PR - escalating to the human after 3 failed fix attempts (the 4th failing run with the same signature exits 3). Use when the user wants continuous e2e protection or the watchdog reports a failure.
---

# Forge watch

`FORGE` = two folders above this skill's base directory. Settings: `.forge/config.json` -> `e2e.command`, `watchdog.trigger` (change | timer | both), `intervalMinutes`, `maxAttempts`.

## Start
Run in the background (Bash with `run_in_background: true`):
`node "$FORGE/scripts/watch.mjs"`
It stays quiet while tests pass and EXITS when attention is needed; you are notified when it exits.

## On exit
- **exit 0** (`--once` passed): report green.
- **exit 2**: setup problem (Playwright missing, bad command). Suggest `/forge:doctor`.
- **exit 1, real failure**: read `.forge/watch/failure.json` (failing tests, errors, trace/screenshot/video paths).
  1. Never work on main. `git switch -c forge/fix-e2e-<short>` from the base branch (or continue the existing fix branch for the same signature).
  2. Reproduce: `npx playwright test <file>:<line>`; inspect the trace (`npx playwright show-trace <path>` or read the attachments).
  3. Root cause with `superpowers:systematic-debugging`. Do not guess.
  4. Write a failing test that captures the root cause at the lowest sensible level (unit/integration), run it red, commit `test(fix-e2e): red` (fix-e2e branches have no ticket key, so the signed red run is not required; still show the failing output in the PR).
  5. Fix, run the FULL suite green, commit `fix(fix-e2e): green`. Existing tests stay protected; never edit the failing e2e test to make it pass unless the human approves.
  6. Push, open a PR with the trace summary, red and green output. Restart the watchdog.
- **exit 3, escalate** (same failure after `maxAttempts`): STOP fixing. Comment on the related ticket (if known; local tracker: add it to `backlog/KEY.md` Notes) with the failure summary, tell the human clearly, and append a discovery.md block `### e2e-<signature> - date` (Ask: regression; Result: escalated after N attempts). After the human takes over: `node "$FORGE/scripts/watch.mjs" --reset`.

## Flaky tests
Tests that fail then pass on immediate retry are listed in `.forge/watch/quarantine.json`. Report them; never delete them. Suggest a follow-up ticket.
