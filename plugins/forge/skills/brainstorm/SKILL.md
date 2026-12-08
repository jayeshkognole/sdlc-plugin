---
name: brainstorm
description: Analyse a Jira feature or bug (by key, e.g. PROJ-123), read the relevant code and history, and ask questions until everything is resolved, recording analysis, Q&A, decisions and Given/When/Then acceptance criteria in brainstorm/KEY.md. Use when the user mentions a Jira ticket, bug or feature to work on. Never writes production code.
---

# Forge brainstorm KEY

`FORGE` = two folders above this skill's base directory. This skill only analyses and records. No production code, no tests, no branches.

## 1. Intake
- Create the record: `node "$FORGE/scripts/forge.mjs" new-brainstorm KEY --type feature|bug --title "<summary>"` (no-op if it exists; then continue from where it stopped).
- Fetch the issue with the Atlassian MCP tools (e.g. `getJiraIssue`): summary, description, acceptance criteria, comments, attachments, linked issues, status, reporter. If Jira is not connected, ask the user to paste the ticket text (and suggest `/forge:doctor`).
- Fill `## What Jira asked` (faithful summary + link) and set `jira:` in frontmatter.

## 2. Analysis
- Read `discovery.md` for related past changes and the linked `brainstorm/*.md` files.
- Read only relevant code inside the allowlist (search with Grep using a `path` inside allowed folders). Use `superpowers:brainstorming` discipline.
- For bugs: find the likely root cause and how to reproduce it (the reproduction becomes the first failing test).
- Write `## Analysis`: what is asked, what is ambiguous, impacted areas (files/modules), risks (data, security, performance, other features), 2-3 options with trade-offs, recommended option.

## 3. Questions until resolved
- Ask ONE question at a time, most decision-relevant first; offer options when possible.
- Record each as `Q<n>` / `A<n> (answered by <name>, <where>)` under `## Questions and answers`, and each resulting decision as `D<n> - decision - reason` under `## Decisions`.
- If stakeholders must answer, offer to post the open questions as a Jira comment (`addCommentToJiraIssue`) - only after the user agrees.
- Keep going until no open question remains. Do not guess.

## 4. Acceptance criteria and test plan
- `## Acceptance criteria`: `AC<n>: Given / When / Then`, concrete and testable, covering happy path, edge cases, errors, permissions. For bugs, AC1 is the reproduction.
- `## Test plan`: which test angles apply (unit, negative, property-based, integration, contract, regression, security, e2e, visual, a11y, performance, mutation) and the key cases.

## 5. Hand over for GO
- Show a short summary: chosen option, decisions, ACs, risks, files likely touched, any access outside the allowlist.
- Tell the human: "If this is right, type `GO KEY`." A hook records the GO (status confirmed, name, timestamp). You must never set `status: confirmed`; the guard blocks it.
- The status stays `draft` until then. If the human wants changes, update the file and ask again.
