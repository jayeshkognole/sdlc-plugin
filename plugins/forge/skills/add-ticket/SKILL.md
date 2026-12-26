---
name: add-ticket
description: Create a ticket in the configured tracker (local backlog/ file, GitHub issue or Jira) from a plain description of a bug or feature - clear title, detailed description, minimum requirements and a "Not to have" (out of scope) list - assigned to the user creating it. Use when the user says "add ticket", "create a ticket / bug / story / issue", or describes work that has no ticket key yet.
---

# Forge add-ticket

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Note any scale impact (large lists, heavy queries, many concurrent users) in the ticket description and requirements.**

Input: a description of a bug or a feature (free text, logs, screenshots). Output: one ticket in the tracker set by `tracker.type` in `.forge/config.json` (`local` default, `github`, `jira`). This skill does not brainstorm or write code.

## 1. Understand
- Decide type: bug or feature / chore (ask if unclear). Jira only: project from `jira.projectKey`; if empty, list projects (`getVisibleJiraProjects`) and ask.
- Optionally Grep the code (inside the allowlist) only to name affected areas correctly. Do not analyse a solution.
- Check for duplicates: local `forge.mjs ticket list`; github `gh issue list --search "<words>" --state open`; jira `searchJiraIssuesUsingJql` (`project = <KEY> AND statusCategory != Done`). If a likely duplicate exists, show it and ask whether to continue.
- Missing essentials only (who is affected, expected vs actual for bugs, the user-visible goal for features): ask ONE question at a time, max 3. Do not invent requirements; mark unknowns as open questions.

## 2. Draft (show in chat, do not create yet)
Title: imperative, specific, max ~80 chars (e.g. "Export invoices as CSV from the billing page"; for bugs: "<what breaks> when <condition>").

Description (markdown):
```
## Context
Why this matters / who is affected.

## Problem            (bug: Steps to reproduce / Expected / Actual / Environment / Frequency)
## Goal               (feature: what the user can do afterwards)

## Minimum requirements
- R1 ... (the smallest set that makes this done; each one testable)

## Not to have (out of scope)
- ... (explicitly excluded, to stop scope creep)

## Acceptance hints
- Given / When / Then for the main path (refined later by /forge:brainstorm)

## Open questions
- ... (or "none")

## Affected areas (if known)
- files / modules / screens
```
Keep requirements minimal: if an item is "nice to have", move it to "Not to have" or a follow-up, and say so.

## 3. Confirm, then create
- Ask: "Create this as <type> in <tracker>? (yes / edit)". GitHub and Jira are outward-facing: never create without a yes.
- local: `node "$FORGE/scripts/forge.mjs" ticket new --title "<title>" --type <bug|feature|chore>` (`FORGE` = two folders above this skill's base directory), then write the description sections into `backlog/<KEY>.md`.
- github: `gh issue create --title "<title>" --body-file <tmp> --assignee @me`; KEY = `GH-<number>`.
- jira: reporter/assignee = the current user (`atlassianUserInfo` or `lookupJiraAccountId`); `createJiraIssue` with project, issue type, summary, description, assignee, `labels: ["forge"]` (always; the board filter may depend on it) and `parent` = the epic when one applies (epics are not shown as board cards); if the assignee cannot be set on create, `editJiraIssue` right after. Never assign to someone else unless the user names them.
- If the tracker is not reachable, print the final title + description in chat and suggest `/forge:doctor`.

## 4. Report
- One line: `KEY - title - link - assigned to <name>`.
- Offer the next step: `/forge:brainstorm KEY`.
