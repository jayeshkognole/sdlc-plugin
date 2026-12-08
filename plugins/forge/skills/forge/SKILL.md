---
name: forge
description: Forge router for the spec-driven, test-driven SDLC + GTM workflow. Use when the user says "forge", asks "what's next", wants to start a new app, work a Jira ticket, or is unsure which Forge step applies. Reads project state and runs or suggests the right /forge:* step.
---

# Forge router

Forge = brainstorm -> human GO -> failing tests -> code -> gates -> PR -> discovery -> spec sync -> launch, with every step recorded in Git.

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
| schema approved, no code | `/forge:scaffold` |
| user describes a bug / feature with no Jira key | `/forge:add-ticket` |
| user names a Jira key | `/forge:brainstorm KEY` |
| a ticket is `draft` | continue brainstorm Q&A; remind: human types `GO KEY` |
| a ticket is `confirmed` | `/forge:go KEY` |
| PR merged | append discovery update (see /forge:go Stage 8), then `/forge:launch` |
| e2e regressions | `/forge:watch` |
| before release / security ticket | `/forge:secure` |
| permission prompts about paths | `/forge:access` |

4. If the user asked for an action, run that skill. Otherwise suggest and wait.

## Never
- Never write production code outside `/forge:go` after a recorded GO.
- Never set `status: confirmed` or any `*_status: approved` yourself. Only the human does it by typing `GO KEY` or `APPROVE SPEC|MOCKUP|SCHEMA`.
