---
name: ops
description: Production operations, provider-neutral - structured logging, error tracking, OpenTelemetry traces and metrics, uptime and SLO alerts, backups with a tested restore, a runbook and incident process, plus the launch-readiness checklist (security, privacy and legal, billing, reliability, support) that /forge:ship requires before production. Use before going live, or when the user asks about monitoring, logging, alerts, backups, incidents or launch readiness.
---

# Forge ops

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Monitor and alert for that load: saturation, latency percentiles, error budgets, queue depth, cost, and tested backups and restores at real data size.**

`FORGE` = two folders above this skill's base directory. Templates: `$FORGE/templates/ops/readiness.md`, `$FORGE/templates/ops/runbook.md`. Work on branch `forge/ops-<name>`.

## 1. Readiness checklist
- Copy `ops/readiness.md` from the template if missing. Walk it with the human: tick `[x]` only with evidence (file, PR, link); `[n/a]` only when the human says so. Items that need code become tickets (`/forge:backlog` or `/forge:add-ticket`).
- `node "$FORGE/scripts/forge.mjs" readiness` lists open **required** items; `/forge:ship` blocks production until there are none.

## 2. Observability (vendor-neutral)
- Logging: structured JSON (pino for Node, structlog or JSON logging for Python), request id and trace id on every line, a redaction list (no secrets, tokens or PII), level from env.
- Errors: one error-tracking module (Sentry-compatible DSN from env), release = version + SHA, front-end source maps uploaded, PII scrubbing on.
- Traces and metrics: OpenTelemetry SDK, OTLP exporter configured by env (`OTEL_EXPORTER_OTLP_ENDPOINT`), auto-instrumentation for HTTP, DB and queues; RED metrics (rate, errors, duration) per endpoint.
- Front end: Web Vitals reporting and an error boundary that reports to error tracking.
- The backend (Grafana Cloud, Datadog, Honeycomb, Sentry, the cloud's own) is chosen with the cloud in `/forge:ship`; keep it behind env vars.

## 3. Alerts and SLOs
- `ops/slo.md`: availability and latency SLOs for the core journey (spec section 8), error budget, alert rules (burn rate on 5xx and p95 latency, health check down, queue backlog, db connections, disk), who is paged and how.
- An uptime check on `/healthz` and the main public page, run from outside the cloud.

## 4. Data safety
- Backups: automated daily backups plus point-in-time recovery for the primary database, retention from spec section 5, encrypted, stored in another account or region where possible.
- Restore drill: a script or steps that restore the latest backup into a scratch database and run a smoke query. Run it once before launch; record date and duration in the runbook.

## 5. Runbook
- `ops/runbook.md` from the template: services and owners, dashboards, each alert and its first steps, deploy and rollback, restore, secret rotation, scaling limits, incident process and the post-incident template.

## Output
Commit `chore(ops): <what>`; PR when the user agrees. Append a discovery.md block `### ops-<name> - date`. Report the open required readiness items.
