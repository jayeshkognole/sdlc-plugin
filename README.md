# Forge

**Spec-driven, test-driven delivery for Claude Code, with guardrails enforced by hooks.**

Forge takes work from an idea or a Jira ticket to a merged, tested, documented and launched change. A human gives an explicit **GO** before any code is written, tests come first, quality and security gates must pass, and every step is recorded in Git.

Forge does not rewrite proven skills. It vendors pinned copies of them (Superpowers, Impeccable, Trail of Bits, Cloudflare, GitGuardian and others) and adds a thin orchestration layer plus the guardrails nobody else ships.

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

You need Node 22.20 or later, the Claude Code CLI (or the VS Code / Cursor extension) and git access to your remote (SSH or HTTPS). The GitHub CLI `gh` is optional: with it Forge opens the PR; without it Forge pushes and gives you the link.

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
/forge:init       enable Forge here (creates .forge/, verify.sh, discovery.md, deny rules)
/forge:doctor     check git, Jira, Node, Playwright, hooks (gh optional)
/forge:forge      "what's next?" - the router reads project state and tells you
```

## The workflow

```
New app (once):   /forge:spec -> APPROVE SPEC -> /forge:mockup -> APPROVE MOCKUP
                  -> /forge:db -> APPROVE SCHEMA -> /forge:scaffold

Every ticket:     /forge:add-ticket (no Jira key yet) -> /forge:brainstorm KEY
                  (hypothesis, Q&A, non-goals, ACs, one Goldfish review) -> you type "GO KEY"
                  -> /forge:go KEY  (branch from master or --base, plan, red, green, refactor,
                     ./verify.sh + security, PR + Jira, discovery.md entry, spec.md sync)

