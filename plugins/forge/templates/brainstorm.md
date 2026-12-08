---
key: {{KEY}}
type: {{TYPE}}
title: {{TITLE}}
status: draft
confirmed_by:
confirmed_at:
created: {{DATE}}
jira: 
pr: 
---

<!--
status: draft -> confirmed (human only: type "GO {{KEY}}") -> built -> merged
Claude may never set "confirmed" or edit confirmed_by / confirmed_at (a hook blocks it).
-->

## What Jira asked
<!-- verbatim summary + link; include comments, attachments and linked issues that matter -->

## Analysis
<!-- what is asked, what is ambiguous, impacted areas (files/modules), risks, options with trade-offs, chosen option -->

## Questions and answers
<!-- Q1 ... / A1 ... (answered by: name, where: chat | Jira comment) -->

## Decisions
<!-- D1 - decision - reason -->

## Acceptance criteria
<!-- AC1: Given ... When ... Then ...   (each becomes at least one failing test) -->

## Test plan
<!-- which angles apply: unit, negative, property, integration, contract, regression, security, e2e, visual, a11y, perf, mutation -->

## Plan
<!-- written by /forge:go from superpowers:writing-plans -->

## Test evidence
<!-- red run (failing output, reason), green run, coverage on changed lines, mutation score, e2e/axe, security summary -->

## What changed
<!-- files, migrations, flags, PR link -->

## Access changes
<!-- paths the human approved outside .forge/allowed-paths, and why -->

## Test changes approved
<!-- any existing test the human allowed to change, and why -->

## Follow-ups
