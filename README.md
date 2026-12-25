# Forge

**Spec-driven, test-driven delivery for Claude Code, with guardrails enforced by hooks.**

Forge takes work from an idea or a ticket (local backlog, GitHub Issues or Jira) to a merged, tested, documented, deployed and launched change. New apps start from a pinned, production-grade open-source boilerplate (React JS/TS, Node, Python). A human gives an explicit **GO** before any code is written, tests come first, quality and security gates must pass, and every step is recorded in Git.

Forge does not rewrite proven skills. It vendors pinned copies of them (Superpowers, Impeccable, Trail of Bits, Cloudflare, GitGuardian and others) and adds a thin orchestration layer plus the guardrails nobody else ships.

Full technical guide (sample flow, every skill and plugin, cost mode, guardrails, honeytokens, PentAGI, gates): [docs/Forge-Agentic-SDLC-Technical-Guide.pdf](docs/Forge-Agentic-SDLC-Technical-Guide.pdf). Plugin table: [docs/Forge-Plugin-Lifecycle-Table.pdf](docs/Forge-Plugin-Lifecycle-Table.pdf).

[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

- [Install](#install)
- [Quick start](#quick-start)
- [The workflow](#the-workflow)
- [Forge skills, one by one](#forge-skills-one-by-one)
- [Bundled plugins, by profile](#bundled-plugins-by-profile)
- [Guardrails](#guardrails)
- [Quality gates](#quality-gates)
- [Project files Forge creates](#project-files-forge-creates)
- [Repository layout](#repository-layout)
- [Maintaining vendored skills](#maintaining-vendored-skills)
- [Development](#development)

## Install

You need Node 22.20 or later, the Claude Code CLI (or the VS Code / Cursor extension) and git access to your remote (SSH or HTTPS). The GitHub CLI `gh` is optional (GitHub Issues tracker). `/forge:go` pushes the branch; in `lean` mode it gives you the compare link, in `full` mode it opens the PR (needs `gh`, else prints the body). You merge.

```bash
git clone https://github.com/jayeshkognole/sdlc-plugin.git forge && cd forge
./install.sh --profile core          # or: open Claude Code here and say "install this plugin"
```

Without cloning, from inside Claude Code:

```
/plugin marketplace add jayeshkognole/sdlc-plugin
/plugin install forge@forge
```

Profiles add optional plugin groups: `core` (always), `design`, `data`, `security`, `gtm`, `3d`, or `all`. Example: `./install.sh --profile core,design,security`. Restart Claude Code afterwards. Details, flags and uninstall: [INSTALL.md](INSTALL.md).

## Quick start

In the project you want to work on:

```
/forge:init       enable Forge here (asks tracker, cost mode and worktrees; creates .forge/, verify.sh, discovery.md, backlog/, deny rules)
/forge:doctor     check git, tracker, Node, Python, Playwright, scanners, hooks (gh optional)
/forge:forge      "what's next?" - the router reads project state and tells you
/forge:next       which tickets to pick up: ranks the backlog and recommends the top 3
```

## The workflow

```
New app (once):   /forge:spec (full or express) -> APPROVE SPEC -> /forge:mockup -> APPROVE MOCKUP
                  -> /forge:db -> APPROVE SCHEMA -> /forge:scaffold (pinned boilerplate, baseline green)
                  -> /forge:backlog (spec -> ordered vertical-slice tickets)

Every ticket:     /forge:next (pick) or /forge:add-ticket (no key yet) -> /forge:brainstorm KEY
                  (hypothesis, Q&A, non-goals, ACs, Goldfish review) -> you type "GO KEY" (or "GO KEY1 KEY2")
                  -> /forge:go KEY  (branch from main or --base in its own worktree, plan, red + signed red run, green, refactor,
                     your review, discovery.md entry, spec.md sync, ./verify.sh, push + tracker;
                     lean: one commit, no PR / full: stage commits, /forge:secure, PR;
                     worktree removed after the push)

Going live:       /forge:ops (observability, backups, runbook, launch-readiness checklist)
                  -> /forge:ship (containers, config, staging -> production, rollback; cloud chosen later)

Around it:        /forge:next   /forge:watch   /forge:secure   /forge:launch   /forge:access   /forge:doctor
```

`GO KEY` and `APPROVE ...` are lines **you type**. Claude cannot type them for you; see [Guardrails](#guardrails).

## Cost mode: lean or full

`/forge:init` asks how to balance token cost against thoroughness and stores the answer as `cost` in `.forge/config.json` (`--cost lean|full`). Only you can change it later: Claude cannot edit that file. Projects without the field run `lean`.

| | `lean` (default): fewer tokens | `full`: accuracy first |
|---|---|---|
| Brainstorm questions | 2-4 independent questions per message; small / normal sizing | One question per message, with `superpowers:brainstorming` |
| Test plan | One test per AC at the lowest level that proves it | Every angle that applies (unit, negative, property, integration, contract, security, e2e + axe, performance) |
| Goldfish review | One round | Every ticket, up to 2 rounds |
| Plan | Inline AC -> test table | `superpowers:writing-plans` |
| Commits | One, after your OK and a green suite | One per stage: brainstorm, plan, red, green, refactor, gate fixes, docs |
| `/forge:secure` in go | No (you trigger it) | Yes, on every diff |
| Design audit (impeccable, unslop) | Only new screens with no mockup | Every UI change |
| PR | Push only; you get the compare link and PR body | PR opened with `gh` (or body printed to paste) |
| Tracker updates | Once, after push | At start (In Progress) and at PR (In Review) |

Both modes keep every guardrail: signed GO, red before green, test protection, `./verify.sh` gates, your review before anything is final. No evidence or report files are written in either mode: only `brainstorm/KEY.md` and `discovery.md` record the work.

## Models per stage

Both cost modes can use a different model for each stage, to cut tokens and cost. Set `models` in `.forge/config.json` (human-owned; or `--model-brainstorm`, `--model-implement`, `--model-test` at init):

```json
"models": { "brainstorm": "opus", "implement": "sonnet", "test": "haiku" }
```

Values: `inherit` (default: the session's model), `opus`, `sonnet`, `haiku`, `fable`, each optionally with a version: `opus-5.5`, `opus-5-5` or `claude-opus-5-5`. Subagents take only the family alias, which resolves to the latest model of that family (today Opus, Sonnet and Haiku 5.5, Fable 5.2), so a version is accepted but cannot pin an older model: a non-current version prints a warning. An invalid value falls back to `inherit` with a warning. `forge.mjs status` and `gate` show the resolved alias in `models` and any problems in `modelWarnings`.

| Key | Used for |
|---|---|
| `brainstorm` | The Goldfish reviewer runs on it. The Q&A stays in your session; Forge tells you once to `/model X` if it differs |
| `implement` | `/forge:go` green and refactor (Stages 4-5), run in a subagent on that model |
| `test` | `/forge:go` red tests (Stage 3) and test fixes, run in a subagent on that model |

Review, commit, verify and push always stay in your session. `forge.mjs status` and `gate` print the resolved `models`. The skills ask for the subagent; no hook enforces it.

### Thinking effort per stage

Next to the model, each stage can set how hard it thinks, using Claude Code's effort levels. Set `effort` in `.forge/config.json` (human-owned; or `--effort-brainstorm`, `--effort-implement`, `--effort-test` at init):

```json
"effort": { "brainstorm": "high", "implement": "medium", "test": "low" }
```

Values: `inherit` (default: the session's effort), `low`, `medium`, `high`, `xhigh`, `max` (`ultrathink` is accepted as `max`). Higher effort reasons longer and spends more tokens. The `implement` and `test` subagents of `/forge:go` and the Goldfish reviewer get the value as their `effort`; a stage with an effort but model `inherit` still runs in a subagent so the effort applies. For `brainstorm`, Forge also tells you once to set the effort for your session. An invalid value in config falls back to `inherit` with a warning in `effortWarnings`; `forge.mjs status` and `gate` print the resolved `effort`.

## Worktrees

With `"worktree": true` in `.forge/config.json` (the default for new projects; `--worktree on|off` at init, human-owned like `cost`), `/forge:go` never switches your main checkout:

1. `forge.mjs worktree add <branch> --base <base>` checks every ticket's signed GO, fetches the base and creates `.forge/worktrees/<branch>` on a new branch from `origin/<base>`. It copies in `brainstorm/KEY.md`, `backlog/KEY.md` and any uncommitted Forge control files, and keeps `.forge/worktrees/` out of git.
2. Claude installs dependencies there and builds the ticket inside the worktree. The guard checks paths, branch and red records against the worktree, while the allowlist and config still come from your main checkout.
3. After the push, `forge.mjs worktree remove <branch>` deletes the worktree. It refuses (and keeps it) if the branch is unpushed or has uncommitted changes, drops the main checkout's uncommitted copies of the ticket files (now committed on the branch) and keeps the local branch.

Your main checkout stays on the base branch, so you can keep working, and several tickets can be built side by side. Projects without the field keep the old behaviour (`false`).

## Forge skills, one by one

Commands are namespaced by the plugin: `/forge:<skill>`. Each entry says what the skill needs and what you get back.

### Setup and navigation

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:forge` | You are unsure what to do next, or want to start something | A git project (Forge enabled or not) | The current state (branch, each ticket's status) and the single next step, or it runs that step |
| `/forge:init` | First time in a repo | A git repo; tracker choice (`local` default, `github`, `jira`); model per stage (`inherit` default, see [Models per stage](#models-per-stage)); thinking effort per stage (`inherit` default, see [Thinking effort per stage](#thinking-effort-per-stage)); cost mode (`lean` default: fewer tokens, one commit, no `/forge:secure` in go, push without PR, one tracker update; `full`: the complete flow with every check, stage commits, PR and tracker updates at start and PR); worktrees (`on` default: `/forge:go` builds in `.forge/worktrees/<branch>`) | `.forge/` (config with `cost`, allowlist, decoys), `verify.sh` (runs every check + gates; human-owned), `discovery.md`, `brainstorm/`, `backlog/`, `.gitattributes` and `.gitignore` entries, and hard-deny rules merged into `.claude/settings.json`. Only creates what is missing, never overwrites |
| `/forge:doctor` | Before starting, or when a step fails for environmental reasons | Nothing; optional profile list | A table of check, status, detail and fix: git identity and remote, `gh` auth, Node, Python and uv, Playwright and browsers, gitleaks / semgrep / pip-audit, the signing key, agent-browser, Docker (security profile), Forge hooks and a guard self-test, vendored skills, and the tracker (Jira workspace, project and transitions via the Atlassian connector when Jira is used). Ends with the one most important fix. Installs nothing without asking |
| `/forge:access` | A permission prompt mentions `.forge/allowed-paths`, or work needs files outside the allowed area | A path or a reason | Which paths Claude may use, a check of specific paths, or a request for you to widen the allowlist. Claude cannot edit the allowlist itself |

### New-app track (run once per product)

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:spec` | Starting a product from an idea | Your idea; you answer questions one at a time (full 12 themes, or express: 5 themes + defaults) | `spec.md` with numbered features `F-01..` and testable Given/When/Then criteria `AC-01.1..`, a screen list, tech stack, commercial readiness (billing, legal, email, support) and open questions. Ends by asking you to type `APPROVE SPEC` |
| `/forge:mockup` | `spec.md` exists | The spec (ideally approved) | One self-contained `mockups/ux.html` showing every screen and the clickable path between them, with a stable `data-testid` on every interactive element and a testid map for Playwright. Direction from Hallmark, generated with Impeccable and Emil, audited by Unslop. Ends with `APPROVE MOCKUP` |
| `/forge:db` | Mockup approved, or a ticket changes the data model | `spec.md` and `mockups/ux.html` | `db/schema.md` with a Mermaid ERD, the first migration, seed data, and schema tests run red then green. Ends with `APPROVE SCHEMA` |
| `/forge:scaffold` | Spec, mockup and schema approved | The tech stack from the spec | A production boilerplate from the pinned catalogue `templates.json` (10 React / Node / Python starters such as ixartz SaaS-Boilerplate, BoxyHQ SaaS starter, Epic Stack, FastAPI full-stack, cookiecutter-django, NestJS), checked live for licence, activity and stars, cloned at an exact SHA without overwriting your files, `.env` or agent folders. Its own lint / types / build / tests must pass (baseline) before demo content is removed, the migration, seed and schema tests move into the server package (`db/schema.md` stays at the root); then coverage, Playwright and mutation testing are wired. You choose from the top 2 or 3 |
| `/forge:backlog` | Boilerplate in place, spec approved | `spec.md`, mockup, schema, the tracker | Ordered vertical-slice tickets (walking skeleton first), each with its spec ACs, in `backlog/` (or GitHub Issues / Jira) after you approve the list |

### Ticket track (run for every ticket)

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:add-ticket` | You have a bug or feature idea but no ticket yet | A description of the bug or feature | A ticket in your tracker (local `backlog/KEY.md`, a GitHub issue or a Jira issue, after you confirm the draft) assigned to you: clear title, detailed description, minimum requirements, a "Not to have" list, acceptance hints and open questions. Checks for duplicates first. Then offers `/forge:brainstorm KEY` |
| `/forge:next [--mine] [--top N]` | You want to know which tickets to pick up | Open tickets in the tracker (local, GitHub or Jira; at most 200 read) | Read-only. Drops done, in-progress and blocked tickets, scores the rest (priority, what it unblocks, bug, GO / brainstorm state, acceptance criteria, age) with `next.mjs`, checks the top 10 against the code (files touched, size, overlap, conflicts with open branches) and recommends the best 3 with reasons, size, risk and the next command |
| `/forge:brainstorm KEY [KEY...]` | You mention a ticket, bug or feature (several: one session, shared analysis, one question queue, one Goldfish review across them, then `GO KEY1 KEY2`) | A ticket key (APP-12, GH-34, PROJ-123), several keys, or a description; the codebase | `brainstorm/KEY.md`: hypothesis, analysis of the code and history, non-goals, rejected alternatives, every question and answer, decisions, a fresh-context Goldfish review (one reviewer subagent that sees only the file), Given/When/Then acceptance criteria and a test plan. Status stays `draft`. Never writes production code |
| *(you type)* `GO KEY` or `GO KEY1 KEY2` | The brainstorm is complete and you agree | A finished `brainstorm/KEY.md` | A recorded approval: status `confirmed` with your name and time, plus a signed `go_record` field in the file's frontmatter (signed with a local key Claude cannot read). Only your typed prompt or your own terminal can do this. The agreed sections are then frozen |
| `/forge:go KEY [KEY...]` | After GO (several tickets: `GO APP-1 APP-2` builds them together on `feature/APP-1-APP-2-...` with one red run per ticket, one review, one commit `feat(APP-1,APP-2): ...`, one verify and one push) | A confirmed brainstorm and a clean working tree (the uncommitted brainstorm files aside); optional `--base <branch>` (default `main`, or `baseBranch` in config) | `full` mode: commits per stage, `/forge:secure` and the design audit on every change, your review, PR and tracker updates at start and PR (see [Cost mode](#cost-mode-lean-or-full)). `lean` mode, stage by stage: gate check, latest base fetched, then branch `feature/KEY-...` (or `bug/KEY-...`) from it, in its own worktree under `.forge/worktrees/` (removed after the push; see [Worktrees](#worktrees)), plan, **red** tests proven failing by `forge.mjs red KEY` (signed evidence, no commit), **green** code, refactor, then your review until you reply OK. Then the `discovery.md` entry and a spec sync of `spec.md`, the whole test suite, **one commit** (`feat(KEY): ...` / `fix(KEY): ...`), `./verify.sh` (lint, types, build, tests, coverage, mutation, e2e, audit, licences, secrets, SAST; fixes are amended into the same commit), push only after verify passes (no PR: you get the compare link and a PR body), and the tracker update. Stops and asks if scope changes |

### Always-on and release

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:watch` | You want continuous end-to-end protection | Playwright tests; `watchdog` settings in `.forge/config.json` | A background watchdog that reruns e2e on file changes, on a timer, or both. Flaky tests are quarantined. A real regression is reproduced, a failing test is written, the fix goes on a `forge/fix-e2e-*` branch with a PR. After 3 failed attempts it stops and escalates to you |
| `/forge:secure` | You trigger it: before a release, on a security ticket, or whenever you want a review (`/forge:go` runs it only in `full` cost mode) | The diff or release; Docker only for the optional pentest | A findings file the verify gate reads (`reports/security/forge-secure.findings.json`), a findings table and a summary in `brainstorm/KEY.md`. Runs the Cloudflare audit, Trail of Bits static and variant analysis, secret scan and honeytokens. The optional PentAGI hacking simulation runs only against staging you own, and only when you explicitly trigger it |
| `/forge:ops` | Before going live, or for monitoring, alerts, backups, incidents | The app | Structured logging, error tracking, OpenTelemetry, SLO alerts, backups with a restore drill, `ops/runbook.md`, and the launch-readiness checklist `ops/readiness.md` (security, privacy and legal, billing, reliability, support) |
| `/forge:ship` | First release, or setting up environments | `./verify.sh` green; readiness checklist | Cloud-agnostic Dockerfiles, compose, validated env config, health endpoints, migrations as a release step, smoke tests, `deploy/plan.md` with rollback. The cloud stays `undecided` until you pick it; then provider config is added. Production blocks on open required readiness items and needs your go-ahead |
| `/forge:launch` | A feature merged, or a release is coming | Merged PRs, their brainstorms, `discovery.md`, spec GTM notes | Drafts under `gtm/<release>/`: release notes and docs, launch plan, landing copy, SEO, emails, social, sales one-pager, objections, call prep, support FAQ and KB articles. Claims must match what was built. Nothing is sent or posted |
| `/forge:reel` | You want a short vertical reel about the problems, market gaps and what to do in your app's space (gtm profile) | Your notes (`gtm/reels/notes/` or a path), `spec.md`, generic web research | `gtm/reels/<topic>/`: `research.md` (sourced pain points, gaps, what to do), `script.md` (you approve it before rendering), `post.md` draft, and `out/reel.mp4` rendered locally with HyperFrames, −14 LUFS. Search queries never include your app's name or notes. Reel media is never committed, and nothing is posted |

## Bundled plugins, by profile

These are third-party plugins, copied into `vendor/` and pinned to exact commits. Forge's skills call them, and you can also use them directly. Licences and commits: [THIRD_PARTY.md](THIRD_PARTY.md).

### core (always installed)

| Plugin | What it gives you | Expects |
|---|---|---|
| `forge` | Everything in the tables above | Node 22.20+ |
| `superpowers` | Process skills: brainstorming, writing-plans, test-driven-development, systematic-debugging, executing-plans, subagent-driven-development, code review (requesting and receiving), git worktrees, verification-before-completion, finishing a branch | Nothing; Claude loads the right skill by context |
| `agent-browser` | Browser automation for agents, used to view and test pages | The `agent-browser` CLI (`npm i -g agent-browser`, or `--with-tools`) |
| `mutation-testing` | Sets up mewt or muton campaigns, analyses surviving mutants, finds bugs hidden by test gaps | A test suite; the mutation tool |
| `property-based-testing` | Writes and reviews property-based tests (Hypothesis, fast-check, proptest, Echidna, Medusa) | Code with testable invariants |

### design

| Plugin | What it gives you | Expects |
|---|---|---|
| `impeccable` | Frontend design fluency: one skill with about 24 commands (`/impeccable polish`, `audit`, `critique`, ...) and anti-pattern guidance | Frontend code or a mockup |
| `emil` | Emil Kowalski's motion and polish skills: design engineering, animation, easing, reduced motion. Generates alongside Impeccable | UI work |
| `hallmark` | Varied layout shapes and preset themes; Forge uses it for direction only | A new mockup |
| `unslop` | Turns vibecoded, AI-looking UI into a designed interface; used by Forge as an audit | A UI to review |

### data

| Plugin | What it gives you | Expects |
|---|---|---|
| `postgres-best-practices` | Supabase's prioritised Postgres rules: schema, indexes, migrations, queries, RLS | A Postgres schema or queries |
| `backend-development` | Backend API design, GraphQL architecture, Temporal workflows, test-driven backend work | A backend task |
| `api-scaffolding` | REST and GraphQL scaffolding, framework choice, backend architecture | API requirements |
| `database-design` | Schema design and SQL optimisation for production | Entities and access patterns |
| `c4-architecture` | C4 architecture docs: bottom-up code analysis, components, containers, context diagrams | An existing codebase |

### security

| Plugin | What it gives you | Expects |
|---|---|---|
| `security-audit` | Cloudflare's six-phase audit with a JSON report schema and validators | Node; the code or diff |
| `static-analysis` | CodeQL and Semgrep toolkit with SARIF parsing | The scanners installed |
| `variant-analysis` | Finds similar vulnerabilities across a codebase from a known bug pattern | A known finding |
| `differential-review` | Security review of a change with git history and blast-radius estimate | A diff or PR |
| `insecure-defaults` | Detects hardcoded credentials, fallback secrets, weak auth defaults | Config and code |
| `sharp-edges` | Flags error-prone APIs and footgun designs that cause security mistakes | Code using risky APIs |
| `supply-chain-risk-auditor` | Audits npm, PyPI and Go dependencies for advisories, abandonment and risk | A lockfile |
| `gitguardian` | Plant honeytokens, scan for secrets, install ggshield hooks | A GitGuardian account or `ggshield` for some functions |

### gtm

| Plugin | What it gives you | Expects |
|---|---|---|
| `marketing-skills` | Conversion optimisation, copywriting, SEO, paid ads, ad creative, growth | Product and audience context |
| `sales` | Call prep, summaries, objection handling, sales assets; works with CRM, email and calendar connectors or uploaded files | Optional connectors |
| `customer-support` | Ticket triage, drafted responses, escalation, knowledge-base articles | Tickets or resolved issues |
| `marketing` | Content, campaign planning, performance analysis, brand-voice consistency | Brand and channel context |
| `hermes` | Audience-specific docs generated from a codebase: internal, external and marketing | The codebase |
| `hyperframes` | Renders HTML and GSAP to video, with local Kokoro voice and whisper captions; used by `/forge:reel`. Telemetry off; upload commands and `media-use` blocked | ffmpeg; Python with `kokoro-onnx` and `soundfile` for voice (checked by `/forge:doctor --profile gtm`) |

### 3d

| Plugin | What it gives you | Expects |
|---|---|---|
| `threejs` | 13 three.js topic skills: fundamentals, geometry, materials, lighting, loaders, shaders, post-processing, interaction, React Three Fiber | A three.js project |

## Guardrails

Enforced by hooks that run on every tool call, not just written as instructions.

| Rule | How it works |
|---|---|
| **Human GO** | Claude cannot set `status: confirmed` or approve the spec, mockup or schema. Only a prompt you type (`GO PROJ-123`, `APPROVE MOCKUP`) or your own terminal records approval, with name and time, in the file's frontmatter (`go_record` / `<gate>_record`), signed with a key in `~/.config/forge/` that Claude cannot read. A hand-written record does not verify. `/forge:go` checks the signature and that the agreed sections (hypothesis, decisions, ACs, non-goals, test plan) have not changed since the GO; the guard also blocks such edits |
| **Path allowlist** | Claude reads and writes freely only inside `.forge/allowed-paths`. Anything else asks you. Secrets (`.env*`, keys, `secrets/`, the signing key) and honeytoken decoys are hard-denied. Claude cannot edit the allowlist, `.forge/config.json` (including `cost`), the signed GO / red records, `verify.sh` or Claude settings. Code run through an interpreter (`node -e`, `python -c`, heredocs, script files) is inspected for the paths it touches; inline code that writes to paths Forge cannot see asks you |
| **Test protection** | Committed tests and snapshots cannot be edited, deleted or snapshot-updated without your approval. The same applies to committed test / coverage / mutation / lint / type-check / scanner config and the matching `package.json` scripts and `pyproject.toml` sections, and to any new `.skip`, `.only`, coverage-ignore, `@ts-ignore`, `eslint-disable`, `type: ignore` or `noqa`. New tests are fine |
| **Git policy** | No commits or pushes on main, no merges, no `gh pr merge`. Commits on `feature/KEY-*` and `bug/KEY-*` branches must read `type(KEY): summary` |
| **Red before green (TDD)** | On a `feature/KEY-*` or `bug/KEY-*` branch, writing production code is blocked until `forge.mjs red KEY` has signed a `red_record` field in `brainstorm/KEY.md`: the new tests ran and failed on assertions (not on syntax or import errors), before any production code changed. No commit is needed; the signed tests are locked from then on (edits need the human). Other tests, docs and config stay writable |
| **Worktrees** | Inside `.forge/worktrees/<branch>` every rule above applies to the worktree's own paths, branch and red records; the allowlist, decoys and config are always read from the main checkout, so a worktree cannot widen access. A worktree is created only after a verified GO and removed only once its branch is pushed and clean |
| **Append-only ledger** | `discovery.md` can only grow, and merges cleanly via `merge=union` |
| **Concise output** | A session-start rule tells every tool and plugin to reply with only the necessary text, to save tokens |

The Bash and interpreter checks are best-effort parsing (deliberately obfuscated paths are not found; signed records are what make forged GOs and red runs fail). The deny rules that `/forge:init` writes to `.claude/settings.json` are the hard floor. For real enforcement on a team, also use branch protection on GitHub.

## Quality gates

Every `/forge:go` push (both cost modes) needs all of these. Thresholds, ignores and exceptions live in `.forge/config.json` and only you change them.

| Gate | Default |
|---|---|
| Format check, lint, type-check, build (per package) | pass; lint, type-check and unit tests are required |
| Tests passing | 100% |
| Coverage on changed lines (LCOV) | at least 90% |
| Mutation score on changed code (Stryker or mutmut) | at least 70% |
| Playwright and axe accessibility | clean |
| Security scanners: semgrep (new findings vs base), gitleaks, npm/pnpm audit, pip-audit, `/forge:secure` findings | none high or critical, and every required scanner ran |
| Dependency licences of what you ship | all in `licences.allowed` (MIT, Apache-2.0, BSD, ISC ...) or a human exception |
| NFR (optional): bundle size, Lighthouse scores, k6 thresholds | your budgets in `nfr` |

`./verify.sh [KEY] [--only lint,unit,...]` (created by `/forge:init`, human-owned) runs `scripts/verify.mjs`. It finds the packages (root, `backend/`, `frontend/`, `apps/*`, workspaces) and, for each React / Node / Python package, uses its own scripts or tool config (`lint`, `typecheck` / `check:types`, `build`, Vitest / Jest / pytest with LCOV, ruff, mypy, Stryker, mutmut). Override any command with `verify.commands` and the package list with `verify.packages`. Stale coverage and mutation reports are deleted before each run. Results: the gates table it prints, logs in `.forge/reports/logs/KEY/`. Exit 0 only if every gate passes.

### Run the gates in CI (no Claude needed)

`/forge:init` copies the verifier into your project (`.forge/verify/`, plain Node scripts) and adds `.github/workflows/forge-verify.yml`, fully commented out so it does nothing until you enable it (remove the leading `# `). `./verify.sh` therefore needs only `bash` and `node`: it behaves the same on a laptop, in CI and on a machine without Claude or Forge installed. Once enabled, make the workflow's `verify` job a required status check in branch protection and nothing merges unless every gate passes. Claude cannot edit `verify.sh`, `.forge/verify/` or the workflow. After upgrading Forge, refresh the copy with `node <forge plugin>/scripts/init-project.mjs --project . --refresh-verify` and commit it.

## Project files Forge creates

| Path | Purpose |
|---|---|
| `.forge/worktrees/<branch>/` | Temporary git worktree per `/forge:go` branch; git-excluded and removed after the push |
| `.forge/config.json` | Cost mode (`lean` / `full`), worktree mode, models and thinking effort per stage, gate thresholds, base branch (default `main`), tracker (`local` / `github` / `jira`, ticket prefix), verify packages and commands, security ignores (with reason and expiry), allowed licences, NFR budgets, deploy target (`undecided` until chosen), Goldfish review mode, watchdog and Jira settings |
| `verify.sh` | One command that runs every test and gate; only you edit it |
| `.forge/allowed-paths` | Paths Claude may use freely |
| `.forge/decoys` | Honeytoken paths that are always denied |
| `.forge/scaffold.json` | Which boilerplate (repo, ref, SHA) was used and its baseline result |
| `backlog/KEY.md` | Local tracker tickets (status, feature, priority, dependencies, ACs) |
| `ops/readiness.md`, `ops/runbook.md`, `ops/slo.md` | Launch checklist, runbook, SLOs (`/forge:ops`) |
| `deploy/plan.md` | Environments, release and rollback steps; provider section once the cloud is chosen (`/forge:ship`) |
| `THIRD_PARTY_NOTICES/` | Licence of the boilerplate you started from |
| `brainstorm/KEY.md` | One file per ticket: hypothesis, analysis, non-goals, rejected alternatives, Q&A, decisions, Goldfish review, criteria, evidence, what changed (planned at brainstorm, actual after build) |
| `discovery.md` | Append-only ledger: a 5-line entry per ticket, written at the end of `/forge:go` |
| `spec.md` | The technical record of the whole app. Created by `/forge:spec`, then kept current by every `/forge:go` (features, data, stack, changed decisions) with a `## 14. Change log` |
| `mockups/ux.html`, `db/schema.md` | New-app track outputs |
| `gtm/<release>/` | Launch material |
| `gtm/reels/<topic>/` | Reel research, script and post draft (committable); `video/` and `out/` stay local and gitignored |

## Repository layout

```
.claude-plugin/marketplace.json   generated: forge + vendored plugins, grouped by profile
plugins/forge/                    the Forge plugin
  skills/                         18 skills (forge, init, doctor, access, spec, mockup, db, scaffold, backlog, next,
                                  add-ticket, brainstorm, go, watch, secure, ops, ship, launch)
  agents/                         goldfish (fresh-context brainstorm reviewer, read-only)
  hooks/                          guard (allowlist + interpreter inspection, test / config protection, red-first TDD
                                  with signed evidence, status guard, git policy), GO capture, session start
  scripts/                        forge (incl. worktree add/remove), next, verify, gates, scaffold, doctor,
                                  init-project, watch, forge-confirm
  templates/                      templates.json (pinned boilerplates), spec, brainstorm, ticket, discovery entry,
                                  PR body, ops readiness + runbook, deploy plan, allowlist, verify.sh, project files
vendor/                           pinned copies of upstream skills (vendor.json + vendor.lock.json)
scripts/                          install, sync-vendor, build-marketplace, validate, build-docs.py (docs/*.pdf)
tests/                            node:test suite for hooks and scripts
docs/                             the original plan, the technical guide and the plugin table (PDFs)
```

## Maintaining vendored skills

`vendor/vendor.json` lists each upstream repo, the folders taken and each plugin's profile. `vendor/vendor.lock.json` pins exact commits.

```bash
node scripts/sync-vendor.mjs                 # restore every vendor at its pinned commit
node scripts/sync-vendor.mjs --update        # move to latest upstream (then review the diff)
node scripts/sync-vendor.mjs --update impeccable
```

A weekly GitHub Action (`.github/workflows/weekly-bump.yml`) opens one PR per vendor that changed. Read the `SKILL.md` diffs before merging: they are prompts and scripts that run on your machine.

## Development

```bash
npm test               # node:test, no dependencies
npm run validate       # marketplace and pins up to date, hooks and skills present, claude plugin validate
```

Add a test for every guard change. Never hand-edit `.claude-plugin/marketplace.json` or `THIRD_PARTY.md`; run `node scripts/build-marketplace.mjs`.

## Licence

MIT for Forge's own code, see [LICENSE](LICENSE). Vendored components keep their own licences, see [THIRD_PARTY.md](THIRD_PARTY.md).
