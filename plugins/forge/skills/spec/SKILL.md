---
name: spec
description: New-application deep interview that produces a detailed spec.md with numbered features (F-01...) and testable Given/When/Then acceptance criteria. Use when starting a new app or product from an idea, or when the user asks for a spec / PRD. Asks as many questions as needed, one at a time.
---

# Forge spec (new-app track, step 1)

`FORGE` = two folders above this skill's base directory. Template: `$FORGE/templates/spec.md` (structure borrowed from GitHub Spec Kit).

## Rules
- Ask ONE question at a time. Prefer multiple choice when options are knowable; always allow free text. Follow `superpowers:brainstorming` for the questioning discipline.
- Do not stop until every theme below is answered or the user explicitly marks it "not applicable". Track coverage visibly ("Themes done: 4/11").
- Never invent answers. Unknowns go to section 13 Open questions.
- Write to `spec.md` as you go (create from the template if missing) so nothing is lost.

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

## Output
- `spec.md` sections 1-13. Features numbered `F-01..F-nn`; each has acceptance criteria `AC-01.1 Given / When / Then` that are concrete and testable (these become the first failing tests).
- Section 5 lists screens with stable ids (used by the mockup and Playwright `data-testid`s).
- Keep frontmatter `spec_status: draft`. When complete, summarise and ask the human to type `APPROVE SPEC` (a hook records it; you cannot set it).
- Commit on branch `forge/spec` with `docs(spec): ...` when the user agrees; open a PR only if asked.

Next: `/forge:mockup`.
