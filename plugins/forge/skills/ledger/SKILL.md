---
name: ledger
description: Append the 5-line gist of a change (Ask / Confirmed / Changed / Result / Detail) for a Jira key to discovery.md, and update the "What changed" section of brainstorm/KEY.md. Use at the end of /forge:go, after a PR merges, or when the user asks to record a change.
---

# Forge ledger KEY

`FORGE` = two folders above this skill's base directory.

1. Read `brainstorm/KEY.md` (decisions, what changed, PR) and, if available, the PR state (`gh pr view --json number,state,url`) and Jira status.
2. Get a skeleton: `node "$FORGE/scripts/forge.mjs" ledger-entry KEY`.
3. Fill it - each line one short sentence, no fluff:
   ```
   ### PROJ-123 - 2026-12-07
   Ask:       Export invoices as CSV from the billing page
   Confirmed: CSV only (no XLSX), current filters respected, max 50k rows
   Changed:   api/invoices/export.ts, ui/BillingTable.tsx, 14 tests added
   Result:    PR #87 opened; Jira -> In Review
   Detail:    brainstorm/PROJ-123.md
   ```
4. APPEND it at the end of `discovery.md` (Edit adding after the last line, or `>>`). discovery.md is append-only: a hook blocks edits to existing blocks. One block per ticket; if the ticket already has a block from before merge, append a short follow-up block `### KEY - date (update)` with only the Result line.
5. Update `## What changed` in brainstorm/KEY.md; after merge set `status: merged`.
6. Commit on the ticket branch as `docs(KEY): ledger` (after merge: on a `forge/KEY-ledger` branch with a PR).
