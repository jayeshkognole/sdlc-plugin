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
FORGE_SCRIPTS="${FORGE_SCRIPTS:-__FORGE_SCRIPTS__}"
if [ ! -f "$FORGE_SCRIPTS/verify.mjs" ]; then
  # the plugin was updated or moved: use the newest installed Forge
  FORGE_SCRIPTS="$(ls -d "$HOME"/.claude/plugins/cache/*/forge/*/scripts 2>/dev/null | sort -V | tail -1)"
fi
if [ ! -f "$FORGE_SCRIPTS/verify.mjs" ]; then
  echo "Forge scripts not found. Set FORGE_SCRIPTS=<forge plugin>/scripts or reinstall Forge." >&2
  exit 2
fi
exec node "$FORGE_SCRIPTS/verify.mjs" --project . "$@"
