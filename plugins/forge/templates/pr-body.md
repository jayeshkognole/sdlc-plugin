## {{KEY}}: {{TITLE}}

Jira: {{JIRA_URL}}
Brainstorm: `brainstorm/{{KEY}}.md` (GO by {{CONFIRMED_BY}} at {{CONFIRMED_AT}})

### What changed
- ...

### Acceptance criteria -> tests
| AC | Test(s) |
|----|---------|

### TDD evidence
<details><summary>Red run (tests failing before code)</summary>

```
...
```
</details>
<details><summary>Green run (full suite)</summary>

```
...
```
</details>

### Gates
| Gate | Threshold | Result |
|------|-----------|--------|
| All tests | 100% passing | |
| Coverage on changed lines | >= {{COV}}% | |
| Mutation score on changed code | >= {{MUT}}% | |
| Playwright e2e + axe | no failures, no serious/critical | |
| Security pass | no high/critical open | |

### Security summary
...

### Notes for reviewers
- Existing tests changed (human-approved): none
- Access widened: none

Discovery: `discovery.md` entry included in this PR.
