---
name: go
description: Build one ticket, or several together on one branch with one commit (local backlog, GitHub issue or Jira), after the human GO - gate check, pull the base branch, feature/KEY or bug/KEY branch (in its own git worktree, removed after the push, when `worktree: true`), plan, red tests first (signed red run), minimum code to green, refactor, human review until OK, discovery.md entry and spec.md sync, full test run, ONE commit, ./verify.sh (lint, types, build, coverage, mutation, e2e + axe, dependency audit, licences, secrets, SAST), push (no PR), tracker update. With `cost: full` in .forge/config.json: the complete flow instead (stage commits, /forge:secure, design audit, PR, tracker at start and PR). Use when the human types "GO KEY" / "GO KEY1 KEY2" or "/forge:go KEY [KEY...]", or a ticket's brainstorm is confirmed.
---

# Forge go KEY [KEY...]

> **Scale rule: assume at least 100,000 (1 lakh) users, many at once: no unbounded queries, no N+1, pagination and limits, timeouts, idempotent writes, safe migrations, a load or performance test for hot paths. Name the scale risk in the PR.**

`FORGE` = two folders above this skill's base directory. Run the stages in order. A failed stage: stop, report, fix within the rules; never skip one.

Cost mode: Stage 0's `gate` output has `cost` (from `.forge/config.json`, human-owned). `full` -> after Stage 0, read `references/full.md` (next to this file) and follow its stages instead of Stages 1-8 and "Never" below. `lean` (default) -> this file only, as written.

Models (both modes): Stage 0's `gate` output has `models` (`test`, `implement`; from `.forge/config.json`, human-owned). `models` holds the resolved alias (config may say `opus-5.5`; show any `modelWarnings` to the human once). Subagents: stages run one after another, so do every stage yourself in this session. Spawn a subagent only for work that is independent and truly parallel (e.g. separate tickets' test files with no shared code); then one per independent unit, `model` = the stage's value, prompt = the brainstorm/KEY.md path, the stage rules and the worktree path; check results yourself. If a stage's model is not `inherit`, tell the human once "stage model X applies only to parallel subagents; set /model for this session". `test` covers Stage 3 (writing the red tests) and every test run / fix of tests; `implement` covers Stages 4-5. Human review, commits, verify and pushes stay in this session. The subagent obeys every rule here (hooks apply to it too).
Thinking effort (both modes): `gate` also returns `effort` (`test`, `implement`: inherit | low | medium | high | xhigh | max; show any `effortWarnings` once). When a parallel subagent runs the stage, pass the value as the Agent tool's `effort` (omit it for `inherit`). Never spawn a subagent just to apply an effort or model; tell the human to set it in the session.

Commits (lean): exactly ONE, in Stage 8, after the human approves the changes and the full test suite passes. No `git add` / `git commit` in any other stage.

## Several tickets at once (`/forge:go APP-1 APP-2 ...`, or the human typed `GO APP-1 APP-2`)
Build them together on one branch, with one review, one test run, one commit, one verify and one push. Every stage below runs for all of them; where it says KEY, do it for each KEY:
- Stage 0: `forge.mjs gate APP-1 APP-2` (every ticket needs its own valid GO). Tickets that conflict (one's non-goal is another's goal, incompatible decisions): STOP and ask which to drop.
- Stage 1: branch `<type>/APP-1-APP-2-<2-3-word-kebab>` (keys first, in order; `bug` only if all are bugs). Status may list each ticket's brainstorm files.
- Stage 2: one `## Plan` per brainstorm/KEY.md, rows only for that ticket's ACs; note shared files once, in the first ticket's plan.
- Stage 3: per ticket, in order: write ONLY that ticket's tests, then `forge.mjs red KEY` (tests already signed for another ticket on the branch are excluded). All red runs before any production code: a hook blocks code until every ticket on the branch has signed red evidence.
- Stage 4-5: build the code for all tickets together; the whole suite stays green.
- Stage 6: one review covering every ticket (AC -> test table grouped by ticket).
- Stage 7: `## What changed` and a discovery entry per ticket; one spec sync for all.
- Stage 8: one commit `feat(APP-1,APP-2): <summary>` (scope = every key on the branch; `fix(...)` only if all are bugs); `./verify.sh APP-1` once (the first key names the report); one push; tracker update per ticket.
- Scope change in one ticket: drop it from this run only with the human's OK (they reconfirm the rest); otherwise reopen it as below.

## Stage 0 - Gate
- `node "$FORGE/scripts/forge.mjs" gate KEY`. Exit 1 -> STOP and give the reason: nothing is built without a valid signed GO (the human types `GO KEY`). It also fails if GO'd sections of brainstorm/KEY.md changed after the GO.
- `node "$FORGE/scripts/doctor.mjs" --quick`. A failing check that blocks this work (git, Node) -> STOP with the fix.
- GO covers: the branch, tests and code inside the allowlist, one commit, pushing that branch, moving THIS ticket. Not: opening a PR, merging, pushing to main, widening access, editing existing tests, secrets, other tickets.

