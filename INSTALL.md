# Installing Forge

The fastest way: clone the repo, open Claude Code in it and say **"install this plugin"**. Claude follows the steps below.

## Requirements

| Tool | Why | Check |
|---|---|---|
| Claude Code (CLI, desktop or IDE extension) | runs the plugins | `claude --version` |
| Node.js >= 22.20 | Forge hooks and scripts | `node --version` |
| git | everything is recorded in Git | `git --version` |
| GitHub CLI, logged in (optional) | Forge opening PRs itself; otherwise you open the PR from the pushed-branch link | `gh auth status` |
| Atlassian connector (Jira) | `/forge:brainstorm`, Jira updates | `/forge:doctor` |
| Playwright + chromium (per project) | e2e tests, watchdog | `npx playwright --version` |
| agent-browser CLI (optional) | browser access for the agent | `agent-browser --version` |
| Docker (security profile, optional) | PentAGI only | `docker info` |

## 1. Install the plugins

```bash
git clone https://github.com/jayeshkognole/sdlc-plugin.git forge
cd forge
./install.sh                                  # core profile, user scope
./install.sh --profile core,design,security   # add profiles
./install.sh --profile all --with-tools       # everything + agent-browser CLI + Playwright chromium
```

Options: `--scope user|project|local` (default user), `--dry-run`, `--uninstall`.

The installer validates the marketplace, registers this folder as the `forge` marketplace and installs `forge` plus the vendored plugins of the profiles you chose. It finds the `claude` CLI on your PATH or inside the VS Code / Cursor extension. If it cannot find it, it prints the commands to paste into Claude Code instead:

```
/plugin marketplace add /path/to/forge
/plugin install forge@forge
/plugin install superpowers@forge
...
```

Plugins that are already installed from another marketplace (for example `superpowers@claude-plugins-official`) are skipped, so skills are not loaded twice.

**Restart Claude Code** after installing.

## 2. Profiles

| Profile | Plugins |
|---|---|
| core (always) | forge, superpowers, agent-browser, mutation-testing, property-based-testing |
| design | impeccable, emil, hallmark, unslop |
| data | postgres-best-practices, backend-development, api-scaffolding, database-design, c4-architecture |
| security | security-audit (Cloudflare), static-analysis, variant-analysis, differential-review, insecure-defaults, sharp-edges, supply-chain-risk-auditor (Trail of Bits), gitguardian |
| gtm | marketing-skills, sales, customer-support, marketing, hermes, hyperframes (marketing reels) |
| 3d | threejs |

Install only what you need: hundreds of skills in context make it harder for Claude to pick the right one.

## 3. Enable Forge in a project

In the project you are building (not this repo):

```
/forge:init      asks tracker and cost mode; creates .forge/ (allowlist, config, decoys), discovery.md, brainstorm/, deny rules
/forge:doctor    checks git, gh, Jira, Node, Playwright, hooks, vendored skills
/forge           tells you the next step
```

Forge's guard hooks do nothing in projects without `.forge/allowed-paths`, so installing Forge does not change how Claude behaves elsewhere.

`/forge:init` also adds this repo as a known marketplace in the project's `.claude/settings.json`, so teammates who open the project are offered the Forge plugin automatically.

Cost mode: `lean` (default) saves tokens (one commit, no `/forge:secure` in go, no PR, one tracker update); `full` runs the complete flow (stage commits, every check, PR, tracker at start and PR). Pass `--cost lean|full` or answer the question; change it later by editing `cost` in `.forge/config.json`. See README "Cost mode".

## 4. Ticket tracker (optional: Jira)

By default Forge keeps tickets as local files in `backlog/` (`tracker.type: "local"` in `.forge/config.json`), so no Jira or GitHub account is needed. To use GitHub Issues instead, run `/forge:init` with `--tracker github` (needs `gh`). To use Jira, run it with `--tracker jira --jira-project KEY` and follow the step below.

Connect Atlassian once: in Claude, Settings > Connectors > Atlassian (or add the Atlassian remote MCP server with `claude mcp add`). Then put your Jira project key in `.forge/config.json` (`jira.projectKey`) and run `/forge:doctor`.

## Updating

```bash
cd forge && git pull && ./install.sh --profile <same profiles>
```

Then restart Claude Code. Re-running the installer refreshes the marketplace and updates the installed plugins.

## Uninstall

```bash
./install.sh --uninstall
```
