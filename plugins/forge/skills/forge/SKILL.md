---
name: forge
description: Forge router for the spec-driven, test-driven SDLC + GTM workflow. Use when the user says "forge", asks "what's next", wants to start a new app, work a ticket, ship to production, or is unsure which Forge step applies. Reads project state and runs or suggests the right /forge:* step.
---

# Forge router

Forge = spec -> mockup -> schema -> scaffold (pinned boilerplate) -> backlog -> per ticket: brainstorm -> human GO -> signed red run -> code -> human review -> discovery -> spec sync -> ./verify.sh gates -> push (lean: one commit, no PR; full: stage commits, /forge:secure, PR; `cost` in .forge/config.json); then ops readiness -> ship -> launch. Every step is recorded in Git.

`FORGE` below means the Forge plugin root: two folders above this skill's base directory (the SessionStart context also prints it as "Forge scripts: <root>/scripts").

## Steps
1. Run `node "$FORGE/scripts/forge.mjs" status --json` in the project root.
2. If `forgeEnabled` is false: offer `/forge:init` (then `/forge:doctor`). Stop.
3. Read `suggestion` and the state, then pick ONE next step and tell the user in one or two sentences why:

| State | Next |
|---|---|
| No spec and no code | `/forge:spec` |
| spec draft | continue `/forge:spec`; human approves with `APPROVE SPEC` |
| spec approved, mockup missing/draft | `/forge:mockup`; human approves with `APPROVE MOCKUP` |
| mockup approved, schema missing/draft | `/forge:db`; human approves with `APPROVE SCHEMA` |
| any `unverified` approval in status | ask the human to type the APPROVE line again (a hand-edited approval does not count) |
| schema approved, no code | `/forge:scaffold` |
| code present, spec approved, empty backlog | `/forge:backlog` |
| backlog has open tickets, none `draft` / `confirmed`, or user asks which ticket to pick | `/forge:next` (ranks the backlog, recommends the top 3) |
| user describes a bug / feature with no ticket key | `/forge:add-ticket` |
| user names a ticket key (APP-12, GH-34, PROJ-123) | `/forge:brainstorm KEY` |
| a ticket is `draft` | continue brainstorm Q&A; remind: human types `GO KEY` |
| a ticket is `confirmed` | `/forge:go KEY` |
| PR merged | append discovery update (see /forge:go Stage 8), then `/forge:launch` |
| reel / short video about problems, market gaps, what to do | `/forge:reel` (gtm profile) |
| e2e regressions | `/forge:watch` |
| before release / security ticket | `/forge:secure` |
| monitoring, alerts, backups, launch checklist | `/forge:ops` |
| deploy, environments, go live | `/forge:ship` (needs `/forge:ops` readiness for production) |
| permission prompts about paths | `/forge:access` |

4. If the user asked for an action, run that skill. Otherwise suggest and wait.

## Never
- Never write production code outside `/forge:go` after a recorded GO.
- Never set `status: confirmed` or any `*_status: approved` yourself. Only the human does it by typing `GO KEY` (or `GO KEY1 KEY2 ...`) or `APPROVE SPEC|MOCKUP|SCHEMA`; the hook signs the record.
- Never deploy to production or create cloud resources without the human's explicit go-ahead.