## Stage 1 - Branch
- `git status --porcelain` may list only `brainstorm/KEY.md` and `backlog/KEY.md` (the uncommitted brainstorm); anything else -> STOP and ask.
- Base: `--base <branch>` or the branch the user named, else `baseBranch` in `.forge/config.json` (default `main`). Local tracker: `forge.mjs ticket set KEY in-progress`.
- Branch name `<type>/KEY-<2-3-word-kebab>`: `bug` for bugs, `feature` for features/chores (from the ticket type, else ask). E.g. `feature/PROJ-123-export-invoices-csv`.
- `worktree: true` in `.forge/config.json` (default for new projects):
  - `node "$FORGE/scripts/forge.mjs" worktree add <branch> --base <base>`. It fetches the base, creates `.forge/worktrees/<branch>` on a new branch from `origin/<base>`, and copies in brainstorm/KEY.md, backlog/KEY.md and any uncommitted Forge control files. Exit 1 -> STOP and show the reason.
  - `cd` into the worktree it prints and stay there for every later stage. Install dependencies there (the project's own command: `npm ci`, `pnpm i --frozen-lockfile`, `uv sync`, ...). Pass `--project <worktree>` to every `forge.mjs` call and run `./verify.sh` from the worktree. Never edit files of the main checkout while building.
- `worktree: false`: `git fetch origin && git switch <base> && git pull --ff-only` (no fast-forward -> STOP and ask), then `git switch -c <branch>`. The uncommitted brainstorm files move with you.
- Either way, do not commit the brainstorm files yet.

## Stage 2 - Plan
Write `## Plan` in brainstorm/KEY.md as one table, no code or snippets (code is written in Red/Green):
`| step | AC | test (file :: name, angle) | production files |`
One row per AC (bugs: the reproduction first), in build order, each step small and testable. Add a row for the scale risk if a hot path is touched.

## Stage 3 - Red
- Use `superpowers:test-driven-development`. Write exactly the tests in `## Test plan` (one per AC at its stated level; variants as one parametrised test; extend existing test files first; e2e via mockup `data-testid`s). Do not add tests the plan does not list; more only when a Stage 6 gate needs them (uncovered changed lines, surviving mutants).
- Every new test must FAIL for the expected reason (assertion, missing behaviour), not a syntax/import/config error. A test that passes before the code exists tests nothing: rewrite it.
- `node "$FORGE/scripts/forge.mjs" red KEY`: refuses if the tests pass, never really ran (importing the module you are about to write is a valid red), or production code has already changed; else signs a `red_record` frontmatter field in brainstorm/KEY.md with the hash of every new/changed test file. Refused -> fix the tests, rerun.
- Failing summary -> `## Test evidence` (Red). No commit. From now on the signed tests are locked (a hook asks the human before any edit).

## Stage 4 - Green
- A hook blocks production code until valid signed red evidence (`red_record` in brainstorm/KEY.md) exists.
- Minimum code to pass; run the WHOLE suite.
- Protected (a hook asks the human): committed tests; test/lint/coverage/mutation/type config and their package.json/pyproject sections; added `.skip`, `.only`, `xit`, `@pytest.mark.skip`, coverage/type/lint ignores. Never weaken, skip or delete tests or update snapshots to hide failures. A truly wrong test: explain, let the human approve, record under `## Test changes approved`.
- Green summary -> `## Test evidence`. No commit.

## Stage 5 - Refactor
Names, duplication, structure; suite green after each step. No commit.

## Stage 6 - Human review
- Show the human: `git status --short` and `git diff --stat` (untracked files listed too), the AC -> test table, the red/green summary, and anything notable (migrations, flags, new dependencies, scale risk).
- Ask: "Review the changes. Reply OK to finalise, or tell me what to change." Apply requested changes (within the GO; else Scope change), suite green again, show the update, ask again. Loop until the human says OK.
- Nothing is committed, pushed or verified before the OK.

## Stage 7 - Docs
- `## What changed` in brainstorm/KEY.md: replace the agreed entry from brainstorm with what was built (files, migrations, flags, branch). Frontmatter `status: built`.
- Discovery: `node "$FORGE/scripts/forge.mjs" discovery-entry KEY` prints the skeleton; fill its 5 lines from brainstorm/KEY.md and the tracker. APPEND to the end of `discovery.md` (a hook blocks edits to existing blocks). If KEY already has a block, append `### KEY - date (update)` with only the Result line.
- Spec sync (see below).
- Local tracker: `forge.mjs ticket set KEY review`; branch name under `## Notes` in `backlog/KEY.md`.

## Stage 8 - Test, commit, verify, push
1. Run the WHOLE test suite once. Any failure -> fix, show the human what changed, rerun. Do not commit on red.
2. All green -> ONE commit with everything (tests, code, brainstorm/KEY.md, discovery.md, spec.md, backlog/KEY.md; never create other evidence or report files): `git add -A && git commit -m "feat(KEY): <summary>"` (`fix(KEY): ...` for bugs).
3. `./verify.sh KEY` (gates below). Failing gate -> fix, rerun the whole suite, `git commit --amend --no-edit` (still one commit), rerun verify.sh. Repeat until exit 0.
4. Only after verify passes: `git push -u origin <branch>`. No PR: give the human the compare link (from the push output, or `https://github.com/<owner>/<repo>/compare/<base>...<branch>?expand=1`) and the PR body from `$FORGE/templates/pr-body.md` in case they open one.
5. Remote tracker (`tracker.type`), this ticket only (local was done in Stage 7):
   - github: `gh issue comment <n> --body "Branch: <url>"`.
   - jira: `addCommentToJiraIssue` with the branch link; move to `jira.reviewTransition` (`getTransitionsForJiraIssue` -> `transitionJiraIssue`).
6. Worktree mode, after the push: `cd` back to the main checkout, then `node "$FORGE/scripts/forge.mjs" worktree remove <branch>`. It refuses (and keeps the worktree) if the branch is unpushed or has uncommitted changes; it drops the main checkout's uncommitted copies of this ticket's brainstorm/backlog files (now committed on the branch) and keeps the local branch. Review fixes later: `worktree add <branch>` again reuses the pushed branch.
7. After the human merges: append a discovery update block, `status: merged` (local tracker: `forge.mjs ticket set KEY done`); these go in with the next ticket's commit.

### Verify gates (step 3)
- No `/forge:secure` here (human-triggered). verify.sh runs the scanners and reads any existing findings file in `reports/security/`.
- Design: if `mockups/ux.html` already covers the changed screens, or the change is a small UI tweak, skip `impeccable`/`unslop` (the human can run them anytime); verify.sh still runs e2e + axe. Only for a new or redesigned screen with no mockup: `impeccable` audit and `unslop`, fix serious issues (iOS/iPadOS: also `${CLAUDE_PLUGIN_ROOT}/skills/mockup/references/ios-hig.md`).
- `./verify.sh KEY` (project root): per package format, lint, types, build, unit + LCOV, mutation on changed files; then e2e + axe, dependency audit, licences, gitleaks, semgrep (new vs base), optional NFR; gates: changed-line coverage (90%), mutation (70%), no open high/critical, every required scanner ran, licences allowed. Exit 0 = pass. Logs: `.forge/reports/logs/KEY/`.
- Failing gate: fix the code or add meaningful tests (kill surviving mutants), rerun. `.forge/config.json` (thresholds, `security.ignore`, `licences.exceptions`, `verify.commands`) and `verify.sh` are human-owned: never lower, ignore or exclude yourself. False positive: explain; the human adds an ignore with reason and expiry. "not set up (required)": tell the human exactly what to add (see `/forge:doctor`).
- Gates summary (pass/fail per gate, from verify.sh output) -> `## Test evidence` in brainstorm/KEY.md (amend it into the commit). Do not save a separate report file.
- Use `superpowers:verification-before-completion` before claiming success.

### Spec sync (Stage 7)
- No `spec.md`: say once "no spec.md; run /forge:spec to start one" and stop.
- From brainstorm/KEY.md and the discovery entry, find the spec sections this ticket affects (Grep headings / `F-nn` / terms; read only those): features (3), journeys (4), screens (5), data (6), integrations (7), non-functional (8), security (9), stack decisions (10), operations (11), open questions (13).
- Update in place to describe the app as it is now:
  - new feature: next `F-nn` with trigger/inputs/outputs/states and ACs (`AC-nn.m`), tagged `(KEY)`.
  - changed behaviour or decision: rewrite it, add `(changed by KEY: <reason>)`; never leave old and new both standing.
  - resolved open questions: move the answer to its section, remove from 13.
  - bug restoring specified behaviour: no section change.
- Append to `## 14. Change log` (create if missing): `KEY - date - sections changed - what and why - brainstorm/KEY.md` (or `no spec change`).
- Never touch approval frontmatter (`*_status`, `*_approved_by`, `*_approved_at`). No separate commit: it goes in the Stage 8 commit.

## Scope change
Work needs anything outside the confirmed brainstorm (new behaviour, other areas, another option, anything in `## Non-goals` / `## Alternatives rejected`): STOP, add the question to brainstorm/KEY.md, set `status: draft`, clear `confirmed_by`/`confirmed_at`, ask for a new `GO KEY`.

## Never
Commit before the human's OK or on a failing suite, make more than one commit, push before verify.sh passes, open or merge a PR, push to main, edit `.forge/*` control files or Claude settings, touch secrets, lower gates, or continue after a failed stage without telling the human.
