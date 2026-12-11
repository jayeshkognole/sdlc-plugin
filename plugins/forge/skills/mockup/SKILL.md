---
name: mockup
description: Build one self-contained mockups/ux.html that shows every screen of the app and the clickable path between them, with layout and theme direction from Hallmark, generated with Impeccable and Emil Kowalski's design engineering, and audited with Unslop. Use after spec.md is approved, or when the user wants an end-to-end UX mockup.
---

# Forge mockup (new-app track, step 2)

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Design for big data: pagination or virtualised lists, search and filters, loading, empty and error states, and no screen that assumes a short list.**

Prerequisite: `spec.md` exists (ideally `spec_status: approved`). If not, offer `/forge:spec`.

## Build
1. Read spec.md sections 3-5 (features, journeys, screens).
2. If the project has no design context yet, run Impeccable's setup (`/impeccable teach` or the equivalent command in the impeccable skill) to capture brand, tone and audience.
3. Pick a direction with the `hallmark` skill, so mockups do not all look alike. Use only its layout shapes and themes (`theme.mjs deal`, `references/themes/<slug>.md`, `references/macrostructures.md`, and the app-screens section of `references/flow.md` for tool screens). Do not run its build, sweep, capture, photo or image-generation steps. Existing brand or design context beats a dealt theme. Show the human the theme and layout in one line.
4. Generate `mockups/ux.html` with `impeccable` and `emil:emil-design-eng` loaded together:
   - ONE file, no build step: inline CSS and JS, no external requests except optional web fonts.
   - Every screen from spec section 5 as a `<section data-screen="<id>">`; a small router (hash-based) shows one at a time; a screen index/menu for reviewers.
   - Real-looking sample data from the spec; include empty, loading and error states for each feature.
   - Stable `data-testid` on every interactive element and key text, named `<screen>-<element>` (e.g. `billing-export-button`). Add a `<script type="application/json" id="testid-map">` listing screen -> testids -> purpose. Playwright tests are generated from this map.
   - For iOS / iPadOS products, also follow `references/ios-hig.md` with Impeccable's `ios.md`.
   - Impeccable leads layout, type, color and anti-patterns, applying the Hallmark direction.
   - Emil leads component feel, interaction states, polish and motion (easing, `prefers-reduced-motion`), as the screens are built, not as a later pass. Add `emil:apple-design` when the product calls for fluid, gesture-driven, Apple-like interaction.
   - On conflict: spec and brand first, then accessibility, then Impeccable for visuals and Emil for interaction.
   - Accessible: semantic HTML, labels, focus order, visible focus, contrast AA.
5. Audit with `unslop` (remove the generic "AI look") and fix what it flags. Hallmark only sets direction; Impeccable and Emil generate; Unslop only audits.
6. Open it for the human (agent-browser or `open mockups/ux.html`) and iterate until they are happy.

## Approval
Ask the human to type `APPROVE MOCKUP` (recorded by a hook in spec.md; you cannot set it). Commit on `forge/spec` as `docs(spec): mockup` when agreed.

Next: `/forge:db`.
