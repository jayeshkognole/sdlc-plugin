#!/usr/bin/env bash
# Forge verify: runs every test end to end, then the quality gates.
# Usage: ./verify.sh [KEY]      (KEY defaults to the ticket in the forge/KEY-* branch name)
# Exit 0 only if unit/integration, e2e (if configured) and gates all pass.
# Security scanning is NOT here: use /forge:secure.
# Human-owned: Claude cannot edit this file. Adjust the commands to your stack.
set -u
cd "$(dirname "$0")"
FORGE_SCRIPTS="${FORGE_SCRIPTS:-__FORGE_SCRIPTS__}"
KEY="${1:-$(git rev-parse --abbrev-ref HEAD | sed -nE 's#^forge/([A-Z][A-Z0-9_]*-[0-9]+).*#\1#p')}"
KEY="${KEY:-change}"
fail=0
step() { printf '\n== %s ==\n' "$1"; }
cfg() { node -e "try{const c=JSON.parse(require('fs').readFileSync('.forge/config.json','utf8'));console.log(($1)??'')}catch{console.log('')}"; }

# 1. Unit + integration (with LCOV coverage for the gates)
step "unit + integration"
if [ -f package.json ]; then
  if grep -q '"vitest"' package.json; then npx vitest run --coverage --coverage.reporter=lcov || fail=1
  elif grep -q '"jest"' package.json; then npx jest --coverage --coverageReporters=lcov || fail=1
  else npm test --silent || fail=1; fi
elif [ -f pyproject.toml ] || [ -f pytest.ini ] || [ -f setup.py ]; then
  python3 -m pytest --cov --cov-report=lcov:coverage/lcov.info || fail=1
elif [ -f go.mod ]; then go test ./... || fail=1
elif [ -f Cargo.toml ]; then cargo test || fail=1
elif [ -f pom.xml ]; then mvn -q test || fail=1
elif [ -f gradlew ]; then ./gradlew test || fail=1
else echo "no known test runner found: edit verify.sh"; fail=1; fi

# 2. End to end (Playwright + axe), if configured
e2e_exit=0
if ls playwright.config.* >/dev/null 2>&1; then
  step "e2e (playwright + axe)"
  $(cfg "c.e2e&&c.e2e.command||'npx playwright test'") || e2e_exit=$?
  [ "$e2e_exit" -ne 0 ] && fail=1
fi

# 3. Mutation testing on changed files, if configured
mut_tool=none
BASE="$(cfg "c.baseBranch||'master'")"
CHANGED="$(git diff --name-only "origin/$BASE"...HEAD -- . ':!*test*' ':!*spec*' 2>/dev/null | grep -E '\.(ts|tsx|js|jsx|py)$' | paste -sd, -)"
if [ -n "$CHANGED" ]; then
  if ls stryker.conf.* .stryker* >/dev/null 2>&1 || grep -q '"@stryker-mutator' package.json 2>/dev/null; then
    step "mutation (stryker)"; mut_tool=stryker
    npx stryker run --mutate "$CHANGED" --reporters json || true
  elif command -v mutmut >/dev/null 2>&1 && [ -f pyproject.toml ]; then
    step "mutation (mutmut)"; mut_tool=mutmut
    mutmut run || true; mutmut export-cicd-stats || true
  fi
fi

# 4. Quality gates (changed-line coverage, mutation score, e2e result)
step "gates"
node "$FORGE_SCRIPTS/gates.mjs" --key "$KEY" --e2e-exit "$e2e_exit" --mutation-tool "$mut_tool" || fail=1

printf '\n'
if [ "$fail" -eq 0 ]; then echo "VERIFY PASSED ($KEY)"; else echo "VERIFY FAILED ($KEY)"; fi
exit "$fail"
