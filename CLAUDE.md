# Forge repository - instructions for Claude

This repo is a Claude Code plugin marketplace. It contains the **forge** plugin (`plugins/forge/`) and pinned, vendored third-party plugins (`vendor/`).

## If the user asks to install Forge / "install this plugin"
Follow `INSTALL.md` exactly:
1. Ask which profiles they want if they did not say: `core` (always), `design`, `data`, `security`, `gtm`, `3d`, or `all`. Default: `core`.
2. Run `./install.sh --profile <profiles>` from the repo root (add `--with-tools` only if they agree to install the agent-browser CLI globally and Playwright's chromium).
3. Report the result, then tell them to restart Claude Code and run `/forge:init` and `/forge:doctor` in their project.
Do not edit `~/.claude/settings.json` by hand; the installer uses the `claude plugin` CLI. If the CLI is not found, show the `/plugin ...` commands the installer prints.

## If the user asks to update vendored skills
`node scripts/sync-vendor.mjs --update [name...]`, then show the diff of every changed `SKILL.md` / hook / script and wait for their review before committing. Vendored files are prompts and code that run on their machine.

## Working on Forge itself
- Plugin code: `plugins/forge/` (skills, hooks, scripts, templates). No npm dependencies; Node >= 22.20.
- Tests: `npm test` (node:test). Add a test for every guard change.
- Validate: `claude plugin validate .` (marketplace) and `claude plugin validate plugins/forge`.
- Never hand-edit `.claude-plugin/marketplace.json` or `THIRD_PARTY.md`; run `node scripts/build-marketplace.mjs`.

## Output rule (all tools, skills and plugins)
Reply with only the necessary text, to save tokens. No preamble, recap, filler or restating the request. Short results, exact paths, commands and numbers. Elaborate only if asked. Forge's SessionStart hook injects this same rule into every Forge project session, so it also covers the vendored plugins.

## Edit rule (all tools, skills and plugins)
Change files only with the Edit / Write tools. Use Bash to run commands, never to modify files (no sed -i, heredocs, echo > or scripts that rewrite files). Forge's SessionStart hook injects this same rule into every Forge project session.

## Subagent rule (all tools, skills and plugins)
Spawn a subagent only when there is independent work that must run in parallel. Sequential or dependent work (reviews, planning, one stage after another) is done in the main session. Forge's SessionStart hook injects this same rule into every Forge project session.

## Scale rule (all work)
For every change or decision, assume at least 100,000 (1 lakh) users will use it, many at once: bounded queries, indexes, no N+1, rate limits, timeouts, idempotency, background jobs for slow work, safe migrations, load tests on hot paths. Forge's SessionStart hook injects this same rule into every Forge project session.
