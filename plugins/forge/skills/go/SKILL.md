---
name: go
description: Build a ticket (local backlog, GitHub issue or Jira) after the human GO - gate check, pull the base branch, feature/KEY or bug/KEY branch, plan, red tests first (signed red run), minimum code to green, refactor, ./verify.sh (lint, types, build, coverage, mutation, e2e + axe, dependency audit, licences, secrets, SAST), PR with evidence, tracker update, discovery.md entry and spec.md sync. Use when the human types "GO KEY" or "/forge:go KEY", or a ticket's brainstorm is confirmed.
---

# Forge go KEY

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Plan and review against that load: no unbounded queries, no N+1, pagination and limits, timeouts, idempotent writes, safe migrations, and a load or performance test for hot paths. Name the scale risk in the PR.**

`FORGE` = two folders above this skill's base directory. Follow the stages in order. If a stage fails, stop, report, and fix within the rules; never skip a stage.

## Stage 0 - Gate
- `node "$FORGE/scripts/forge.mjs" gate KEY`. Exit 1 -> STOP: tell the human the reason; nothing is implemented without a valid, signed GO (they type `GO KEY`). It also fails if the GO'd sections of brainstorm/KEY.md changed after the GO.
- `node "$FORGE/scripts/doctor.mjs" --quick`. Failing checks that block this work (git, Node) -> STOP with the fix.
- GO covers: the branch, tests and code inside the allowlist, pushing that branch, opening the PR, moving THIS ticket in the tracker. It does NOT cover: merging, pushing to main, widening access, editing existing tests, touching secrets, other tickets.

## Stage 1 - Branch
- Working tree must be clean (`git status --porcelain` empty) else STOP and ask.
- Base branch: the one the user named (`/forge:go KEY --base <branch>` or in their message), else `baseBranch` in `.forge/config.json` (default `main`). Local tracker: `forge.mjs ticket set KEY in-progress`. **Before any change, pull the latest base**: `git fetch origin`, then `git switch <base>` and `git pull --ff-only` (if it cannot fast-forward, STOP and ask). Then create the branch from it: `git switch -c <type>/KEY-<2-3-word-kebab-description>`, where `<type>` is `bug` for a bug ticket and `feature` for a feature or chore (take it from the ticket type, else ask). The KEY is the ticket id (Jira id, GitHub `GH-n` or local `APP-n`). Examples: `feature/PROJ-123-export-invoices-csv`, `bug/PROJ-456-fix-cart-total`. Commit `brainstorm/KEY.md` and `.forge/go-log.jsonl` as `docs(KEY): brainstorm confirmed`.

## Stage 2 - Plan
- Use `superpowers:writing-plans` to write the plan into `## Plan` of brainstorm/KEY.md: AC -> tests -> files -> steps. Small steps, each testable.

## Stage 3 - Red
- Use `superpowers:test-driven-development`. Write tests from every acceptance criterion, covering the angles in `## Test plan` (unit + negative always; property-based for pure logic with fast-check/Hypothesis; integration against a real test DB; contract for APIs; security cases for auth/IDOR/injection; Playwright e2e + axe for UI journeys using mockup `data-testid`s; regression test for bugs).
- Run them. Every new test must FAIL, and fail for the expected reason (assertion, missing behaviour) - not a syntax/import/config error. Fix the test setup until that is true.
- If any new test passes before code exists, it tests nothing: rewrite it.
- Run `node "$FORGE/scripts/forge.mjs" red KEY`. It runs the unit tests, refuses if they pass or never really ran (syntax errors, missing dependencies, runner / config errors; importing the project module you are about to write is a valid red), and writes signed evidence `.forge/red/KEY.json` with the hash of every new or changed test file. If it refuses, fix the tests and rerun.
- Paste the failing output summary into `## Test evidence` (Red). Commit the tests and `.forge/red/KEY.json` only: `test(KEY): red`. Do not touch the tests between the red run and the commit (the hashes must match).

## Stage 4 - Green
- A hook blocks writing production code until a valid `test(KEY): red` commit exists: tests only, matching the signed red run.
- Write the minimum code to pass. Run the WHOLE suite, not just new tests.
- Committed tests are protected: a hook asks the human before any edit. So are test / lint / coverage / mutation / type-check config and their package.json / pyproject sections, and any added `.skip`, `.only`, `xit`, `@pytest.mark.skip`, coverage / type / lint ignore comments. Do not weaken, skip or delete tests, and do not update snapshots to hide failures. If a test is truly wrong, explain why and let the human approve; record it under `## Test changes approved`.
- Paste the green summary into `## Test evidence`. Commit `feat(KEY): green` (or `fix(KEY): green` for bugs).

## Stage 5 - Refactor
- Improve names, duplication, structure with the suite green after each step. Commit `refactor(KEY): ...` if anything changed.

