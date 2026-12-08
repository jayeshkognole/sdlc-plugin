#!/usr/bin/env bash
# Forge verify: every check a change must pass before its PR.
# Usage: ./verify.sh [KEY] [--only lint,unit,...]   (KEY defaults to the ticket in the forge/KEY-* branch name)
# Runs, per package (React / Node / Python): format check, lint, type-check, build, unit tests with
# coverage, mutation testing on changed files; then e2e (Playwright + axe), dependency audit, licences,
# secret scan (gitleaks), SAST (semgrep), optional NFR checks, and the quality gates.
# What runs comes from each package's scripts / tool config, or from verify.commands in .forge/config.json.
# Human-owned: Claude cannot edit this file or .forge/config.json.
set -u
cd "$(dirname "$0")"
# Locate the Forge scripts without any machine-specific path: an explicit FORGE_SCRIPTS wins,
# then the plugin root Claude exports, then the newest installed Forge in the Claude config dir.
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
  echo "Forge scripts not found. Install Forge (./install.sh in the Forge repo) or set FORGE_SCRIPTS=<forge plugin>/scripts." >&2
  exit 2
}
exec node "$FORGE_SCRIPTS/verify.mjs" --project . "$@"
