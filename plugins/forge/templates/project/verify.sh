#!/usr/bin/env bash
# Forge verify: every check a change must pass before its PR.
# Usage: ./verify.sh [KEY] [--only lint,unit,...]   (KEY defaults to the ticket in the feature/KEY-* or bug/KEY-* branch name)
# Runs, per package (React / Node / Python): format check, lint, type-check, build, unit tests with
# coverage, mutation testing on changed files; then e2e (Playwright + axe), dependency audit, licences,
# secret scan (gitleaks), SAST (semgrep), optional NFR checks, and the quality gates.
# What runs comes from each package's scripts / tool config, or from verify.commands in .forge/config.json.
# Human-owned: Claude cannot edit this file or .forge/config.json.
set -u
cd "$(dirname "$0")"
# Needs only bash and node. Uses the copy of the Forge verifier committed in this repo
# (.forge/verify/), so it runs the same on a laptop, in CI and on a machine without Claude.
# Refresh that copy with: node <forge plugin>/scripts/init-project.mjs --project . --refresh-verify
LOCAL=".forge/verify/scripts/verify.mjs"
if [ -f "$LOCAL" ]; then
  exec node "$LOCAL" --project . "$@"
fi
# Fallback for older projects: an installed Forge (FORGE_SCRIPTS, plugin root, or Claude config dir).
find_forge_scripts() {
  local c
  for c in "${FORGE_SCRIPTS:-}" "${CLAUDE_PLUGIN_ROOT:+$CLAUDE_PLUGIN_ROOT/scripts}"; do
    [ -n "$c" ] && [ -f "$c/verify.mjs" ] && { echo "$c"; return 0; }
  done
  local base="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
  c="$(ls -d "$base"/plugins/cache/*/forge/*/scripts "$base"/plugins/marketplaces/*/plugins/forge/scripts 2>/dev/null | sort -V | tail -1)"
  [ -n "$c" ] && [ -f "$c/verify.mjs" ] && { echo "$c"; return 0; }
  return 1
}
FORGE_SCRIPTS="$(find_forge_scripts)" || {
  echo "Forge verifier not found (.forge/verify/ is missing). Run: node <forge plugin>/scripts/init-project.mjs --project . --refresh-verify" >&2
  exit 2
}
exec node "$FORGE_SCRIPTS/verify.mjs" --project . "$@"
