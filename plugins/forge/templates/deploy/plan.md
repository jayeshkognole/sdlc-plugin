# Deployment plan

Target: undecided   <!-- set deploy.target in .forge/config.json (human), then /forge:ship fills in the provider section -->

## Environments
| Environment | URL | Purpose | Data |
|---|---|---|---|
| staging | | release candidate, smoke tests | seeded test data |
| production | | customers | real data, backups on |

## Services
| Service | Image / build | Port | Health | Scaling | Depends on |
|---|---|---|---|---|---|

## Data stores
| Store | Engine / version | Backups | Region |
|---|---|---|---|

## Configuration
Every variable from `.env.example`, by environment. Secret values live only in the provider's secret store.
| Variable | Secret? | staging | production |
|---|---|---|---|

## Release steps
1. `./verify.sh` green on the release commit; `forge.mjs readiness` has no open required items (production only).
2. Build and tag images `<version>` and `<git sha>`.
3. Run migrations (release step).
4. Deploy staging; run `@smoke` tests against staging.
5. Human go-ahead; deploy production; run `@smoke`; watch errors and p95 latency for 15 minutes.

## Rollback
1. Redeploy the previous image tag.
2. Migrations are expand / contract, so the previous release works with the new schema.
3. If data was damaged: restore steps in `ops/runbook.md`.

## Provider: (filled in after the target is chosen)

## Releases
| Version | Date | Environment | Smoke result | Notes |
|---|---|---|---|---|
