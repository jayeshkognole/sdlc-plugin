#!/usr/bin/env bash
# One-command install of Forge into Claude Code. See INSTALL.md.
#   ./install.sh                      core profile, user scope
#   ./install.sh --profile core,design,security
#   ./install.sh --profile all --with-tools
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js >= 22.20 is required (https://nodejs.org or: nvm install 22)" >&2
  exit 1
fi
exec node scripts/install.mjs "$@"
