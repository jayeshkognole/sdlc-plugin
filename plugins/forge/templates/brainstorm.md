---
key: {{KEY}}
type: {{TYPE}}
title: {{TITLE}}
status: draft
confirmed_by:
confirmed_at:
created: {{DATE}}
ticket: 
pr: 
---

<!--
status: draft -> confirmed (human only: type "GO {{KEY}}") -> built -> merged
Claude may never set "confirmed" or edit confirmed_by / confirmed_at (a hook blocks it).
After GO these sections are frozen: Hypothesis, What was asked, Non-goals, Alternatives rejected, Questions and answers,
Decisions, Acceptance criteria, Test plan. Changing them = status back to draft + a new GO.
-->

## Hypothesis
<!-- 2-3 sentences: who, what problem, what outcome; confirmed by the human before the Goldfish review -->

## What was asked
<!-- faithful summary + link / path of the ticket (backlog/KEY.md, GitHub issue or Jira); include comments, attachments and linked issues that matter -->

## Analysis
<!-- what is asked, what is ambiguous, impacted areas (files/modules), risks, options with trade-offs, chosen option -->

## Non-goals
<!-- explicitly out of scope; /forge:go stops if the work drifts into these -->

## Alternatives rejected
<!-- option - why rejected -->

## Questions and answers
<!-- Q1 ... / A1 ... (answered by: name, where: chat | Jira comment) -->

## Decisions
<!-- D1 - decision - reason -->

## Goldfish review
<!-- fresh-context review: date, verdict, findings and how each was resolved (Q/D refs) or accepted by the human -->

## Acceptance criteria
<!-- AC1: Given ... When ... Then ...   (each becomes at least one failing test) -->

## Test plan
<!-- which angles apply: unit, negative, property, integration, contract, regression, security, e2e, visual, a11y, perf, mutation -->

## Plan
<!-- written by /forge:go: | step | AC | test (file :: name, angle) | production files |  (no code) -->

## Test evidence
<!-- red run (failing output, reason), green run, coverage on changed lines, mutation score, e2e/axe, security scanners -->

## What changed
<!-- files, migrations, flags, PR link -->

## Access changes
<!-- paths the human approved outside .forge/allowed-paths, and why -->

## Test changes approved
<!-- any existing test the human allowed to change, and why -->

## Follow-ups
