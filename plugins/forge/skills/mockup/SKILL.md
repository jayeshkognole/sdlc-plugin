---
name: mockup
description: Build one self-contained mockups/ux.html that shows every screen of the app and the clickable path between them, styled with Impeccable, polished with Emil Kowalski's motion rules, and audited with Unslop. Use after spec.md is approved, or when the user wants an end-to-end UX mockup.
---

# Forge mockup (new-app track, step 2)

Prerequisite: `spec.md` exists (ideally `spec_status: approved`). If not, offer `/forge:spec`.

## Build
1. Read spec.md sections 3-5 (features, journeys, screens).
2. If the project has no design context yet, run Impeccable's setup (`/impeccable teach` or the equivalent command in the impeccable skill) to capture brand, tone and audience.
3. Generate `mockups/ux.html`:
   - ONE file, no build step: inline CSS and JS, no external requests except optional web fonts.
   - Every screen from spec section 5 as a `<section data-screen="<id>">`; a small router (hash-based) shows one at a time; a screen index/menu for reviewers.
   - Real-looking sample data from the spec; include empty, loading and error states for each feature.
   - Stable `data-testid` on every interactive element and key text, named `<screen>-<element>` (e.g. `billing-export-button`). Add a `<script type="application/json" id="testid-map">` listing screen -> testids -> purpose. Playwright tests are generated from this map.
   - Follow the `impeccable` skill for layout, type, color and anti-patterns. Use `emil:emil-design-eng` (motion, easing, `prefers-reduced-motion`) for transitions only.
   - Accessible: semantic HTML, labels, focus order, visible focus, contrast AA.
4. Audit with `unslop` (remove the generic "AI look") and fix what it flags. Impeccable generates; Emil handles motion only; Unslop only audits.
5. Open it for the human (agent-browser or `open mockups/ux.html`) and iterate until they are happy.

## Approval
Ask the human to type `APPROVE MOCKUP` (recorded by a hook in spec.md; you cannot set it). Commit on `forge/spec` as `docs(spec): mockup` when agreed.

Next: `/forge:db`.
