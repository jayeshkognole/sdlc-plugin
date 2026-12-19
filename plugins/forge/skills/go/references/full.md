# Forge go KEY - full mode (`cost: full`)

Accuracy first; token cost is accepted. Stages replace those in SKILL.md. Still applies from SKILL.md: the scale rule, Stage 0 (gate, doctor, what GO covers), "Several tickets at once" (except the commit rule), the Verify gates rules, Spec sync and Scope change. No evidence or report files are created: the red run is signed into brainstorm/KEY.md (`red_record`), gates and outputs go into `## Test evidence`.

Models: the "Models" rule in SKILL.md applies unchanged (`test` -> Stage 3 and test fixes, `implement` -> Stages 4-5).

Commits: one per stage, each `type(KEY): ...` (several tickets: scope `APP-1,APP-2`). Never on a failing suite (except `test(KEY): red`).

## Stage 1 - Branch
- `git status --porcelain` may list only `brainstorm/KEY.md` and `backlog/KEY.md`; anything else -> STOP and ask.
- Base and branch exactly as SKILL.md Stage 1.
- Tracker, start of work: local `forge.mjs ticket set KEY in-progress`; github `gh issue comment <n> --body "Started on <branch>"`; jira move to In Progress (`getTransitionsForJiraIssue` -> `transitionJiraIssue`) and comment the branch.
- Commit `brainstorm/KEY.md` (and `backlog/KEY.md`): `docs(KEY): brainstorm confirmed`.

## Stage 2 - Plan
- Use `superpowers:writing-plans` to write `## Plan` in brainstorm/KEY.md: AC -> tests -> files -> steps. Small steps, each testable. Name the scale risk and how it is tested.
- Commit `docs(KEY): plan`.

## Stage 3 - Red
- Use `superpowers:test-driven-development`. Write tests from every AC, covering every angle in `## Test plan`: unit + negative always; property-based for pure logic (fast-check / Hypothesis); integration against a real test DB; contract for APIs; security cases for auth / IDOR / injection; Playwright e2e + axe for UI journeys (mockup `data-testid`s); regression test for bugs; performance / load test for hot paths.
- Every new test must FAIL for the expected reason (assertion, missing behaviour), not a syntax / import / config error. A test that passes before the code exists tests nothing: rewrite it.
- `node "$FORGE/scripts/forge.mjs" red KEY` (signs `red_record` in brainstorm/KEY.md). Refused -> fix the tests, rerun.
- Failing summary -> `## Test evidence` (Red). Commit tests + brainstorm/KEY.md: `test(KEY): red`.

## Stage 4 - Green
- Minimum code to pass; run the WHOLE suite. Test protection as in SKILL.md Stage 4.
- Green summary -> `## Test evidence`. Commit `feat(KEY): green` (`fix(KEY): green` for bugs).

## Stage 5 - Refactor
Names, duplication, structure; suite green after each step. Commit `refactor(KEY): ...` if anything changed.

## Stage 6 - Gates
- Security review: run `/forge:secure` on the diff (writes `reports/security/forge-secure.findings.json`, read by verify.sh).
- Design: every UI change gets an `impeccable` audit and `unslop` on the changed screens; fix serious issues (iOS / iPadOS: also `${CLAUDE_PLUGIN_ROOT}/skills/mockup/references/ios-hig.md`).
- `./verify.sh KEY`; gate rules as in SKILL.md "Verify gates". Fix, commit `fix(KEY): <gate>` / `test(KEY): <gate>`, rerun until exit 0.
- Gates table (verify.sh output) -> `## Test evidence`. Use `superpowers:verification-before-completion`.

## Stage 7 - Human review
- Show the human `git log --oneline <base>..`, `git diff --stat <base>`, the AC -> test table, red / green / gates summaries, and anything notable (migrations, flags, new dependencies, scale risk).
- "Review the changes. Reply OK to finalise, or tell me what to change." Apply changes as new commits (suite and verify.sh green again), loop until OK.

## Stage 8 - Docs
- `## What changed` in brainstorm/KEY.md: what was built (files, migrations, flags, branch). `status: built`.
- Discovery entry (as SKILL.md Stage 7), appended to `discovery.md`.
- Spec sync (SKILL.md "Spec sync").
- Commit `docs(KEY): discovery and spec`.

## Stage 9 - PR and tracker
- `git push -u origin <branch>`.
- PR body from `$FORGE/templates/pr-body.md` (ticket, brainstorm, GO by/at, AC -> tests, red / green output, gates table, security summary, approved test / access changes).
  - `gh` authenticated: `gh pr create --base <base> --title "KEY: <summary>" --body-file -` (body on stdin; no file saved).
  - Otherwise: give the compare link (`https://github.com/<owner>/<repo>/compare/<base>...<branch>?expand=1`) and print the title and body in the chat to paste.
  - Set `pr:` in brainstorm/KEY.md frontmatter once known; commit `docs(KEY): pr link`, push.
- Tracker, at PR: local `forge.mjs ticket set KEY review` + PR link under `## Notes`; github `gh issue comment <n> --body "PR: <url>"` (and `Closes #<n>` in the body); jira comment the PR link and move to `jira.reviewTransition`.
- Worktree mode: once the PR is open and the `pr:` commit is pushed, `cd` back to the main checkout and run `forge.mjs worktree remove <branch>` (as SKILL.md Stage 8 step 6).
- After merge: append a discovery update block, `status: merged` (local: `forge.mjs ticket set KEY done`; jira: `jira.doneTransition`).

## Never
Merge the PR, push to main, commit on a failing suite (except the red commit), edit `.forge/*` control files or Claude settings, touch secrets, lower gates, or continue after a failed stage without telling the human.
