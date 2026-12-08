---
name: scaffold
description: Pick and pull the best-fit open-source starter for the app from Forge's curated boilerplate allowlist (templates.yml), strip demo code, and wire tests, Playwright and Forge hooks. Use after spec/mockup/schema are approved, or when the user asks for a boilerplate or project skeleton.
---

# Forge scaffold (new-app track, step 4)

`FORGE` = two folders above this skill's base directory. Allowlist: `$FORGE/templates/templates.yml`.

1. Read spec.md section 10 (tech stack) and the schema. Score each template in templates.yml by stack overlap.
2. Re-verify the top candidates live with `gh api repos/<repo>`: licence in `allowed_licences`, `pushed_at` within `max_days_since_commit`, `stargazers_count >= min_stars`. Drop any that fail and say why.
3. Present the top 2-3 with trade-offs (fit, maturity, what you would remove). The human picks. Never use a repo that is not in templates.yml; if none fit, say so and suggest the human add one.
4. Generate with the entry's `how` command into the project (or a temp dir then move), on branch `forge/scaffold`.
5. Clean up: remove demo pages/data, unused deps; keep licence notices.
6. Wire testing: unit runner with LCOV coverage (Vitest/Jest `--coverage` + `lcov` reporter, or pytest-cov `--cov-report=lcov`), Playwright (`npm i -D @playwright/test @axe-core/playwright`, `npx playwright install chromium`), mutation testing (Stryker for JS/TS with `json` reporter, or mutmut for Python). Generate first Playwright smoke tests from the mockup's `testid-map`.
7. Apply the migration from `/forge:db`; run the full suite green.
8. Run `/forge:init` if `.forge/` is missing. Commit `chore(scaffold): <template id>`; PR only when the user agrees.
