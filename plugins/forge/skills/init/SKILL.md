---
name: init
description: Enable Forge in the current project - creates .forge/ (allowlist, config, decoys, GO log), discovery.md, brainstorm/, .gitattributes and Claude Code hard-deny rules. Use when the user wants to start using Forge in a repository or /forge says the project is not initialised.
---

# Forge init

`FORGE` = two folders above this skill's base directory.

1. Confirm the project root is a git repo (`git rev-parse --show-toplevel`). If not, ask before running `git init`.
2. Ask the user (one question at a time, skip if they already said): which tracker (`local` backlog files - default, no account needed; `github` issues; `jira` with its project key), the ticket prefix for local tickets (default `APP`), main branch name if not `main`, and which folders hold source and tests.
3. Run `node "$FORGE/scripts/init-project.mjs" --project . [--tracker local|github|jira] [--prefix APP] [--jira-project KEY]`. It only creates missing files and never overwrites. (An older verify.sh is kept: to get the new one the human deletes it and re-runs init.)
4. Show the generated `.forge/allowed-paths`. Explain: Claude can only touch these paths without asking; secrets, decoys and the Forge control files are hard-denied; only the human edits the allowlist (Claude is blocked from it). If the folders differ from what the user said, give them the exact lines to add (they edit the file themselves).
5. Create branch `forge/setup` and commit the new files with message `chore(forge): init` only after the user agrees. Push and open a PR only if asked.
6. Suggest `/forge:doctor` next.
