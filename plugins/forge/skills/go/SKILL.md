---
name: go
description: Build a Jira ticket after the human GO - gate check, forge/KEY branch, plan, red tests first, minimum code to green, refactor, quality gates (changed-line coverage, mutation score, security, design, Playwright + axe), PR with evidence, Jira transition and ledger. Use when the human types "GO KEY" or "/forge:go KEY", or a ticket's brainstorm is confirmed.
---

# Forge go KEY

`FORGE` = two folders above this skill's base directory. Follow the stages in order. If a stage fails, stop, report, and fix within the rules; never skip a stage.

## Stage 0 - Gate
- `node "$FORGE/scripts/forge.mjs" gate KEY`. Exit 1 -> STOP: tell the human the reason; nothing is implemented without a recorded GO (they type `GO KEY`).
- `node "$FORGE/scripts/doctor.mjs" --quick`. Failing checks that block this work (git, gh, Node) -> STOP with the fix.
- GO covers: the branch, tests and code inside the allowlist, pushing that branch, opening the PR, moving THIS Jira ticket. It does NOT cover: merging, pushing to main, widening access, editing existing tests, touching secrets, other tickets.

## Stage 1 - Branch
- Working tree must be clean (`git status --porcelain` empty) else STOP and ask.
- `git fetch` then `git switch -c forge/KEY-<short-kebab-name> origin/<baseBranch>` (base from `.forge/config.json`). Commit `brainstorm/KEY.md` and `.forge/go-log.jsonl` as `docs(KEY): brainstorm confirmed`.

## Stage 2 - Plan
- Use `superpowers:writing-plans` to write the plan into `## Plan` of brainstorm/KEY.md: AC -> tests -> files -> steps. Small steps, each testable.

## Stage 3 - Red
- Use `superpowers:test-driven-development`. Write tests from every acceptance criterion, covering the angles in `## Test plan` (unit + negative always; property-based for pure logic with fast-check/Hypothesis; integration against a real test DB; contract for APIs; security cases for auth/IDOR/injection; Playwright e2e + axe for UI journeys using mockup `data-testid`s; regression test for bugs).
- Run them. Every new test must FAIL, and fail for the expected reason (assertion, missing behaviour) - not a syntax/import/config error. Fix the test setup until that is true.
- If any new test passes before code exists, it tests nothing: rewrite it.
- Paste the failing output summary into `## Test evidence` (Red). Commit tests only: `test(KEY): red`.

## Stage 4 - Green
- Write the minimum code to pass. Run the WHOLE suite, not just new tests.
- Committed tests are protected: a hook asks the human before any edit. Do not weaken, skip (`.skip`, `xit`, `@pytest.mark.skip`), or delete tests, and do not update snapshots to hide failures. If a test is truly wrong, explain why and let the human approve; record it under `## Test changes approved`.
- Paste the green summary into `## Test evidence`. Commit `feat(KEY): green` (or `fix(KEY): green` for bugs).

## Stage 5 - Refactor
- Improve names, duplication, structure with the suite green after each step. Commit `refactor(KEY): ...` if anything changed.

## Stage 6 - Gates
- Run the suite with LCOV coverage, then mutation testing on changed files (Stryker `--mutate <changed files>` with the json reporter, or mutmut with `mutmut export-cicd-stats`).
- Security: run `/forge:secure` on the diff; note counts by severity.
- Design (UI changes): run the `impeccable` audit and `unslop` on changed screens; fix serious issues.
- E2E: run Playwright (+ axe checks); note the exit code.
- `node "$FORGE/scripts/gates.mjs" --key KEY --e2e-exit <code> --security high=<n>,critical=<n>`. Thresholds come from `.forge/config.json` (default 90% changed-line coverage, 70% mutation). Below threshold -> add meaningful tests (kill survived mutants) and rerun. Never lower thresholds yourself.
- Paste the gates table into `## Test evidence`.
- Use `superpowers:verification-before-completion` before claiming success.

## Stage 7 - PR and Jira
- Fill `## What changed`. Set frontmatter `status: built` and `pr:`.
- `git push -u origin forge/KEY-...`.
- PR body from `$FORGE/templates/pr-body.md` (Jira link, brainstorm link, GO by/at, AC -> tests table, red and green output, gates table, security summary, approved test/access changes). `gh pr create --base <baseBranch> --title "KEY: <summary>" --body-file <tmp file>`.
- Jira: comment with the PR link (`addCommentToJiraIssue`) and move to `jira.reviewTransition` from config (`getTransitionsForJiraIssue` -> `transitionJiraIssue`). Only this ticket.

## Stage 8 - Ledger
- Run `/forge:ledger KEY` (append the discovery.md block) and push it to the same PR as `docs(KEY): ledger`.

## Scope change
If at any point the work needs something outside the confirmed brainstorm (new behaviour, other files/areas, a different option): STOP, add the question to brainstorm/KEY.md, set `status: draft` and clear `confirmed_by`/`confirmed_at`, and ask the human for a new `GO KEY`.

## Never
Merge the PR, push to main, edit `.forge/*` control files or Claude settings, touch secrets, lower gates, or continue after a failed stage without telling the human.
