---
name: brainstorm
description: Analyse one ticket or several together (local backlog APP-12, GitHub issue GH-34 or Jira PROJ-123; e.g. /forge:brainstorm APP-1 APP-2), read the relevant code and history, and ask questions until everything is resolved, recording analysis, Q&A, decisions and Given/When/Then acceptance criteria in brainstorm/KEY.md. Use when the user mentions a ticket, bug or feature to work on. Never writes production code.
---

# Forge brainstorm KEY [KEY...]

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Check every option against that load (queries, locks, payload size, fan-out, rate limits) and record the scale assumptions and risks in the analysis.**

`FORGE` = two folders above this skill's base directory. This skill only analyses and records. No production code, no tests, no branches, no commits: never run `git add` / `git commit`. brainstorm/KEY.md stays uncommitted; /forge:go commits it.

Model: read `models.brainstorm` in `.forge/config.json` (`forge.mjs status --json` shows it as `models`). The interactive Q&A runs in this session's model: if the value is not `inherit` and differs from the current model, say once "brainstorm model is set to X: switch with /model X for best cost" and continue. No subagents are used here (nothing in brainstorm runs in parallel).
Effort: `effort.brainstorm` (status shows `effort`). Not `inherit` -> say once "brainstorm thinking effort is set to X: set it for this session in /model" if the session differs.

Cost mode: read `cost` in `.forge/config.json` (human-owned). `full` -> also read `references/full.md` (next to this file); its overrides win. `lean` or missing -> this file only.

## Several tickets at once (`/forge:brainstorm APP-1 APP-2 ...`)
One session for all of them; each ticket keeps its own `brainstorm/KEY.md` (GO, gate and /forge:go read them per ticket). Where a step says KEY, do it for each KEY:
- Intake: `new-brainstorm` and read the ticket for each; size each.
- Analysis: read the shared code, discovery.md and spec.md ONCE; write each ticket's `## Analysis` with only its own part. Find overlaps (same files, same data, one depending on another) and conflicts (one's goal is another's non-goal, incompatible options) and say them first; a conflict is the first question.
- Questions: one queue for all tickets, most decision-relevant first; never ask the same thing twice. Prefix each question with the ticket(s) it affects. Record each Q/A and D in every brainstorm/KEY.md it affects (a shared decision: same `D<n>` text in each, `(shared with APP-2)`).
- ACs, test plan, hypothesis: per ticket. Show all hypotheses in one message; the human confirms or corrects each.
- Goldfish: ONE reviewer for the whole run, given every path (`brainstorm/APP-1.md brainstorm/APP-2.md`); it reports per ticket. Same one-round rule.
- Hand over: one summary per ticket, then "If these are right, type `GO APP-1 APP-2`" (builds them together on one branch, one commit). The human may GO only some; the rest stay draft.
- Too many to hold in one record set (more than ~5, or unrelated areas): say so and suggest splitting into groups.

Stance: never agree by default. Stress-test the ask, including the human's ideas and your own recommendation. Everything that matters must be written in brainstorm/KEY.md: /forge:go may run in a new session with only that file.

## 1. Intake
- Create the record: `node "$FORGE/scripts/forge.mjs" new-brainstorm KEY --type feature|bug --title "<summary>"` (no-op if it exists; then continue from where it stopped).
- Read the ticket from the tracker (`tracker.type` in `.forge/config.json`):
  - local: `backlog/KEY.md` (goal, requirements, not-to-have, ACs from the spec).
  - github: `gh issue view <n> --comments` (KEY `GH-<n>`).
  - jira: Atlassian MCP tools (e.g. `getJiraIssue`): summary, description, acceptance criteria, comments, attachments, linked issues, status, reporter. If Jira is not connected, ask the user to paste the ticket text (and suggest `/forge:doctor`).
- Fill `## What was asked` (faithful summary + link or path) and set `ticket:` in frontmatter.
- Express mode (ticket created by `/forge:backlog` from an approved spec, ACs already there): keep the questions to what the spec does not answer; the hypothesis and code-fit checks still apply.
- Size it and say the size in one line (the human can override):
  - small: a bug, or one module with no data model, auth, money or public API change.
  - normal: everything else.

## 2. Analysis
- Read `discovery.md` for related past changes and the linked `brainstorm/*.md` files.
- If `spec.md` exists, read the related features and decisions. If this ticket changes or contradicts something in spec.md (behaviour, data, stack, a past decision), record it as an explicit decision `D<n> - changes spec <section/F-nn> - reason` so the human sees it before GO; /forge:go Stage 9 applies it to spec.md.
- Read only relevant code inside the allowlist (search with Grep using a `path` inside allowed folders).
- Brainstorming discipline (inline; do not load `superpowers:brainstorming` by default):
  - Look before you ask: never ask what the ticket, spec, discovery.md or code already answers, or reopen a decision already made.
  - Ask only when the answer changes what gets built. Otherwise propose your call with a reason and let the human correct it; say every default out loud.
  - Make each question specific: build it on their last answer or on something you found in the code, and say what the answer would change.
  - Normal-size feature with a new module, new data model or several areas: you may load `superpowers:brainstorming` for its questioning discipline only. Skip its design doc, visual companion, builder check and writing-plans handoff; brainstorm/KEY.md is the only record.