## Stage 6 - Gates
- Security review first: `/forge:secure` on the diff. It writes `reports/security/<name>.findings.json`, which verify.sh reads (counts are never typed by hand).
- Design (UI changes): `impeccable` audit and `unslop` on changed screens; fix serious issues. For iOS / iPadOS UI, also check `${CLAUDE_PLUGIN_ROOT}/skills/mockup/references/ios-hig.md`.
- Run `./verify.sh KEY` (project root). Per package (React / Node / Python): format check, lint, type-check, build, unit tests with LCOV, mutation testing on changed files; then Playwright e2e + axe, dependency audit (npm / pnpm audit, pip-audit), dependency licences, secret scan (gitleaks), SAST (semgrep, new findings vs the base), optional NFR checks, and the gates: changed-line coverage (default 90%), mutation score (70%), no open high/critical, every required scanner ran, all licences allowed. Exit 0 = all pass. Logs: `.forge/reports/logs/KEY/`.
- A failing gate: fix the code or add meaningful tests (kill surviving mutants) and rerun. Never lower thresholds, ignore findings or exclude files yourself: `.forge/config.json` (thresholds, `security.ignore`, `licences.exceptions`, `verify.commands`) and `verify.sh` are human-owned. If a finding is a false positive, explain it and let the human add an ignore with a reason and an expiry.
- A step "not set up (required)": tell the human exactly what to add (script, tool config, scanner install from `/forge:doctor`).
- Paste the gates table (`.forge/reports/KEY-gates.md`) into `## Test evidence`.
- Use `superpowers:verification-before-completion` before claiming success.

## Stage 7 - PR and tracker
- Update `## What changed` in brainstorm/KEY.md from the planned entry to what was actually built (files, migrations, flags, PR link). Set frontmatter `status: built` and `pr:`.
- `git push -u origin <branch>` (the `feature/KEY-...` or `bug/KEY-...` branch from Stage 1).
- PR body from `$FORGE/templates/pr-body.md` (ticket link, brainstorm link, GO by/at, AC -> tests table, red and green output, gates table, security summary, approved test/access changes). 
  - If `gh` is installed and authenticated: `gh pr create --base <base> --title "KEY: <summary>" --body-file <file>`.
  - Otherwise (SSH/git only; SSH cannot create PRs, that is a GitHub API call): do not save the body to a file; take the "Create a pull request" link from the `git push` output (or build `https://github.com/<owner>/<repo>/compare/<base>...<branch>?expand=1` from `git remote get-url origin`), and tell the human: "Open this link and paste the description below." followed by the PR title and the full PR body printed in the chat. Set `pr:` once they give the PR number/URL.
- Tracker (`tracker.type` in config), only this ticket:
  - local: `forge.mjs ticket set KEY review`; add the PR link under `## Notes` in `backlog/KEY.md`.
  - github: `gh issue comment <n> --body "PR: <url>"` (and put `Closes #<n>` in the PR body).
  - jira: comment with the PR link (`addCommentToJiraIssue`) and move to `jira.reviewTransition` (`getTransitionsForJiraIssue` -> `transitionJiraIssue`).

## Stage 8 - Discovery (final step)
- Skeleton: `node "$FORGE/scripts/forge.mjs" discovery-entry KEY`. Fill 5 short lines from brainstorm/KEY.md, the PR and the tracker, e.g.:
  ```
  ### PROJ-123 - 2026-12-07
  Ask:       Export invoices as CSV from the billing page
  Confirmed: CSV only (no XLSX), current filters respected, max 50k rows
  Changed:   api/invoices/export.ts, ui/BillingTable.tsx, 14 tests added
  Result:    PR #87 opened; Jira -> In Review
  Detail:    brainstorm/PROJ-123.md
  ```
- APPEND to the end of `discovery.md` (append-only; a hook blocks edits to existing blocks). One block per ticket; if one exists, append `### KEY - date (update)` with only the Result line.
- Commit `docs(KEY): discovery` and push to the same PR. After merge, append an update block, set `status: merged` (and `forge.mjs ticket set KEY done` for the local tracker).

## Stage 9 - Spec sync (final step)
`spec.md` is the technical record of the whole application; keep it true after every ticket.
- If `spec.md` does not exist: say once "no spec.md; run /forge:spec to start one" and stop here.
- Read brainstorm/KEY.md (hypothesis, decisions, ACs, non-goals, what changed) and the discovery entry, then read spec.md. Find every section this ticket affects or contradicts: features (3), journeys (4), screens (5), data model (6), integrations (7), non-functional (8), security (9), tech stack decisions (10), operations (11), open questions (13).
- Update those sections in place so they describe the app as it is now:
  - new feature: add the next `F-nn` with trigger/inputs/outputs/states and its ACs (`AC-nn.m`) from the brainstorm; tag `(KEY)`.
  - changed behaviour or a changed decision (the thought process differs from what spec.md says): rewrite that part, add `(changed by KEY: <reason>)`; never leave both old and new as if both were true.
  - resolved open questions: move the answer into the right section and remove it from 13.
  - bugs that only restore specified behaviour: no section change.
- Append one line to `## 14. Change log` (create the section if missing): `KEY - date - sections changed - what and why - brainstorm/KEY.md`. Even for "no spec change", log `no spec change`.
- Never touch the frontmatter approval fields (`*_status`, `*_approved_by`, `*_approved_at`; a hook blocks it). The human reviews spec changes in the PR.
- Commit `docs(KEY): spec` and push to the same PR. This is the last step of /forge:go.

## Scope change
If at any point the work needs something outside the confirmed brainstorm (new behaviour, other files/areas, a different option, anything listed in `## Non-goals` or `## Alternatives rejected`): STOP, add the question to brainstorm/KEY.md, set `status: draft` and clear `confirmed_by`/`confirmed_at`, and ask the human for a new `GO KEY`.

## Never
Merge the PR, push to main, edit `.forge/*` control files or Claude settings, touch secrets, lower gates, or continue after a failed stage without telling the human.
