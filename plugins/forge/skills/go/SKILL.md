---
name: go
description: Build a ticket (local backlog, GitHub issue or Jira) after the human GO - gate check, pull the base branch, feature/KEY or bug/KEY branch, plan, red tests first (signed red run), minimum code to green, refactor, ./verify.sh (lint, types, build, coverage, mutation, e2e + axe, dependency audit, licences, secrets, SAST), PR with evidence, tracker update, discovery.md entry and spec.md sync. Use when the human types "GO KEY" or "/forge:go KEY", or a ticket's brainstorm is confirmed.
---

# Forge go KEY

> **Scale rule: assume at least 100,000 (1 lakh) users, many at once: no unbounded queries, no N+1, pagination and limits, timeouts, idempotent writes, safe migrations, a load or performance test for hot paths. Name the scale risk in the PR.**

`FORGE` = two folders above this skill's base directory. Run the stages in order. A failed stage: stop, report, fix within the rules; never skip one.

## Stage 0 - Gate
- `node "$FORGE/scripts/forge.mjs" gate KEY`. Exit 1 -> STOP and give the reason: nothing is built without a valid signed GO (the human types `GO KEY`). It also fails if GO'd sections of brainstorm/KEY.md changed after the GO.
- `node "$FORGE/scripts/doctor.mjs" --quick`. A failing check that blocks this work (git, Node) -> STOP with the fix.
- GO covers: the branch, tests and code inside the allowlist, pushing that branch, opening the PR, moving THIS ticket. Not: merging, pushing to main, widening access, editing existing tests, secrets, other tickets.

## Stage 1 - Branch
- `git status --porcelain` must be empty, else STOP and ask.
- Base: `--base <branch>` or the branch the user named, else `baseBranch` in `.forge/config.json` (default `main`). Local tracker: `forge.mjs ticket set KEY in-progress`.
- `git fetch origin && git switch <base> && git pull --ff-only` (no fast-forward -> STOP and ask). Then `git switch -c <type>/KEY-<2-3-word-kebab>`: `bug` for bugs, `feature` for features/chores (from the ticket type, else ask). E.g. `feature/PROJ-123-export-invoices-csv`.
- Commit `brainstorm/KEY.md` and `.forge/go-log.jsonl`: `docs(KEY): brainstorm confirmed`.

## Stage 2 - Plan
Write `## Plan` in brainstorm/KEY.md as one table, no code or snippets (code is written in Red/Green):
`| step | AC | test (file :: name, angle) | production files |`
One row per AC (bugs: the reproduction first), in build order, each step small and testable. Add a row for the scale risk if a hot path is touched.

## Stage 3 - Red
- Use `superpowers:test-driven-development`. Write exactly the tests in `## Test plan` (one per AC at its stated level; variants as one parametrised test; extend existing test files first; e2e via mockup `data-testid`s). Do not add tests the plan does not list; more only when a Stage 6 gate needs them (uncovered changed lines, surviving mutants).
- Every new test must FAIL for the expected reason (assertion, missing behaviour), not a syntax/import/config error. A test that passes before the code exists tests nothing: rewrite it.
- `node "$FORGE/scripts/forge.mjs" red KEY`: refuses if the tests pass or never really ran (importing the module you are about to write is a valid red), else signs `.forge/red/KEY.json` with the hash of every new/changed test file. Refused -> fix the tests, rerun.
- Failing summary -> `## Test evidence` (Red). Commit only the tests and `.forge/red/KEY.json`: `test(KEY): red`. Do not touch the tests in between (hashes must match).

## Stage 4 - Green
- A hook blocks production code until a valid `test(KEY): red` commit exists.
- Minimum code to pass; run the WHOLE suite.
- Protected (a hook asks the human): committed tests; test/lint/coverage/mutation/type config and their package.json/pyproject sections; added `.skip`, `.only`, `xit`, `@pytest.mark.skip`, coverage/type/lint ignores. Never weaken, skip or delete tests or update snapshots to hide failures. A truly wrong test: explain, let the human approve, record under `## Test changes approved`.
- Green summary -> `## Test evidence`. Commit `feat(KEY): green` (`fix(KEY): green` for bugs).

## Stage 5 - Refactor
Names, duplication, structure; suite green after each step. Commit `refactor(KEY): ...` if anything changed.

