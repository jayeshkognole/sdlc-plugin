# Runbook - {{APP_NAME}}

## Services
| Service | What it does | Where it runs | Owner | Dashboard |
|---|---|---|---|---|

## Alerts
| Alert | Meaning | First steps | Escalate to |
|---|---|---|---|

## Deploy and rollback
- Deploy: see `deploy/plan.md`.
- Rollback: redeploy the previous image tag (`deploy/plan.md` "Rollback"); migrations are backwards compatible with the previous release.

## Restore from backup
- Steps:
- Last restore drill: date / duration / result

## Rotate a secret
1. Create the new value in the secret store. 2. Deploy. 3. Revoke the old value. 4. Record it here.

## Scaling
- Where the limits are (db connections, workers, rate limits) and how to raise them.

## Incident process
1. Acknowledge the alert; open an incident note (time, symptoms, impact).
2. Mitigate first (rollback, feature flag, scale), then find the cause.
3. Communicate (status page / customers) if users are affected.
4. Within 2 days: post-incident review (timeline, root cause, what went well, action items as tickets). No blame.
