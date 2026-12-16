---
name: next
description: Pick the next tickets to work on - pull the open tickets from the configured tracker (local backlog/, GitHub Issues or Jira), drop blocked and in-flight ones, rank the rest (priority, what they unblock, bug, readiness, age), check the top candidates against the code (files touched, size, overlap, conflicts with open branches) and recommend the best 3 with reasons and the next command. Read-only. Use when the user asks "what's next", "what should I pick up", "which tickets first" or "/forge:next".
---

# Forge next

Read-only: never change a ticket's status, assignee or fields, and never write project files.

`FORGE` = two folders above this skill's base directory. Tracker: `.forge/config.json` -> `tracker.type` (`local` | `github` | `jira`), `jira.projectKey`. Flags: `--mine` (only tickets assigned to the user), `--top N` (default 3).

## 1. Pull open tickets (bounded: at most 200)
- local: nothing to pull; `next.mjs` reads `backlog/`.
- github: `gh issue list --state open --limit 200 --json number,title,labels,assignees,createdAt,body` (add `--assignee @me` for `--mine`). Key `GH-<number>`; priority from a `P0`..`P4` / `priority:*` label; `type: bug` if labelled bug; `depends_on` from "depends on #n" / "blocked by #n" in the body; `hasAC` if the body has Given/When/Then or `AC-`.
- jira: `searchJiraIssuesUsingJql` with `project = <projectKey> AND statusCategory != Done ORDER BY priority DESC, created ASC` (add `AND assignee = currentUser()` for `--mine`), fields `summary,issuetype,status,priority,created,issuelinks,description`, page size 50, stop at 200. `depends_on` = inward "is blocked by" links; `status` from statusCategory (To Do -> todo, In Progress -> in-progress, Done -> done).
- Remote trackers: write the normalised array `[{key,title,type,status,priority,depends_on,created,hasAC}]` to a file in the session's temp/scratch folder (never in the project).

## 2. Rank
`node "$FORGE/scripts/next.mjs" [--input <file>] [--top 3] [--candidates 10] [--mine]`
It skips done, in-progress/review and tickets with a local `feature/`, `bug/` or `forge/` branch, holds back tickets blocked by an open one, and scores the rest. Trust the score; only the code check below may reorder.

## 3. Check the top candidates against the code (only the `candidates` list, at most 10)
For each: read its title/description (and brainstorm/KEY.md if any), Grep for the modules, routes, tables and components it names, and note:
- files/areas it touches and a size: S (<100 lines, 1-3 files), M (<400), L (more: suggest splitting with `/forge:add-ticket`);
- overlap with other candidates (same files -> good to build together: `GO KEY1 KEY2`);
- conflict with open branches: `git diff --stat <base>...<branch>` for local feature/bug branches touching the same files -> lower it, say why;
- unclear scope (no AC, vague title) -> lower it, suggest `/forge:brainstorm KEY` first.
Reorder only for a clear reason (L size, conflict, unclear scope) and say it.

## 4. Answer
One table, the top N only:
`| # | key | title | why (score reasons + code finding) | size | risk | next |`
`next` = `/forge:brainstorm KEY`, or `GO KEY` if already confirmed. Then at most 3 lines: a pair worth batching, blocked tickets that the picks unblock, and how many open tickets were skipped and why. Nothing else.