Around it:        /forge:watch   /forge:secure   /forge:launch   /forge:access   /forge:doctor
```

`GO KEY` and `APPROVE ...` are lines **you type**. Claude cannot type them for you; see [Guardrails](#guardrails).

## Forge skills, one by one

Commands are namespaced by the plugin: `/forge:<skill>`. Each entry says what the skill needs and what you get back.

### Setup and navigation

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:forge` | You are unsure what to do next, or want to start something | A git project (Forge enabled or not) | The current state (branch, each ticket's status) and the single next step, or it runs that step |
| `/forge:init` | First time in a repo | A git repo; optional `--jira-project KEY` | `.forge/` (config, allowlist, decoys, GO log), `verify.sh` (runs all tests + gates; human-owned), `discovery.md`, `brainstorm/`, `.gitattributes` and `.gitignore` entries, and hard-deny rules merged into `.claude/settings.json`. Only creates what is missing, never overwrites |
| `/forge:doctor` | Before starting, or when a step fails for environmental reasons | Nothing; optional profile list | A table of check, status, detail and fix: git identity and remote, `gh` auth, Node, Python, Playwright and browsers, agent-browser, Docker (security profile), Forge hooks and a guard self-test, vendored skills, and Jira (workspace, project, transitions) via the Atlassian connector. Ends with the one most important fix. Installs nothing without asking |
| `/forge:access` | A permission prompt mentions `.forge/allowed-paths`, or work needs files outside the allowed area | A path or a reason | Which paths Claude may use, a check of specific paths, or a request for you to widen the allowlist. Claude cannot edit the allowlist itself |

### New-app track (run once per product)

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:spec` | Starting a product from an idea | Your idea; you answer questions one at a time | `spec.md` with numbered features `F-01..` and testable Given/When/Then criteria `AC-01.1..`, a screen list, tech stack and open questions. Ends by asking you to type `APPROVE SPEC` |
| `/forge:mockup` | `spec.md` exists | The spec (ideally approved) | One self-contained `mockups/ux.html` showing every screen and the clickable path between them, with a stable `data-testid` on every interactive element and a testid map for Playwright. Styled with Impeccable, motion by Emil, audited by Unslop. Ends with `APPROVE MOCKUP` |
| `/forge:db` | Mockup approved, or a ticket changes the data model | `spec.md` and `mockups/ux.html` | `db/schema.md` with a Mermaid ERD, the first migration, seed data, and schema tests run red then green. Ends with `APPROVE SCHEMA` |
| `/forge:scaffold` | Spec, mockup and schema approved | The tech stack from the spec; `gh` to verify candidates | The best-fit starter from the curated `templates.yml` allowlist (licence, freshness and star checks done live), demo code removed, unit tests with LCOV, Playwright, mutation testing and the migration wired. You choose from the top 2 or 3 |

### Ticket track (run for every Jira ticket)

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:add-ticket` | You have a bug or feature idea but no Jira ticket yet | A description of the bug or feature; the Atlassian connector | A Jira issue (after you confirm the draft) assigned to you: clear title, detailed description, minimum requirements, a "Not to have" list, acceptance hints and open questions. Checks for duplicates first. Then offers `/forge:brainstorm KEY` |
| `/forge:brainstorm KEY` | You mention a Jira ticket, bug or feature | A Jira key (Atlassian connector) or a description; the codebase | `brainstorm/KEY.md`: hypothesis, analysis of the code and history, non-goals, rejected alternatives, every question and answer, decisions, a fresh-context Goldfish review (one reviewer subagent that sees only the file), Given/When/Then acceptance criteria and a test plan. Status stays `draft`. Never writes production code |
| *(you type)* `GO KEY` | The brainstorm is complete and you agree | A finished `brainstorm/KEY.md` | A recorded approval: status `confirmed` with your name and time, in the file and in `.forge/go-log.jsonl`. Only your typed prompt or your own terminal can do this |
| `/forge:go KEY` | After GO | A confirmed brainstorm and a clean working tree; optional `--base <branch>` (default `master`, or `baseBranch` in config) | Stage by stage: gate check, branch `forge/KEY-...` from the base, plan, **red** tests (`test(KEY): red`), **green** code (`feat(KEY): green`), refactor, `./verify.sh` (all tests end to end + gates) and `/forge:secure`, a PR with evidence and an AC-to-test table (opened with `gh` if available; otherwise the branch is pushed and you get the PR link, title and body in chat), the Jira transition, the `discovery.md` entry, and finally a spec sync that updates `spec.md` (features, data, stack and decisions changed by the ticket) and appends to its change log. Stops and asks if scope changes |

### Always-on and release

| Skill | Use it when | Expects | Gives you |
|---|---|---|---|
| `/forge:watch` | You want continuous end-to-end protection | Playwright tests; `watchdog` settings in `.forge/config.json` | A background watchdog that reruns e2e on file changes, on a timer, or both. Flaky tests are quarantined. A real regression is reproduced, a failing test is written, the fix goes on a `forge/fix-e2e-*` branch with a PR. After 3 failed attempts it stops and escalates to you |
| `/forge:secure` | In the `/forge:go` gates, before a release, on a security ticket, or on request | The diff or release; Docker only for the optional pentest | Severity counts (critical/high/medium/low), a findings table and a summary in `brainstorm/KEY.md`. Runs the Cloudflare audit, Trail of Bits static and variant analysis, secret scan and honeytokens. The optional PentAGI hacking simulation runs only against staging you own, and only when you explicitly trigger it |
| `/forge:launch` | A feature merged, or a release is coming | Merged PRs, their brainstorms, `discovery.md`, spec GTM notes | Drafts under `gtm/<release>/`: release notes and docs, launch plan, landing copy, SEO, emails, social, sales one-pager, objections, call prep, support FAQ and KB articles. Claims must match what was built. Nothing is sent or posted |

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
| `emil` | Emil Kowalski's motion and polish skills: animation, easing, reduced motion. Motion only | UI with transitions |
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

### 3d

| Plugin | What it gives you | Expects |
|---|---|---|
| `threejs` | 13 three.js topic skills: fundamentals, geometry, materials, lighting, loaders, shaders, post-processing, interaction, React Three Fiber | A three.js project |

## Guardrails

Enforced by hooks that run on every tool call, not just written as instructions.

| Rule | How it works |
|---|---|
| **Human GO** | Claude cannot set `status: confirmed` or approve the spec, mockup or schema. Only a prompt you type (`GO PROJ-123`, `APPROVE MOCKUP`) or your own terminal records approval, with name and time, in the file and in `.forge/go-log.jsonl`. `/forge:go` verifies both |
| **Path allowlist** | Claude reads and writes freely only inside `.forge/allowed-paths`. Anything else asks you. Secrets (`.env*`, keys, `secrets/`) and honeytoken decoys are hard-denied. Claude cannot edit the allowlist, the GO log, `verify.sh` or Claude settings |
| **Test protection** | Committed tests and snapshots cannot be edited, deleted or snapshot-updated without your approval, so tests are never weakened to make code pass. New tests are fine |
| **Git policy** | No commits or pushes on main, no merges, no `gh pr merge`. Commits on `forge/KEY-*` branches must read `type(KEY): summary`, so history shows `test(KEY): red` before `feat(KEY): green` |
| **Red before green (TDD)** | On a `forge/KEY-*` branch, writing production code is blocked until a `test(KEY): red` commit exists. Tests, docs and config stay writable |
| **Append-only ledger** | `discovery.md` can only grow, and merges cleanly via `merge=union` |
| **Concise output** | A session-start rule tells every tool and plugin to reply with only the necessary text, to save tokens |

The Bash checks are best-effort command parsing. The deny rules that `/forge:init` writes to `.claude/settings.json` are the hard floor. For real enforcement on a team, also use branch protection on GitHub.

## Quality gates

A PR from `/forge:go` needs all of these. Thresholds live in `.forge/config.json` and only you change them.

| Gate | Default |
|---|---|
| Tests passing | 100% |
| Coverage on changed lines (LCOV) | at least 90% |
| Mutation score on changed code (Stryker or mutmut) | at least 70% |
| Playwright and axe accessibility | clean |
| Security findings | none high or critical |

`./verify.sh [KEY]` (created by `/forge:init`, human-owned) runs everything end to end: unit and integration tests with LCOV, Playwright + axe if configured, mutation testing on changed files, then `gates.mjs`, which writes `.forge/reports/KEY-gates.md`. Exit 0 only if all pass. Security stays in `/forge:secure`. Edit `verify.sh` for your stack (Go, Rust and JVM stacks need a coverage step added).

## Project files Forge creates

| Path | Purpose |
|---|---|
| `.forge/config.json` | Gate thresholds, base branch (default `master`), test patterns, Goldfish review mode (`brainstorm.freshReview`: auto, always, off), watchdog and Jira settings |
| `verify.sh` | One command that runs every test and gate; only you edit it |
| `.forge/allowed-paths` | Paths Claude may use freely |
| `.forge/decoys` | Honeytoken paths that are always denied |
| `.forge/go-log.jsonl` | Record of each human approval |
| `brainstorm/KEY.md` | One file per ticket: hypothesis, analysis, non-goals, rejected alternatives, Q&A, decisions, Goldfish review, criteria, evidence, what changed (planned at brainstorm, actual after build) |
| `discovery.md` | Append-only ledger: a 5-line entry per ticket, written at the end of `/forge:go` |
| `spec.md` | The technical record of the whole app. Created by `/forge:spec`, then kept current by every `/forge:go` (features, data, stack, changed decisions) with a `## 14. Change log` |
| `mockups/ux.html`, `db/schema.md` | New-app track outputs |
| `gtm/<release>/` | Launch material |

## Repository layout

```
.claude-plugin/marketplace.json   generated: forge + vendored plugins, grouped by profile
plugins/forge/                    the Forge plugin
  skills/                         14 skills (forge, init, doctor, access, spec, mockup, db, scaffold,
                                  add-ticket, brainstorm, go, watch, secure, launch)
  agents/                         goldfish (fresh-context brainstorm reviewer, read-only)
  hooks/                          guard (allowlist, test protection, red-first TDD, status guard, git policy),
                                  GO capture, session start
  scripts/                        forge, doctor, init-project, gates, watch, forge-confirm
  templates/                      spec, brainstorm, discovery entry, PR body, allowlist, verify.sh, project files
vendor/                           pinned copies of upstream skills (vendor.json + vendor.lock.json)
scripts/                          install, sync-vendor, build-marketplace, validate
tests/                            node:test suite for hooks and scripts
docs/                             the original plan (PDF)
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
