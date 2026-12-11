---
name: spec
description: New-application deep interview that produces a detailed spec.md with numbered features (F-01...) and testable Given/When/Then acceptance criteria. Use when starting a new app or product from an idea, or when the user asks for a spec / PRD. Asks as many questions as needed, one at a time.
---

# Forge spec (new-app track, step 1)

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Write non-functional targets for that load (concurrent users, requests per second, p95 latency, data growth, availability) in section 8; ask the human to correct them, never leave them blank.**

`FORGE` = two folders above this skill's base directory. Template: `$FORGE/templates/spec.md` (structure borrowed from GitHub Spec Kit).

## Rules
- Ask ONE question at a time. Prefer multiple choice when options are knowable; always allow free text. Follow `superpowers:brainstorming` for the questioning discipline.
- Do not stop until every theme below is answered or the user explicitly marks it "not applicable". Track coverage visibly ("Themes done: 4/12").
- Never invent answers. Unknowns go to section 13 Open questions.
- Write to `spec.md` as you go (create from the template if missing) so nothing is lost.

## Express mode (solo builder, first version)
Offer it at the start: "Full interview (11 themes) or express?" In express mode:
- Ask only themes 1-4 (problem, scope, features, journeys) and 12 (commercial readiness). For themes 5-11 propose sensible defaults in one block (e.g. "Postgres, WCAG 2.2 AA, EU hosting, daily backups, React + Node/Python per the boilerplate, Sentry-compatible error tracking") and ask the human to accept or change them in one answer.
- Mark accepted defaults `(default)` in spec.md so they can be revisited. Unknowns still go to Open questions.

## Question bank (themes, in order)
1. Problem and users - who, job-to-be-done, what they do today instead
2. Scope - must-have v1, explicitly out, success in numbers
3. Features - for each: trigger, inputs, outputs, edge cases, empty/loading/error states, permissions
4. User journeys - first visit -> core "aha" moment, step by step
5. Data - entities, relationships, volumes, retention, PII, audit needs
6. Integrations - auth, payments, email, third-party APIs, webhooks
7. Non-functional - performance targets, availability, scale, accessibility level (default WCAG 2.2 AA), i18n, browsers/devices
8. Security and compliance - threat model, roles, data residency, regimes (GDPR, SOC 2, HIPAA...)
9. Tech preferences - languages, frameworks, hosting, database, CI, budget
10. Operations - logging, monitoring, backups, environments
11. Go-to-market - positioning, pricing, launch channels, support model
12. Commercial readiness (what selling needs) - billing model and provider (plans, trials, taxes, invoices, dunning), accounts and teams (multi-tenancy, roles, SSO for business buyers), legal (terms, privacy policy, cookie consent, data export / deletion, sub-processors, licences of what you ship), transactional email (domain, SPF/DKIM/DMARC), support channel, product analytics with consent, admin / back office, rate limits and abuse prevention. Each answer either becomes a feature (F-nn with ACs) or a row in `ops/readiness.md` later

## Output
- `spec.md` sections 1-13. Features numbered `F-01..F-nn`; each has acceptance criteria `AC-01.1 Given / When / Then` that are concrete and testable (these become the first failing tests).
- Section 5 lists screens with stable ids (used by the mockup and Playwright `data-testid`s).
- Section 12 records the theme-12 answers (GTM and commercial readiness).
- Keep frontmatter `spec_status: draft`. When complete, summarise and ask the human to type `APPROVE SPEC` (a hook records and signs it; you cannot set it).
- Commit on branch `forge/spec` with `docs(spec): ...` when the user agrees; open a PR only if asked.

Next: `/forge:mockup`.
