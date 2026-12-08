---
name: add-ticket
description: Create a Jira ticket from a plain description of a bug or feature - clear title, detailed description, minimum requirements and a "Not to have" (out of scope) list - assigned to the user creating it. Use when the user says "add ticket", "create a Jira ticket/bug/story", or describes work that has no Jira key yet.
---

# Forge add-ticket

Input: a description of a bug or a feature (free text, logs, screenshots). Output: one Jira issue, assigned to the person creating it. This skill does not brainstorm or write code.

## 1. Understand
- Decide type: Bug or Story/Task (ask if unclear). Project: `jira.projectKey` in `.forge/config.json`; if empty, list projects (`getVisibleJiraProjects`) and ask.
- Optionally Grep the code (inside the allowlist) only to name affected areas correctly. Do not analyse a solution.
- Check for duplicates: `searchJiraIssuesUsingJql` with key words, `project = <KEY> AND statusCategory != Done`. If a likely duplicate exists, show it and ask whether to continue.
- Missing essentials only (who is affected, expected vs actual for bugs, the user-visible goal for features): ask ONE question at a time, max 3. Do not invent requirements; mark unknowns as open questions.

## 2. Draft (show in chat, do not create yet)
Title: imperative, specific, max ~80 chars (e.g. "Export invoices as CSV from the billing page"; for bugs: "<what breaks> when <condition>").

Description (Jira markdown):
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
- Ask: "Create this in <PROJECT> as <type>, assigned to you? (yes / edit)". Creating a Jira issue is outward-facing: never create without a yes.
- Reporter/assignee = the current user: get their account id from the connector (`atlassianUserInfo` or `lookupJiraAccountId` for the logged-in user). Never assign to someone else unless the user names them.
- `createJiraIssue` with project, issue type, summary = title, description, assignee account id. If the connector cannot set the assignee on create, call `editJiraIssue` with the assignee right after.
- If Jira is not connected, print the final title + description in chat for manual creation and suggest `/forge:doctor`.

## 4. Report
- One line: `KEY - title - link - assigned to <name>`.
- Offer the next step: `/forge:brainstorm KEY`.
