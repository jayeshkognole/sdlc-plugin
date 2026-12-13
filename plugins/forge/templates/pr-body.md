## {{KEY}}: {{TITLE}}

Ticket: {{TICKET_URL}}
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

### Gates (`./verify.sh {{KEY}}`, paste the gates table it prints)
| Gate | Threshold | Result |
|------|-----------|--------|
| Format / lint / type-check / build | pass | |
| Unit tests | 100% passing | |
| Coverage on changed lines | >= {{COV}}% | |
| Mutation score on changed code | >= {{MUT}}% | |
| Playwright e2e + axe | no failures | |
| Security scanners (semgrep, gitleaks, audit, /forge:secure if run) | no open high/critical; all ran | |
| Dependency licences | all allowed | |
| Red run | signed `red_record` in brainstorm/{{KEY}}.md (tests seen failing before any code) | |

### Security summary
...

### Notes for reviewers
- Existing tests changed (human-approved): none
- Access widened: none

Discovery: `discovery.md` entry included in this PR.