## Stage 6 - Gates
- No `/forge:secure` here (human-triggered). verify.sh runs the scanners and reads any existing findings file in `reports/security/`.
- Design: if `mockups/ux.html` already covers the changed screens, or the change is a small UI tweak, skip `impeccable`/`unslop` (the human can run them anytime); verify.sh still runs e2e + axe. Only for a new or redesigned screen with no mockup: `impeccable` audit and `unslop`, fix serious issues (iOS/iPadOS: also `${CLAUDE_PLUGIN_ROOT}/skills/mockup/references/ios-hig.md`).
- `./verify.sh KEY` (project root): per package format, lint, types, build, unit + LCOV, mutation on changed files; then e2e + axe, dependency audit, licences, gitleaks, semgrep (new vs base), optional NFR; gates: changed-line coverage (90%), mutation (70%), no open high/critical, every required scanner ran, licences allowed. Exit 0 = pass. Logs: `.forge/reports/logs/KEY/`.
- Failing gate: fix the code or add meaningful tests (kill surviving mutants), rerun. `.forge/config.json` (thresholds, `security.ignore`, `licences.exceptions`, `verify.commands`) and `verify.sh` are human-owned: never lower, ignore or exclude yourself. False positive: explain; the human adds an ignore with reason and expiry. "not set up (required)": tell the human exactly what to add (see `/forge:doctor`).
- Gates table (`.forge/reports/KEY-gates.md`) -> `## Test evidence`.
- Use `superpowers:verification-before-completion` before claiming success.

## Stage 7 - PR and tracker
- `## What changed` in brainstorm/KEY.md: replace the agreed entry from brainstorm with what was built (files, migrations, flags, PR link). Frontmatter `status: built`, `pr:`.
- `git push -u origin <branch>`.
- PR body from `$FORGE/templates/pr-body.md` (ticket, brainstorm, GO by/at, AC -> tests table, red/green summary, gates table, approved test/access changes).
  - `gh` authenticated: `gh pr create --base <base> --title "KEY: <summary>" --body-file <file>`.
  - Else: give the human the compare link (from the push output, or `https://github.com/<owner>/<repo>/compare/<base>...<branch>?expand=1`), the title and the body in chat to paste. Set `pr:` once they share it.
- Tracker (`tracker.type`), this ticket only:
  - local: `forge.mjs ticket set KEY review`; PR link under `## Notes` in `backlog/KEY.md`.
  - github: `gh issue comment <n> --body "PR: <url>"`; `Closes #<n>` in the PR body.
  - jira: `addCommentToJiraIssue` with the PR link; move to `jira.reviewTransition` (`getTransitionsForJiraIssue` -> `transitionJiraIssue`).

## Stage 8 - Discovery
- `node "$FORGE/scripts/forge.mjs" discovery-entry KEY` prints the skeleton; fill its 5 lines from brainstorm/KEY.md, the PR and the tracker.
- APPEND to the end of `discovery.md` (a hook blocks edits to existing blocks). If KEY already has a block, append `### KEY - date (update)` with only the Result line.
- Commit `docs(KEY): discovery`, push. After merge: append an update block, `status: merged` (local tracker: `forge.mjs ticket set KEY done`).

## Stage 9 - Spec sync (last step)
- No `spec.md`: say once "no spec.md; run /forge:spec to start one" and stop.
- From brainstorm/KEY.md and the discovery entry, find the spec sections this ticket affects (Grep headings / `F-nn` / terms; read only those): features (3), journeys (4), screens (5), data (6), integrations (7), non-functional (8), security (9), stack decisions (10), operations (11), open questions (13).
- Update in place to describe the app as it is now:
  - new feature: next `F-nn` with trigger/inputs/outputs/states and ACs (`AC-nn.m`), tagged `(KEY)`.
  - changed behaviour or decision: rewrite it, add `(changed by KEY: <reason>)`; never leave old and new both standing.
  - resolved open questions: move the answer to its section, remove from 13.
  - bug restoring specified behaviour: no section change.
- Append to `## 14. Change log` (create if missing): `KEY - date - sections changed - what and why - brainstorm/KEY.md` (or `no spec change`).
- Never touch approval frontmatter (`*_status`, `*_approved_by`, `*_approved_at`). Commit `docs(KEY): spec`, push.

## Scope change
Work needs anything outside the confirmed brainstorm (new behaviour, other areas, another option, anything in `## Non-goals` / `## Alternatives rejected`): STOP, add the question to brainstorm/KEY.md, set `status: draft`, clear `confirmed_by`/`confirmed_at`, ask for a new `GO KEY`.

## Never
Merge the PR, push to main, edit `.forge/*` control files or Claude settings, touch secrets, lower gates, or continue after a failed stage without telling the human.
