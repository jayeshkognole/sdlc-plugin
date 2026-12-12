---
name: secure
description: Security pass on a change or release - Cloudflare security-audit on the diff, Trail of Bits static analysis (Semgrep/CodeQL), variant analysis and insecure-defaults, secret scanning, honeytoken planting via GitGuardian, and optional PentAGI pentest against owned staging. Human-triggered only (not part of /forge:go): use when the user asks for a security review or hacking simulation, before a release, or on a security ticket.
---

# Forge secure

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Review abuse at that scale too: rate limiting, brute force, enumeration, resource exhaustion and denial-of-wallet.**

Scope defaults to the current branch diff against the base branch (`git diff <base>...HEAD`). For a release, scope is the release range.

## 1. Code audit (on request)
- Run the `security-audit` skill (Cloudflare) on the changed files and their call paths; produce its JSON report and validate it with the bundled validators.
- Run `differential-review` (Trail of Bits) on the diff.
- Report findings as: severity | file:line | issue | fix. Fix high/critical within the ticket only if inside its confirmed scope; otherwise add to brainstorm/KEY.md `## Follow-ups` and tell the human.

## 2. Deep pass (release / security ticket)
- `static-analysis` (Semgrep, CodeQL if a DB can be built), `variant-analysis` for any confirmed bug pattern, `insecure-defaults`, `sharp-edges`, `supply-chain-risk-auditor` for new dependencies.
- Add a regression test for every confirmed vulnerability (red first) as part of the fix.

## 3. Secrets and honeytokens (once per repo/environment)
- `scan-secrets` (GitGuardian / ggshield) on the repo.
- `create-honeytokens` (GitGuardian) to plant decoys. IMPORTANT: Forge must never touch its own decoys. Give the human the decoy paths to add to `.forge/decoys` (human-only file) BEFORE planting, so the guard hard-denies them for Claude. Never print decoy values into chat, commits or Jira.

## 4. Hacking simulation (optional, explicit human trigger only)
PentAGI is a self-hosted Docker service, not a skill. Only run it when the human explicitly asks, against systems they own or have written permission to test (staging, never production), with a written scope (hosts, time window, what is out of bounds). Check Docker (`/forge:doctor --profile security`). Summarise its report into the same findings table.

## Output
- Machine scanners (semgrep, gitleaks, npm / pnpm audit, pip-audit) run inside `./verify.sh`; their reports land in `reports/security/` and the gate reads them directly.
- Findings from the skill-based reviews above (Cloudflare audit, differential review, variant analysis, insecure defaults, pentest): write them to `reports/security/forge-secure.findings.json` as `{ "findings": [{ "id": "...", "severity": "critical|high|medium|low", "title": "...", "where": "file:line" }] }`. Record every real finding: the file can only make the gate stricter. Never delete or edit it to pass a gate.
- A false positive is the human's call: they add `{ "id", "reason", "until" }` to `security.ignore` in `.forge/config.json`.
- Show a findings table (severity | file:line | issue | fix) and write the summary into brainstorm/KEY.md `## Test evidence` (security). Never include secrets in output.
