---
name: launch
description: Go-to-market kit for merged work - release notes and docs (hermes), launch copy, SEO, email sequences and CRO (marketingskills), sales one-pager, call prep and objection handling (knowledge-work sales), support FAQ and knowledge-base articles (customer-support). Use after a feature merges or before a release, or when the user asks for launch, marketing, sales or support material.
---

# Forge launch

Inputs: merged PRs (`git log --merges`, `discovery.md`; `gh pr list --state merged` if gh is available), their `brainstorm/KEY.md` files, `discovery.md`, and `spec.md` section 12 (GTM notes: positioning, pricing, channels, support model). Ask for anything missing (audience, launch date, channels) one question at a time.

Work on branch `forge/launch-<name>`; write everything under `gtm/<release-or-feature>/`:

| File | Use skill |
|---|---|
| `release-notes.md`, `docs/` updates | `hermes` (audience-specific docs from code) |
| `launch-plan.md` | marketing-skills `launch`, `marketing-plan` |
| `landing-copy.md` | `copywriting`, `cro`, `product-marketing` |
| `seo.md` | `seo-audit`, `ai-seo`, `schema` |
| `emails.md` (announcement + nurture sequence) | `emails` / marketing `email-sequence` |
| `social.md` | `social` |
| `sales-one-pager.md`, `objections.md`, `call-prep.md` | sales `create-an-asset`, `handle-objection`, `call-prep`; marketing-skills `sales-enablement` |
| `support-faq.md`, `kb/*.md` | customer-support `kb-article`, `draft-response` |

Rules:
- Claims must match what was actually built (check brainstorm/KEY.md "What changed"); no invented metrics or customer quotes.
- Do not send email, post to social, or update CRM records; produce drafts only unless the human explicitly asks and the tools are connected.
- Commit as `docs(launch): <name>` and open a PR when the user agrees. Append a discovery.md block `### launch-<name> - date`.