- For bugs: find the likely root cause and how to reproduce it (the reproduction becomes the first failing test).
- Write `## Analysis`: what is asked, what is ambiguous, impacted areas (files/modules), risks (data, security, performance, other features), options with trade-offs, recommended option.
  - small: one option (plus one line on why not the obvious alternative), only the lenses that apply, `n/a` lines are fine.
  - normal: 2-3 options; run every lens that applies: YAGNI (simpler option?), migration / existing data, observability (logs, metrics, alerts), cost / quota, tech debt, security.
- Fill `## Non-goals` (what this ticket will NOT do) and `## Alternatives rejected` (option - reason; small tickets: one line or `n/a`).

## 3. Questions until resolved
- Most decision-relevant first.
- First pass, about the problem (who uses it, what problem, constraints, how it is handled today, how success is measured, what is out of scope): open questions without options, so the answer is not anchored; one or two per message.
- Then batch: ask 2-4 independent questions in one message (`AskUserQuestion` when the choices can be named, each with trade-offs and your pick). A question whose answer depends on another waits for the next message.
- Record each as `Q<n>` / `A<n> (answered by <name>, <where>)` under `## Questions and answers`, and each resulting decision as `D<n> - decision - reason` under `## Decisions`.
- If stakeholders must answer, offer to post the open questions on the ticket (Jira `addCommentToJiraIssue` or `gh issue comment`) - only after the user agrees.
- Keep going until no open question remains. Do not guess.

## 4. Acceptance criteria and test plan
- `## Acceptance criteria`: `AC<n>: Given / When / Then`, concrete and testable, covering happy path, edge cases, errors, permissions. For bugs, AC1 is the reproduction.
- `## Test plan`: one line per AC: `AC<n> -> <level> - <key cases>`. Lean, sized to the change:
  - Each AC is proved once, at the lowest level that can prove it (unit < integration < e2e). Do not test the same behaviour at several levels.
  - Variants of one behaviour go in one parametrised / table test, not separate tests. Extend an existing test file before adding new ones.
  - small: one test per AC (bug: the reproduction as a regression test), plus a negative case only where the AC has an error path. No property, contract, e2e or performance tests unless an AC needs them.
  - normal: add an angle only where it applies to an AC: property-based for pure logic with wide input ranges, integration for DB/queries, contract for a public API change, security for auth/IDOR/injection, e2e + axe only for a new or changed user journey, performance for a hot path.
  - Extra tests beyond this only to meet the verify gates (changed-line coverage, surviving mutants).

## 5. Hypothesis gate
- Write `## Hypothesis`: 2-3 sentences (who, what problem, what outcome). Show it and ask: "Is this right? Reply yes, or correct it." Loop until the human agrees. No Goldfish review before that.

## 6. Goldfish review (one reviewer, one round)
- Subagent rule: a review is not parallel work, so the Goldfish does NOT run by default. Run it only when the human explicitly asks for it in this run (then regardless of `brainstorm.freshReview`); otherwise skip it, write `Goldfish: skipped (no parallel work)` under `## Goldfish review`, and go to step 7.
- When asked: spawn exactly ONE subagent: `forge:goldfish` (Agent tool, subagent_type `forge:goldfish` or `goldfish`, `model` / `effort` from config unless `inherit`). Prompt: only the path `brainstorm/KEY.md`. Do not pass conversation context or your summary: that defeats it. Never run more than one reviewer per round, and never do the review yourself in this context (that is not a Goldfish review).
- Record verdict and findings under `## Goldfish review`. Turn each blocker/major finding into a question for the human (back to step 3), one at a time; minor ones: list them and let the human accept or address.
- Exactly one round per ticket: never rerun the Goldfish. Resolve its findings with the human; the review is done when each finding is answered or accepted.

## 7. Hand over for GO
- As soon as the brainstorm is finalised (no open questions), write/update `## What changed` in brainstorm/KEY.md as the agreed plan: chosen option, decisions, files/areas to touch. Re-update it whenever the human asks for changes. (/forge:go later replaces it with what was actually built.)
- Show a short summary: hypothesis, chosen option, decisions, non-goals, ACs, Goldfish verdict and any accepted findings, risks, files likely touched, any access outside the allowlist.
- Tell the human: "If this is right, type `GO KEY`." A hook records the GO (status confirmed, name, timestamp, signed). You must never set `status: confirmed`; the guard blocks it. After GO the hypothesis, Q&A, decisions, non-goals, alternatives, ACs and test plan are frozen; changing them means status back to draft and a new GO.
- The status stays `draft` until then. If the human wants changes, update the file and ask again.
