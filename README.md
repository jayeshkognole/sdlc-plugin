# Forge

An umbrella Claude Code plugin for spec-driven, test-driven software delivery and go-to-market. Forge takes work from a raw idea or a Jira ticket through questions and analysis, an explicit human **GO**, test-first implementation, quality and security gates, a pull request and Jira update, to launch content and sales material. Every step leaves a written record in Git.

Forge reuses proven skills instead of rewriting them. It vendors pinned copies of Superpowers, Impeccable, Emil Kowalski's motion skills, Unslop, Cloudflare's security audit, Trail of Bits, GitGuardian, Supabase Postgres rules, wshobson backend plugins, marketing skills, Anthropic's sales/support/marketing plugins, hermes, agent-browser and three.js skills. On top of them it adds a thin orchestration layer and the guardrails nobody else ships.

## Install

```bash
git clone https://github.com/jayeshkognole/sdlc-plugin.git forge && cd forge
./install.sh --profile core        # or: open Claude Code here and say "install this plugin"
```

Or, from inside Claude Code without cloning:

```
/plugin marketplace add jayeshkognole/sdlc-plugin
/plugin install forge@forge
```

Restart Claude Code, then in your project run `/forge:init` and `/forge:doctor`. Full details, profiles and requirements: [INSTALL.md](INSTALL.md).

## The workflow

```
New app (once):  /forge:spec -> APPROVE SPEC -> /forge:mockup -> APPROVE MOCKUP -> /forge:db -> APPROVE SCHEMA -> /forge:scaffold
Every ticket:    /forge:brainstorm KEY -> human types "GO KEY" -> /forge:go KEY (red -> green -> refactor -> gates -> PR + Jira) -> /forge:ledger KEY
Around it:       /forge:watch (Playwright watchdog)  /forge:secure  /forge:launch  /forge:access  /forge:doctor  /forge (router)
```

| Command | What it does |
|---|---|
| `/forge:forge` | Router: reads project state and suggests or runs the next step |
| `/forge:init` | Enables Forge in a project (`.forge/`, ledger, deny rules) |
| `/forge:doctor` | Checks git, gh, Jira, Node, Playwright, agent-browser, hooks, vendored skills |
| `/forge:spec` | Deep one-question-at-a-time interview producing `spec.md` with testable acceptance criteria |
| `/forge:mockup` | One self-contained `mockups/ux.html` of every screen, with `data-testid`s for Playwright |
| `/forge:db` | `db/schema.md` (Mermaid ERD), first migration, seed data, schema tests |
| `/forge:scaffold` | Best-fit starter from the curated `templates.yml` allowlist, wired for tests |
| `/forge:brainstorm KEY` | Jira intake, analysis, questions until resolved, `brainstorm/KEY.md` |
| `/forge:go KEY` | Gate, branch, plan, red, green, refactor, gates, PR, Jira, ledger |
| `/forge:ledger KEY` | Appends the 5-line gist to `discovery.md` |
| `/forge:watch` | Background Playwright watchdog with bounded auto-fix (escalates after 3 tries) |
| `/forge:secure` | Security pass: audit, static analysis, secrets, honeytokens, optional PentAGI |
| `/forge:launch` | Release notes, launch copy, SEO, emails, sales and support material in `gtm/` |
| `/forge:access` | Shows or requests changes to the path allowlist |

## Guardrails (enforced by hooks, not just instructions)

- **Human GO.** Claude cannot set `status: confirmed` in `brainstorm/KEY.md` or approve the spec, mockup or schema. Only a prompt the human types (`GO PROJ-123`, `APPROVE MOCKUP`) or the human's own terminal records approval. It is written with name and time to the file and to `.forge/go-log.jsonl`, and `/forge:go` verifies both.
- **Path allowlist.** Claude reads and writes freely only inside `.forge/allowed-paths`. Anything else asks the human. Secrets (`.env*`, keys, `secrets/`) and honeytoken decoys are hard-denied. Claude cannot edit the allowlist, the GO log or Claude settings.
- **Test protection.** Committed tests and snapshots cannot be edited, deleted or snapshot-updated without human approval, so tests are never weakened to make code pass.
- **Git policy.** No commits on main, no pushes to main, no merges, and no `gh pr merge`. Commits on `forge/KEY-*` branches must read `type(KEY): summary`, so history shows `test(KEY): red` before `feat(KEY): green`.
- **Append-only ledger.** `discovery.md` can only grow, and it merges cleanly via `merge=union`.
- **Quality gates.** 100% tests passing, at least 90% coverage on changed lines, at least 70% mutation score on changed code, Playwright + axe clean, and no open high or critical security findings. Thresholds live in `.forge/config.json` and only the human changes them.

The Bash checks are best-effort parsing. The `.claude/settings.json` deny rules written by `/forge:init` are the hard floor.

## Repository layout

```
.claude-plugin/marketplace.json   generated: forge + vendored plugins (by profile)
plugins/forge/                    the Forge plugin
  skills/                         14 skills (router, doctor, init, spec, mockup, db, scaffold,
                                  brainstorm, go, ledger, watch, secure, launch, access)
  hooks/                          guard (allowlist, test protection, status guard, git policy),
                                  GO capture, session start
  scripts/                        forge.mjs (state/gate), doctor, init-project, gates, watch, forge-confirm
  templates/                      spec, brainstorm, discovery entry, PR body, boilerplate allowlist, project files
vendor/                           pinned copies of upstream skills (vendor.json + vendor.lock.json)
scripts/                          install, sync-vendor, build-marketplace
tests/                            node:test suite for hooks and scripts
docs/                             the original plan (PDF)
```

## Maintaining vendored skills

`vendor/vendor.json` lists each upstream repo, the folders taken from it and the profile of each plugin. `vendor/vendor.lock.json` pins exact commits.

```bash
node scripts/sync-vendor.mjs                 # restore every vendor at its pinned commit
node scripts/sync-vendor.mjs --update        # move to latest upstream (then review the diff!)
node scripts/sync-vendor.mjs --update impeccable
```

A weekly GitHub Action (`.github/workflows/weekly-bump.yml`) opens one PR per vendor that changed. Read the `SKILL.md` diffs before merging: they are prompts that will run on your machine. `THIRD_PARTY.md` lists the licence and pinned commit of every vendored repo.

## Development

```bash
npm test                                   # node:test, no dependencies
claude plugin validate .                   # marketplace
claude plugin validate plugins/forge       # forge plugin
```

Licence: choose a licence for Forge's own code (add a LICENSE file). Vendored components keep their own licences (see `THIRD_PARTY.md`).
