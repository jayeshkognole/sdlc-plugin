---
name: brainstorm
description: Analyse a ticket (local backlog APP-12, GitHub issue GH-34 or Jira PROJ-123), read the relevant code and history, and ask questions until everything is resolved, recording analysis, Q&A, decisions and Given/When/Then acceptance criteria in brainstorm/KEY.md. Use when the user mentions a ticket, bug or feature to work on. Never writes production code.
---

# Forge brainstorm KEY

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Check every option against that load (queries, locks, payload size, fan-out, rate limits) and record the scale assumptions and risks in the analysis.**

`FORGE` = two folders above this skill's base directory. This skill only analyses and records. No production code, no tests, no branches.

Stance: never agree by default. Stress-test the ask, including the human's ideas and your own recommendation. Everything that matters must be written in brainstorm/KEY.md: /forge:go may run in a new session with only that file.

## 1. Intake
- Create the record: `node "$FORGE/scripts/forge.mjs" new-brainstorm KEY --type feature|bug --title "<summary>"` (no-op if it exists; then continue from where it stopped).
- Read the ticket from the tracker (`tracker.type` in `.forge/config.json`):
  - local: `backlog/KEY.md` (goal, requirements, not-to-have, ACs from the spec).
  - github: `gh issue view <n> --comments` (KEY `GH-<n>`).
  - jira: Atlassian MCP tools (e.g. `getJiraIssue`): summary, description, acceptance criteria, comments, attachments, linked issues, status, reporter. If Jira is not connected, ask the user to paste the ticket text (and suggest `/forge:doctor`).
- Fill `## What was asked` (faithful summary + link or path) and set `ticket:` in frontmatter.
- Express mode (ticket created by `/forge:backlog` from an approved spec, ACs already there): keep the questions to what the spec does not answer; the hypothesis and code-fit checks still apply.

## 2. Analysis
- Read `discovery.md` for related past changes and the linked `brainstorm/*.md` files.
- If `spec.md` exists, read the related features and decisions. If this ticket changes or contradicts something in spec.md (behaviour, data, stack, a past decision), record it as an explicit decision `D<n> - changes spec <section/F-nn> - reason` so the human sees it before GO; /forge:go Stage 9 applies it to spec.md.
- Read only relevant code inside the allowlist (search with Grep using a `path` inside allowed folders). Use `superpowers:brainstorming` discipline.
- For bugs: find the likely root cause and how to reproduce it (the reproduction becomes the first failing test).
- Write `## Analysis`: what is asked, what is ambiguous, impacted areas (files/modules), risks (data, security, performance, other features), 2-3 options with trade-offs, recommended option.
- Run the lenses that apply and note findings in Analysis: YAGNI (is there a simpler option?), migration / existing data, observability (logs, metrics, alerts), cost / quota, tech debt, security.
- Fill `## Non-goals` (what this ticket will NOT do) and `## Alternatives rejected` (option - reason).

## 3. Questions until resolved
- Ask ONE question at a time, most decision-relevant first.
- First pass, about the problem (who uses it, what problem, constraints, how it is handled today, how success is measured, what is out of scope): ask open questions without options, so the answer is not anchored.
- Then, for decisions between known choices: offer options.
- Record each as `Q<n>` / `A<n> (answered by <name>, <where>)` under `## Questions and answers`, and each resulting decision as `D<n> - decision - reason` under `## Decisions`.
- If stakeholders must answer, offer to post the open questions on the ticket (Jira `addCommentToJiraIssue` or `gh issue comment`) - only after the user agrees.
- Keep going until no open question remains. Do not guess.

## 4. Acceptance criteria and test plan
- `## Acceptance criteria`: `AC<n>: Given / When / Then`, concrete and testable, covering happy path, edge cases, errors, permissions. For bugs, AC1 is the reproduction.
- `## Test plan`: which test angles apply (unit, negative, property-based, integration, contract, regression, security, e2e, visual, a11y, performance, mutation) and the key cases.

## 5. Hypothesis gate
- Write `## Hypothesis`: 2-3 sentences (who, what problem, what outcome). Show it and ask: "Is this right? Reply yes, or correct it." Loop until the human agrees. No Goldfish review before that.

## 6. Goldfish review (one fresh-context reviewer)
- Run it per `brainstorm.freshReview` in `.forge/config.json`: `always`; `off`; `auto` (default) = run for features, and for bugs only when they touch more than one module, data, auth or money.
- Spawn exactly ONE subagent: `forge:goldfish` (Agent tool, subagent_type `forge:goldfish` or `goldfish`). Prompt: only the path `brainstorm/KEY.md`. Do not pass conversation context or your summary: that defeats it. Never run more than one reviewer per round, and never do the review yourself in this context (that is not a Goldfish review); if subagents are unavailable, say so and skip.
- Record verdict and findings under `## Goldfish review`. Turn each blocker/major finding into a question for the human (back to step 3), one at a time; minor ones: list them and let the human accept or address.
- Rerun the Goldfish only if answers changed the ACs or decisions materially, at most 2 rounds per ticket. Stop when the verdict is `ready` or the human accepts the remaining findings.

## 7. Hand over for GO
- As soon as the brainstorm is finalised (no open questions), write/update `## What changed` in brainstorm/KEY.md as the agreed plan: chosen option, decisions, files/areas to touch. Re-update it whenever the human asks for changes. (/forge:go later replaces it with what was actually built.)
- Show a short summary: hypothesis, chosen option, decisions, non-goals, ACs, Goldfish verdict and any accepted findings, risks, files likely touched, any access outside the allowlist.
- Tell the human: "If this is right, type `GO KEY`." A hook records the GO (status confirmed, name, timestamp, signed). You must never set `status: confirmed`; the guard blocks it. After GO the hypothesis, Q&A, decisions, non-goals, alternatives, ACs and test plan are frozen; changing them means status back to draft and a new GO.
- The status stays `draft` until then. If the human wants changes, update the file and ask again.
