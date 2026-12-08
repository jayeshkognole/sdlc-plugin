---
name: access
description: Show which paths Claude may access in this Forge project, check specific paths, or request that the human widen the allowlist. Use when a Forge permission prompt or denial mentions .forge/allowed-paths, or when work needs files outside the allowed area.
---

# Forge access

`FORGE` = two folders above this skill's base directory.

- Show: `node "$FORGE/scripts/forge.mjs" access` (allowlist, hard-deny, human-only files).
- Check: `node "$FORGE/scripts/forge.mjs" access check <path> [...]` -> read/write decision per path.

## Requesting more access
Claude cannot change `.forge/allowed-paths` (hard-denied). To request:
1. State the narrowest glob needed (e.g. `infra/terraform/modules/vpc/**`, never `**`), and why, tied to the ticket.
2. Give the human the exact line to add, e.g. `echo 'infra/terraform/modules/vpc/**' >> .forge/allowed-paths` to run themselves (prefix with `!` in Claude Code, or in their terminal).
3. After they confirm, record it in `brainstorm/KEY.md` under `## Access changes` (glob, reason, approved by, date).
One-off access: the human can simply approve the permission prompt; still note it under Access changes.
