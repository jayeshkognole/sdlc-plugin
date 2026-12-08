# Launch readiness

Tick `[x]` with evidence (file, PR, link), or `[n/a]` when the human decides it does not apply. `/forge:ship` will not go to production while a **required** item is open (`forge.mjs readiness`).

## Security
- [ ] **required** `./verify.sh` green on the release commit (lint, types, tests, coverage, mutation, e2e, dependency audit, licences, secrets, SAST)
- [ ] **required** `/forge:secure` deep pass done for this release; no open high/critical
- [ ] **required** Auth: password hashing (argon2/bcrypt), session/JWT expiry and rotation, rate limiting on login / signup / reset, account lockout or captcha
- [ ] **required** Authorisation checked server-side on every endpoint (no IDOR); admin routes protected
- [ ] **required** Security headers (CSP, HSTS, X-Content-Type-Options, frame-ancestors), CORS allowlist, CSRF protection where cookies are used
- [ ] **required** Secrets only in the provider's secret store; rotated from any value ever committed or shared
- [ ] **required** Input validation on every API boundary; file upload limits and type checks
- [ ] Dependency update bot (Renovate / Dependabot) enabled
- [ ] Honeytokens planted (`/forge:secure` step 3)

## Privacy and legal
- [ ] **required** Privacy policy and terms of service published and linked at signup
- [ ] **required** Cookie consent where non-essential cookies / analytics are used (EU/UK)
- [ ] **required** Data export and account deletion (GDPR / CCPA requests) work end to end
- [ ] **required** Data processing: list of sub-processors (hosting, email, analytics, payments) and DPAs signed where needed
- [ ] **required** Licences: all shipped dependencies allowed (verify.sh licence gate) and boilerplate notices kept (`THIRD_PARTY_NOTICES/`)
- [ ] Accessibility statement (WCAG 2.2 AA target)
- [ ] Company details / imprint where legally required

## Billing (if you charge)
- [ ] **required** Plans, prices and taxes configured in the payment provider; test and live keys separated
- [ ] **required** Webhooks verified (signature), idempotent, and retried; subscription state synced to the app
- [ ] **required** Upgrade, downgrade, cancel, failed payment (dunning) and refund flows tested end to end in test mode
- [ ] **required** Invoices / receipts sent; tax IDs collected where needed
- [ ] Free trial / plan limits enforced server-side

## Reliability and operations
- [ ] **required** Health and readiness endpoints; graceful shutdown
- [ ] **required** Automated database backups + a restore drill done (date in `ops/runbook.md`)
- [ ] **required** Error tracking and structured logs live in staging and production
- [ ] **required** Alerts on availability and latency SLOs (`ops/slo.md`) reach a human
- [ ] **required** Rollback tested once on staging (`deploy/plan.md`)
- [ ] **required** Migrations are backwards compatible with the previous release
- [ ] Load test against staging meets spec section 8 targets (`nfr.k6` in config)
- [ ] Lighthouse / Web Vitals budgets met (`nfr.lighthouse`, `nfr.bundle`)
- [ ] Uptime monitor from outside the cloud

## Product and support
- [ ] **required** Transactional emails (verify, reset, receipts) on a verified sending domain (SPF, DKIM, DMARC)
- [ ] **required** Support channel published (email / chat) and a way to see a user's account for support
- [ ] **required** Empty, loading and error states on every screen (spec section 3)
- [ ] Product analytics with consent; activation event for the core "aha" moment defined
- [ ] Onboarding / first-run experience
- [ ] Status page
- [ ] Launch kit ready (`/forge:launch`)
