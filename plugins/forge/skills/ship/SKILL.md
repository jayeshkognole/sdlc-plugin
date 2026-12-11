---
name: ship
description: Cloud-agnostic path to production - containerise each service, 12-factor config with validated env, health and readiness endpoints, migrations as a release step, staging then production with smoke tests and a rollback plan, release versioning and changelog. Keeps the target cloud "undecided" until the human picks one, then adds the provider-specific config. Use before the first release, or when the user asks to deploy, go live, release or set up environments.
---

# Forge ship

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Size for that load: horizontal scaling, autoscaling, connection limits, CDN and caching, zero-downtime deploys and migrations, a load test before launch.**

`FORGE` = two folders above this skill's base directory. Plan: `deploy/plan.md` (copy from `$FORGE/templates/deploy/plan.md` if missing). Config: `.forge/config.json` -> `deploy.target` (`undecided` until the human chooses; human-owned file), `deploy.environments`.

Work on branch `forge/ship-<name>`. Everything here is code and docs in the repo; nothing is deployed without the human.

## 0. Gate
- `./verify.sh` green on the base branch.
- `node "$FORGE/scripts/forge.mjs" readiness` (checklist from `/forge:ops`). Open **required** items block production (list them and stop); staging is fine.

## 1. Provider-neutral foundation (now, whatever the cloud)
- Containers: one production `Dockerfile` per service: multi-stage, pinned base image (digest or exact minor), non-root user, `HEALTHCHECK`, runtime deps only, `.dockerignore`.
  - Node: `node:<lts>-slim`, `npm ci --omit=dev` (or the pnpm equivalent).
  - Python: `python:3.x-slim` + `uv sync --frozen --no-dev` (or pip with hashes).
  - React SPA: build stage + static server (nginx / caddy) with SPA fallback and long-cache headers for hashed assets.
- `compose.yaml` that runs the whole stack like production (app, db, cache, worker) for local smoke tests.
- Config: 12-factor. Every setting from env vars, read by one typed config module validated at boot (zod / envalid for Node, pydantic-settings for Python) that fails fast. `.env.example` lists every variable with a comment. Secrets never in the repo or the image.
- Endpoints: `GET /healthz` (process up) and `GET /readyz` (db and dependencies reachable), outside auth and rate limits.
- Migrations: a separate release step (job, init container or pre-deploy command), forward-only, compatible with the previous release (expand, migrate, contract).
- Graceful shutdown on SIGTERM: stop accepting, finish in-flight requests, close pools.
- Release: semantic version, `CHANGELOG.md` from conventional commits, images tagged with the version and the git SHA.
- Smoke tests: Playwright tests tagged `@smoke` that run against `BASE_URL` (health, login, core journey).
- Fill `deploy/plan.md`: environments, services, data stores, variables (names only), release steps, rollback, DNS/TLS. Leave "Target: undecided".

## 2. Choose the target (the human decides)
Offer 3 options that fit the stack and budget, with trade-offs: cost at launch and at 10x, managed Postgres, ops effort, lock-in, regions / data residency (spec section 9). Typical families: container PaaS (Fly.io, Render, Railway), hyperscaler containers (AWS App Runner / ECS, GCP Cloud Run, Azure Container Apps), or Vercel / Netlify for a Next.js or SPA front end plus a PaaS for the API. The human sets `deploy.target`.

## 3. Provider-specific (only after `deploy.target` is set)
- Add `deploy/<target>/` with the provider config as code (e.g. `fly.toml`, `render.yaml`, Terraform / OpenTofu for hyperscalers), secret *names* per environment (the human sets the values in the provider), and the exact deploy and rollback commands in `deploy/plan.md` "Provider".
- Staging first: the human runs or approves the deploy; run `@smoke` against staging; record the result under "Releases".
- Production only when the human says so: deploy, run `@smoke`, watch error rate and p95 latency for 15 minutes (`/forge:ops`); on failure follow "Rollback".

## Never
Deploy to production, create cloud resources, spend money, or set secrets without the human's explicit go-ahead in this session. Never print secret values.

Commit `chore(ship): <what>`; PR when the user agrees. Append a discovery.md block `### ship-<name> - date`.
