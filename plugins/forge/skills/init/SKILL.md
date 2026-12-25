---
name: init
description: Enable Forge in the current project - asks the tracker and cost mode (lean or full), creates .forge/ (allowlist, config, decoys), discovery.md, brainstorm/, .gitattributes and Claude Code hard-deny rules. Use when the user wants to start using Forge in a repository or /forge says the project is not initialised.
---

# Forge init

`FORGE` = two folders above this skill's base directory.

1. Confirm the project root is a git repo (`git rev-parse --show-toplevel`). If not, ask before running `git init`.
2. Ask the user (one question at a time, skip if they already said): which tracker (`local` backlog files - default, no account needed; `github` issues; `jira` with its project key), the ticket prefix for local tickets (default `APP`), main branch name if not `main`, which folders hold source and tests, and the cost mode:
   - `lean` (default): fewer tokens, some checks traded away. Brainstorm asks batched questions, one Goldfish round, lean test plan; go makes ONE commit after the human OK, no `/forge:secure`, no design audit when a mockup covers the screen, push without a PR, the tracker is updated once.
   - `full`: accuracy first, higher token cost. The complete flow: brainstorm one question at a time with `superpowers:brainstorming`, every test angle, up to 2 Goldfish rounds; go plans with `superpowers:writing-plans`, commits red / green / refactor / docs separately, runs `/forge:secure` and the design audit on every UI change, opens the PR, and updates the tracker at start and at PR.
   The human can switch later by editing `cost` in `.forge/config.json` (Claude cannot edit it).
   Worktrees (default `on`): /forge:go builds each branch in `.forge/worktrees/<branch>` and removes it after the push, so the main checkout stays on the base branch. `off` builds in the main checkout. Stored as `worktree` in `.forge/config.json`.
   Models per stage (both cost modes; default `inherit` = the session's model): ask which of `opus` / `sonnet` / `haiku` / `fable` / `inherit` (a version like `opus-5.5` is accepted but maps to the family's latest) for brainstorm, implement and test. Cheap pattern: brainstorm `opus`, implement `sonnet`, test `haiku` or `sonnet`. Stored as `models.{brainstorm,implement,test}` in `.forge/config.json`; /forge:go runs stages in the session (subagents only for truly parallel work, with that model) and prompts `/model` when it differs; brainstorm prompts `/model`.
   Thinking effort per stage (both cost modes; default `inherit` = the session's effort): ask which of `low` / `medium` / `high` / `xhigh` / `max` / `inherit` for brainstorm, implement and test, as in Claude Code's effort setting. Higher thinks longer and costs more tokens. Cheap pattern: brainstorm `high`, implement `medium`, test `low`. Stored as `effort.{brainstorm,implement,test}`; subagents get it as their `effort`, and for a non-inherit brainstorm effort Forge tells the human once to set it in the session.
3. Run `node "$FORGE/scripts/init-project.mjs" --project . [--tracker local|github|jira] [--prefix APP] [--jira-project KEY] [--cost lean|full] [--worktree on|off] [--model-brainstorm M] [--model-implement M] [--model-test M] [--effort-brainstorm E] [--effort-implement E] [--effort-test E]`. It only creates missing files and never overwrites. (An older verify.sh is kept: to get the new one the human deletes it and re-runs init.)
4. Show the generated `.forge/allowed-paths`. Explain: Claude can only touch these paths without asking; secrets, decoys and the Forge control files are hard-denied; only the human edits the allowlist (Claude is blocked from it). If the folders differ from what the user said, give them the exact lines to add (they edit the file themselves).
5. Create branch `forge/setup` and commit the new files with message `chore(forge): init` only after the user agrees. Push and open a PR only if asked.
6. Suggest `/forge:doctor` next.
