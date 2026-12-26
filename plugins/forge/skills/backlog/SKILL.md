---
name: backlog
description: Turn an approved spec.md into an ordered backlog of small, vertical-slice tickets (walking skeleton first), each with its acceptance criteria copied from the spec, created in the configured tracker (local backlog/ files, GitHub Issues or Jira). Use after /forge:scaffold, when the user asks to plan the build, split the spec into tickets, or "what do we build first".
---

# Forge backlog

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Add tickets for load-critical gaps (pagination, indexes, caching, rate limits, background jobs, load tests) and put a scale acceptance criterion on every ticket that touches a list, query or API.**

`FORGE` = two folders above this skill's base directory. Tracker: `.forge/config.json` -> `tracker.type` (`local` default | `github` | `jira`) and `tracker.prefix` (e.g. `APP`).

## 1. Read
- spec.md (must be approved: `forge.mjs status` shows `spec: approved`; else offer `/forge:spec`), mockups/ux.html screens, db/schema.md, `.forge/scaffold.json` and the template's `includes` in `$FORGE/templates/templates.json` (what the boilerplate already provides).
- Existing tickets: `node "$FORGE/scripts/forge.mjs" ticket list` (local), `gh issue list` (github) or JQL (jira). Never duplicate.

## 2. Slice
- One ticket = one vertical slice a user can see or an API consumer can call, testable end to end, small enough for one PR (aim: under ~400 changed lines).
- Order: 1) walking skeleton (one request through every layer, health endpoint, `./verify.sh` green), 2) auth and accounts if the boilerplate lacks them, 3) the core "aha" journey (spec section 4), 4) remaining must-have features by dependency, 5) commercial readiness items (spec section 12: billing, legal pages, emails, analytics), 6) nice-to-haves last.
- Skip what the boilerplate already does, but add a ticket to adapt it where the spec differs.
- For each ticket: title (imperative), type, `feature: F-nn`, priority, depends_on, Goal, Minimum requirements, Not to have, and the spec's `AC-nn.m` Given/When/Then copied verbatim.

## 3. Review with the human
- Show the ordered list as a table: planned key, title, F-nn, depends on, size (S/M/L). Loop on changes. Create nothing before a "yes".

## 4. Create
- local: `node "$FORGE/scripts/forge.mjs" ticket new --title "..." --type feature --feature F-01 --priority P1 --depends APP-1`, then fill the body sections of `backlog/<KEY>.md`. Change status only with `forge.mjs ticket set KEY <status>`.
- github: `gh issue create --title "..." --body-file <tmp> --label forge` (key = `GH-<number>`); list them in `backlog/README.md` (key, title, link).
- jira: `createJiraIssue` as in `/forge:add-ticket` (assigned to the user), one at a time. Every issue, epics included, gets `labels: ["forge"]` (the board filter may depend on it). Create one Epic per spec feature group first (`E1 <name>`, ... plus an epic for deferred work), then set each ticket's `parent` to its epic. Epics are not cards on the board: tell the human to use Group -> Epic or the Backlog / Timeline tabs. Team-managed Kanban boards with the Backlog feature on keep API-created issues in the Backlog tab, off the board: tell the human to turn the Backlog feature off (Project settings -> Features) or move them to the board by hand.
- Commit `docs(backlog): plan from spec` when the user agrees.

## 5. Next
- Suggest `/forge:brainstorm <first key>`. Express mode: tickets whose ACs come straight from the approved spec get a short brainstorm (confirm hypothesis, check fit with the code, Goldfish per `brainstorm.freshReview`), and the human may GO several at once: `GO APP-1 APP-2 APP-3`. `/forge:go` still builds them one at a time, each with its own branch, red run and PR.
