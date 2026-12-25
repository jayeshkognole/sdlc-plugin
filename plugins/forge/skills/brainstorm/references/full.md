# Forge brainstorm - full mode (`cost: full`)

Accuracy first; token cost is accepted. Follow SKILL.md with these overrides (everything else, including "no commits" and the hand-over, stays the same).

- Size: no small / normal tiers. Every ticket gets the normal treatment.
- Analysis: load `superpowers:brainstorming` for its discipline (skip its design doc, visual companion and writing-plans handoff; brainstorm/KEY.md is the only record). Always 2-3 options with trade-offs, and run every lens: YAGNI, migration / existing data, observability, cost / quota, tech debt, security, scale.
- Questions: ONE question per message, most decision-relevant first. Open questions without options first (about the problem), then options with trade-offs for decisions. A question is answered before the next is asked.
- Test plan: list every angle that applies and its key cases: unit, negative, property-based, integration, contract, regression, security, e2e + axe, visual, performance, mutation. Do not cut angles to save tests.
- Goldfish: still only when the human explicitly asks (subagent rule: no parallel work, no subagent). When asked, run it for every ticket (features and bugs). Rerun if the answers changed ACs or decisions materially, at most 2 rounds per ticket. Stop when the verdict is `ready` or the human accepts the remaining findings.
