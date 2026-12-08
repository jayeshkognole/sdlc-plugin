---
name: doctor
description: Check that the Forge environment works - git, GitHub CLI auth, the ticket tracker (local, GitHub or Jira via the Atlassian MCP), Node, Python and uv, Playwright and browsers, the verify.sh scanners (gitleaks, semgrep, pip-audit), the signing key, agent-browser, Docker, Forge hooks and vendored skills. Use before starting Forge work, when a Forge step fails for environmental reasons, or when the user asks to check setup.
---

# Forge doctor

`FORGE` = two folders above this skill's base directory.

1. Run `node "$FORGE/scripts/doctor.mjs" --profile <profiles>` from the project root. Use `--profile core` unless the user named others (`design,data,security,gtm,3d`). Add `--quick` when called from `/forge:go` stage 0.
2. Jira check, only when `tracker.type` is `jira` (cannot be done from a shell). Using the Atlassian MCP tools available in this session (names vary by connector, e.g. `getAccessibleAtlassianResources`, `getVisibleJiraProjects`, `searchJiraIssuesUsingJql`):
   - list accessible resources -> PASS if at least one cloud site is returned;
   - if `.forge/config.json` has `jira.projectKey`, confirm that project is visible and that one issue can be read (`project = KEY ORDER BY created DESC`, max 1).
   - if that issue exists, list its available transitions (`getTransitionsForJiraIssue`) and confirm `jira.reviewTransition` and `jira.doneTransition` from config appear (or are reachable) -> WARN with the transition names found if not;
   - if `jira.projectKey` is empty: WARN "set jira.projectKey in .forge/config.json".
   - If no Atlassian tools exist: FAIL with the fix "Connect the Atlassian connector in Claude settings (Connectors), or add the Atlassian remote MCP server with `claude mcp add`, then restart." If the connector uses a deprecated v1/SSE endpoint, tell the user to reconnect to the current endpoint.
3. Print one table: check | status | detail | fix. End with the single most important fix.
4. Do not install anything without asking. Offer exact commands (e.g. `npx playwright install chromium`, `gh auth login`).
