#!/usr/bin/env python3
"""Build docs/Forge-Agentic-SDLC-Technical-Guide.pdf and docs/Forge-Plugin-Lifecycle-Table.pdf.

Needs ReportLab (pip install reportlab). Run from the repo root: python3 scripts/build-docs.py
Edit the content below, rerun, and commit the PDFs with this script.
"""
import os

from reportlab.graphics.shapes import Drawing, Line, Polygon, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, PageBreak, Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, 'docs')
NAVY = colors.HexColor('#1f3a5f')
BLUE = colors.HexColor('#2f6fd6')
ZEBRA = colors.HexColor('#f0f3f8')
GRID = colors.HexColor('#9aa8bd')
FOOTER = 'Forge: agentic SDLC + GTM for Claude Code'

ss = getSampleStyleSheet()
BODY = ParagraphStyle('body', parent=ss['BodyText'], fontName='Helvetica', fontSize=9.5, leading=13.5, spaceAfter=5)
H1 = ParagraphStyle('h1', parent=ss['Heading1'], fontName='Helvetica-Bold', fontSize=17, leading=21, textColor=NAVY, spaceBefore=8, spaceAfter=8)
H2 = ParagraphStyle('h2', parent=ss['Heading2'], fontName='Helvetica-Bold', fontSize=12, leading=15, textColor=BLUE, spaceBefore=8, spaceAfter=5)
CELL = ParagraphStyle('cell', fontName='Helvetica', fontSize=7.5, leading=9.5)
HEAD = ParagraphStyle('head', parent=CELL, fontName='Helvetica-Bold', textColor=colors.white)
CODE = ParagraphStyle('code', fontName='Courier', fontSize=7, leading=9)
TITLE = ParagraphStyle('title', fontName='Helvetica-Bold', fontSize=34, leading=40, textColor=NAVY, alignment=TA_CENTER)
SUB = ParagraphStyle('sub', fontName='Helvetica', fontSize=13, leading=18, textColor=colors.HexColor('#33475b'))


def P(text, style=BODY):
    return Paragraph(text, style)


def bullets(items):
    return [P(f'&bull; {t}') for t in items]


SMALL = ParagraphStyle('small', parent=CELL, fontSize=7, leading=8.6)


def table(header, rows, widths, bold_first=False, cell=CELL):
    data = [[P(h, HEAD) for h in header]]
    for r in rows:
        cells = [P(str(c), cell) for c in r]
        if bold_first:
            cells[0] = P(f'<b>{r[0]}</b>', CELL)
        data.append(cells)
    t = Table(data, colWidths=widths, repeatRows=1)
    style = [
        ('BACKGROUND', (0, 0), (-1, 0), NAVY),
        ('GRID', (0, 0), (-1, -1), 0.4, GRID),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
    ]
    style += [('BACKGROUND', (0, i), (-1, i), ZEBRA) for i in range(2, len(data), 2)]
    t.setStyle(TableStyle(style))
    return t


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont('Helvetica', 7.5)
    canvas.setFillColor(colors.grey)
    w, _ = doc.pagesize
    canvas.drawString(doc.leftMargin, 10 * mm, FOOTER)
    canvas.drawRightString(w - doc.rightMargin, 10 * mm, f'Page {doc.page}')
    canvas.restoreState()


# ---------------------------------------------------------------- overall flow diagram
def flow_diagram(width):
    """Three rows of four boxes: new-app track (once), every ticket, ship and launch."""
    d = Drawing(width, 208)
    gap = 20
    bw = (width - 3 * gap) / 4
    bh = 46
    rows_y = [158, 88, 18]
    violet = (colors.HexColor('#ecebfb'), colors.HexColor('#7c76d6'), colors.HexColor('#2d2a7a'))
    green = (colors.HexColor('#e3f4ec'), colors.HexColor('#3f9b75'), colors.HexColor('#0f4d38'))
    amber = (colors.HexColor('#f8eedb'), colors.HexColor('#b8863b'), colors.HexColor('#6b4a12'))
    arrow = colors.HexColor('#55606e')
    rows = [
        [('Spec interview', 'spec.md, F-01... + ACs', violet), ('UX mockup', 'one HTML file, all screens', violet),
         ('DB schema', 'ERD + migrations + RLS', violet), ('Scaffold', 'pinned OSS boilerplate', violet)],
        [('Ticket', 'local / GitHub / Jira (/forge:next)', green), ('Brainstorm', 'Q&A + Goldfish review', green),
         ('Human says GO', 'signed, explicit gate', amber), ('Build in worktree', 'red -> green -> refactor', green)],
        [('Review + gates', 'your OK, tests, security, UX', green), ('Push / PR', 'lean: push; full: PR + tracker', green),
         ('Ledger', 'discovery.md + spec sync', green), ('Launch / GTM', 'content, sales, support', green)],
    ]
    tags = {(1, 1): 'models.brainstorm', (1, 3): 'models.implement + models.test'}

    def head(x, y):
        d.add(Polygon([x, y, x - 6, y + 3.5, x - 6, y - 3.5], fillColor=arrow, strokeColor=arrow))

    for r, row in enumerate(rows):
        y = rows_y[r]
        for c, (title, sub, (fill, stroke, ink)) in enumerate(row):
            x = c * (bw + gap)
            d.add(Rect(x, y, bw, bh, rx=5, ry=5, fillColor=fill, strokeColor=stroke, strokeWidth=0.9))
            d.add(String(x + bw / 2, y + bh - 15, title, textAnchor='middle', fontName='Helvetica-Bold', fontSize=8.8, fillColor=ink))
            d.add(String(x + bw / 2, y + (20 if (r, c) in tags else 15), sub, textAnchor='middle', fontName='Helvetica', fontSize=6.6, fillColor=ink))
            if (r, c) in tags:
                d.add(String(x + bw / 2, y + 7, tags[(r, c)], textAnchor='middle', fontName='Courier-Bold', fontSize=5.8, fillColor=BLUE))
            if c < 3:
                d.add(Line(x + bw, y + bh / 2, x + bw + gap - 6, y + bh / 2, strokeColor=arrow, strokeWidth=1))
                head(x + bw + gap, y + bh / 2)
        if r < 2:  # elbow from the last box down to the first box of the next row
            xl = 3 * (bw + gap) + bw / 2
            ymid = y - (rows_y[r] - rows_y[r + 1] - bh) / 2 - (14 if r == 1 else 0) + (0 if r == 1 else 0)
            ymid = (y + rows_y[r + 1] + bh) / 2 + 4
            xf = bw / 2
            d.add(Line(xl, y, xl, ymid, strokeColor=arrow, strokeWidth=1))
            d.add(Line(xl, ymid, xf, ymid, strokeColor=arrow, strokeWidth=1))
            d.add(Line(xf, ymid, xf, rows_y[r + 1] + bh + 6, strokeColor=arrow, strokeWidth=1))
            d.add(Polygon([xf, rows_y[r + 1] + bh, xf - 3.5, rows_y[r + 1] + bh + 6, xf + 3.5, rows_y[r + 1] + bh + 6], fillColor=arrow, strokeColor=arrow))
    legend = [(violet, 'New app track (once)'), (green, 'Every ticket'), (amber, 'Human decision')]
    x = 0
    for (fill, stroke, _), label in legend:
        d.add(Rect(x, 2, 9, 9, rx=2, ry=2, fillColor=fill, strokeColor=stroke, strokeWidth=0.8))
        d.add(String(x + 13, 4, label, fontName='Helvetica', fontSize=6.8, fillColor=colors.HexColor('#33475b')))
        x += 105
    d.add(String(width, 4, '/forge:doctor runs before all. Models per stage in .forge/config.json', textAnchor='end', fontName='Helvetica-Oblique', fontSize=6.5, fillColor=colors.grey))
    return d


# ---------------------------------------------------------------- technical guide
def guide():
    W = A4[0] - 30 * mm
    s = []
    s += [Spacer(1, 70 * mm), P('Forge', TITLE), Spacer(1, 6 * mm),
          P('An agentic, spec-driven, test-driven SDLC + go-to-market system for Claude Code', SUB), Spacer(1, 10 * mm),
          P('From a one-line idea to a deployed, tested, secured and launched product, with a human in control of every decision and guardrails enforced by code, not by promises.', SUB),
          Spacer(1, 16 * mm)]
    s.append(table(['At a glance', ''], [
        ['Forge skills (original)', '18 slash commands + 1 reviewer agent (goldfish) + 3 hook entry points'],
        ['Open-source plugins bundled', '27 plugins from 15 upstream repos, pinned to exact commits, used as is'],
        ['Install profiles', 'core, design, data, security, gtm, 3d'],
        ['Ticket trackers', 'Local files (default), GitHub Issues, Jira (Atlassian MCP)'],
        ['Cost modes', 'lean (default, fewer tokens) / full (accuracy first)'],
        ['Worktrees', 'on (default): /forge:go builds each branch in .forge/worktrees/&lt;branch&gt; and removes it after the push'],
        ['Models per stage', 'models.brainstorm / implement / test = inherit (default) | opus | sonnet | haiku | fable, in both cost modes'],
        ['Thinking effort per stage', 'effort.brainstorm / implement / test = inherit (default) | low | medium | high | xhigh | max, as in Claude Code'],
        ['Quality gates', 'lint, types, build, 100% tests, 90% changed-line coverage, 70% mutation, e2e + axe, SAST, secrets, audit, licences'],
        ['Runtime', 'Node 22.20+, no npm dependencies, node:test suite'],
    ], [0.3 * W, 0.7 * W]))
    s.append(PageBreak())

    s.append(P('1. What Forge is and why it matters', H1))
    s.append(P('Most AI coding setups are a model plus a prompt: they write code fast, but nothing stops them from skipping tests, editing the test that failed, committing to main, reading secrets, or declaring victory without proof. Forge turns Claude Code into a disciplined engineering team with a defined process and hard boundaries.'))
    s += bullets([
        '<b>Spec-driven:</b> every app starts with a spec.md of numbered features (F-01...) and Given/When/Then acceptance criteria; every ticket traces back to it, and the spec is kept in sync after every build.',
        '<b>Test-driven, provably:</b> production code is blocked until a <i>signed red run</i> proves the new tests fail on assertions. Then green, refactor, gates.',
        '<b>Human in control:</b> only a line the human types (<font face="Courier">GO KEY</font>, <font face="Courier">APPROVE SPEC</font>) records approval, signed with a key Claude cannot read.',
        '<b>Guardrails as code:</b> hooks run on every tool call: path allowlist, secret and honeytoken denial, test protection, git policy, red-before-green.',
        '<b>Best-of-breed, not reinvented:</b> 27 proven open-source plugins (Superpowers, Trail of Bits, Cloudflare, GitGuardian, Impeccable, ...) vendored unmodified; Forge is the thin orchestration and enforcement layer.',
        '<b>Full lifecycle:</b> spec, UX mockup, database, boilerplate, backlog, ticket ranking, tickets, build, watch, security, ops, ship, launch.',
        '<b>Isolated builds:</b> each ticket is built in its own git worktree, so the main checkout stays on the base branch and tickets can run side by side.',
        '<b>Cost-aware:</b> a human-owned lean/full switch trades tokens against thoroughness without weakening a single guardrail.',
        '<b>Built for scale:</b> a session rule makes every decision assume 100,000+ concurrent users (bounded queries, indexes, no N+1, rate limits, idempotency, safe migrations, load tests).',
    ])
    s.append(P('Overall flow', H2))
    s.append(flow_diagram(W))
    s.append(P('2. Architecture in three layers', H1))
    s.append(table(['Layer', 'What it is', 'Where'], [
        ['1. Enforcement', 'Hooks that run on every prompt and tool call: guard.mjs (allowlist, secrets, decoys, interpreter inspection, test/config protection, red-first TDD, status guard, git policy; paths inside a /forge:go worktree are checked against that worktree), go-capture.mjs (records signed GO / APPROVE from typed prompts), session-start.mjs (injects output, edit and scale rules plus project state).', 'plugins/forge/hooks/'],
        ['2. Orchestration', '18 Forge skills and the goldfish agent. Each skill is a stage of the lifecycle and decides which open-source skills to call and in what order. Node scripts do the deterministic work: forge.mjs (status, gate, red, tickets, worktree add/remove), next.mjs (ticket ranking), verify.mjs + gates.mjs, scaffold.mjs, doctor.mjs, watch.mjs, init-project.mjs, forge-confirm.mjs.', 'plugins/forge/skills, agents, scripts'],
        ['3. Capability', '27 vendored open-source plugins pinned to exact commits, grouped into install profiles. Used as is.', 'vendor/ (vendor.json, vendor.lock.json)'],
    ], [0.15 * W, 0.62 * W, 0.23 * W]))
    s.append(Spacer(1, 4))
    s.append(P('The human sits above all three layers: they type GO/APPROVE, review the diff, own the config, allowlist, decoys and verify.sh, and merge the PR.'))
    s.append(PageBreak())

    s.append(P('3. Sample flow: building an app from the beginning', H1))
    s.append(P('Example: a small SaaS task manager. Each row is what you call next, what happens, which plugins are involved and what you get.'))
    flow = [
        ['0', './install.sh --profile core,design,data,security,gtm', 'Installs Forge and chosen profiles via the claude plugin CLI', 'Installer', 'Plugins enabled'],
        ['1', '/forge:init', 'Asks tracker (local/github/jira), prefix, source/test folders, cost mode (lean/full), worktrees (on/off). Creates control files only if missing', 'Forge: init', '.forge/ (config, allowed-paths, decoys), verify.sh, discovery.md, brainstorm/, backlog/, deny rules'],
        ['2', '/forge:doctor', 'Checks git, gh, tracker, Node, Python/uv, Playwright, gitleaks, semgrep, pip-audit, signing key, Docker, hooks + guard self-test', 'Forge: doctor; <b>agent-browser</b> (check)', 'Status table + the one fix that matters most'],
        ['3', '/forge:spec', 'Deep interview, one question at a time; express or full', 'Forge: spec; <b>superpowers:brainstorming</b>', 'spec.md: F-01..F-nn with Given/When/Then'],
        ['4', 'APPROVE SPEC (typed)', 'go-capture hook signs spec_record in spec.md frontmatter', 'Forge hook', 'Approved, signed spec'],
        ['5', '/forge:mockup', 'Every screen and the clickable path in one HTML file', '<b>hallmark</b> (direction), <b>impeccable</b> (generation), <b>emil</b> (polish), <b>unslop</b> (audit), <b>agent-browser</b> (screenshots)', 'mockups/ux.html'],
        ['6', 'APPROVE MOCKUP', 'Signed mockup approval', 'Forge hook', 'mockup_record'],
        ['7', '/forge:db', 'Entities, relationships, Postgres types, constraints, indexes, RLS', '<b>database-design</b>, <b>postgres-best-practices</b>', 'db/schema.md (Mermaid ERD), first migration, seed, schema tests'],
        ['8', 'APPROVE SCHEMA', 'Signed schema approval', 'Forge hook', 'schema_record'],
        ['9', '/forge:scaffold', 'Picks 2-3 from 10 pinned boilerplates, clones at exact SHA, proves its own checks green, strips demo, wires coverage, Playwright, mutation', 'Forge: scaffold.mjs; <b>backend-development</b>, <b>api-scaffolding</b> (optional)', 'Running skeleton + .forge/scaffold.json'],
        ['10', '/forge:backlog', 'Spec to ordered vertical-slice tickets, walking skeleton first', 'Forge: backlog', 'backlog/APP-1..n.md (or GitHub / Jira)'],
        ['11', '/forge:next', 'Pulls open tickets (max 200), drops done, in-progress and blocked ones, scores the rest, checks the top 10 against the code', 'Forge: next, next.mjs', 'Top 3 tickets with reasons, size, risk and the next command'],
        ['12', '/forge:brainstorm APP-1', 'Reads code + history, hypothesis, options, Q&amp;A, non-goals, ACs, test plan; fresh-context review', 'Forge: brainstorm, goldfish agent; <b>superpowers:brainstorming</b> (full)', 'brainstorm/APP-1.md (status: draft)'],
        ['13', 'GO APP-1 (typed)', 'Signed go_record; agreed sections frozen', 'Forge hook', 'status: confirmed'],
        ['14', '/forge:go APP-1', 'Gate, worktree + branch, plan, red tests, signed red run, green, refactor, your review, discovery + spec sync, verify.sh, push, tracker, worktree removed', 'Forge: go; <b>superpowers TDD + verification</b>; <b>mutation-testing</b>, <b>property-based-testing</b>; <b>impeccable</b> + <b>unslop</b> (UI); /forge:secure (full)', 'One commit (lean) or stage commits + PR (full); main checkout untouched'],
        ['15', 'Repeat 11-14', 'For every ticket; several tickets can go together (GO APP-2 APP-3), or side by side in separate worktrees', 'Same', 'Growing app, discovery.md ledger'],
        ['16', '/forge:watch', 'Background Playwright watchdog', 'Forge: watch.mjs; <b>superpowers:systematic-debugging</b>', 'Flaky quarantine, auto-fix PRs'],
        ['17', '/forge:secure', 'Full security pass before release', '<b>security-audit</b>, <b>static-analysis</b>, <b>variant-analysis</b>, <b>differential-review</b>, <b>insecure-defaults</b>, <b>sharp-edges</b>, <b>supply-chain-risk-auditor</b>, <b>gitguardian</b>; <b>PentAGI</b> optional', 'findings JSON read by verify gate'],
        ['18', '/forge:ops', 'Observability, backups, runbook, readiness', 'Forge: ops', 'ops/readiness.md, runbook.md, slo.md'],
        ['19', '/forge:ship', 'Containers, config, staging then production', 'Forge: ship', 'Dockerfiles, deploy/plan.md, rollback'],
        ['20', '/forge:launch', 'Go-to-market kit', '<b>hermes</b>, <b>marketing-skills</b>, <b>sales</b>, <b>customer-support</b>, <b>marketing</b>', 'gtm/&lt;release&gt;/ drafts'],
    ]
    s.append(table(['#', 'You call / type', 'What happens', 'Plugins used (Forge / open source)', 'Output'], flow, [0.04 * W, 0.16 * W, 0.31 * W, 0.27 * W, 0.22 * W], cell=SMALL))
    s.append(Spacer(1, 4))
    s.append(P('At any point <font face="Courier">/forge:forge</font> reads project state and tells you (or runs) the single next step; <font face="Courier">/forge:next</font> ranks the backlog. <font face="Courier">/forge:access</font> explains and checks the path allowlist.'))
    s.append(PageBreak())

    s.append(P('3b. What /forge:init sets up: access, honeytokens, security, cost, worktrees', H1))
    s.append(P('One command (<font face="Courier">node init-project.mjs --project . --tracker local --cost lean --worktree on</font>) puts every guardrail in place before any code is written. It only creates missing files and never overwrites, so it cannot be used to reset the allowlist or approvals.'))
    s.append(table(['Step', 'What init creates', 'Effect'], [
        ['1. Questions', 'Tracker (local / github / jira), ticket prefix, base branch, source and test folders, cost mode (lean / full), worktrees (on / off), model and thinking effort per stage', 'Answers written into .forge/config.json'],
        ['2. Config', '.forge/config.json with cost, worktree, models, effort, gates (90% coverage, 70% mutation, block high/critical), verify, licences, deploy target \'undecided\'', 'Human-owned: the guard and the deny rules block Claude from editing it'],
        ['3. Access allowlist', '.forge/allowed-paths: Forge records (brainstorm/, backlog/, spec.md, mockups/, db/, ops/, deploy/, gtm/), source and test folders (src/, app/, server/, api/, tests/, e2e/...), tool config and lockfiles', 'Claude reads and writes freely only here; any other path asks the human, showing the path and the reason. Widening is done by the human and noted in brainstorm/KEY.md'],
        ['4. Hard deny (built in)', '.env*, *.pem, *.key, *.p12, *.pfx, id_rsa*, id_ed25519*, secrets/, .aws/credentials, .npmrc, .pypirc, ~/.config/forge/ (signing key). .env.example stays readable', 'Never readable or writable by Claude, whatever the allowlist says'],
        ['5. Honeytoken decoys', '.forge/decoys (empty template, human-only)', 'Every path listed is merged into hard deny, so Forge\'s own agent can never trip, read or leak a honeytoken'],
        ['6. Human-only files', 'allowed-paths, decoys, config.json, verify.sh, .forge/verify/, forge-verify.yml, .claude/settings*.json, .gitattributes', 'Readable, never writable by Claude'],
        ['7. Claude Code deny rules', '.claude/settings.json gets Read/Edit denies for secrets and control files plus Bash denies for git push origin main/master and gh pr merge', 'The hard floor: enforced by Claude Code itself even without Forge\'s hooks'],
        ['8. Security gates', 'verify.sh + a self-contained copy of the verifier in .forge/verify/; a commented-out .github/workflows/forge-verify.yml', 'gitleaks, semgrep, npm/pip audit, licences on every push; same gates in CI once enabled'],
        ['9. Records and git', 'discovery.md, brainstorm/, backlog/, .gitattributes (merge=union), .gitignore entries (incl. .forge/worktrees/)', 'Append-only ledger, clean merges, worktrees never committed'],
        ['10. Team onboarding', 'Forge marketplace + enabledPlugins in .claude/settings.json', 'Teammates opening the project are offered Forge'],
    ], [0.17 * W, 0.45 * W, 0.38 * W]))
    s.append(P('How honeytokens are added later', H2))
    s += bullets([
        'Init leaves <font face="Courier">.forge/decoys</font> empty on purpose: there is nothing to protect until traps are planted.',
        '<font face="Courier">/forge:secure</font> step 3 proposes decoy paths; the <b>human</b> adds them to .forge/decoys <b>before</b> planting, so the guard already denies them.',
        '<b>gitguardian</b> <font face="Courier">create-honeytokens</font> then plants the fake credentials. Any use of one raises an alert; values are never printed to chat, commits or the tracker.',
        'ops/readiness.md has \'Honeytokens planted\' as a production gate.',
    ])
    s.append(PageBreak())

    s.append(P('4. Forge\'s own skills (original code)', H1))
    s.append(P('These are written for this repo. The \'What Forge adds\' column is what makes them different from calling the open-source skills directly.'))
    s.append(table(['Skill', 'What it does', 'Calls', 'What Forge adds / recent changes'], [
        ['/forge:forge', 'Router: reads branch, tickets, approvals, cost mode, watchdog state; suggests or runs the next step', 'All Forge skills', 'Suggests /forge:next when open tickets wait and none is in progress'],
        ['/forge:init', 'Enables Forge in a project; never overwrites existing files', 'init-project.mjs', '--cost lean|full, --worktree on|off, --model-* and NEW --effort-* (thinking effort per stage), stored in .forge/config.json (human-only)'],
        ['/forge:doctor', 'Environment health check with a fix per failure', 'doctor.mjs, agent-browser', 'Guard self-test, tracker checks via Atlassian MCP'],
        ['/forge:access', 'Explains and checks the allowlist; asks the human to widen it', 'forge.mjs access', 'Claude can never edit the allowlist itself'],
        ['/forge:spec', 'Deep interview to spec.md with numbered features and Given/When/Then', 'superpowers:brainstorming', 'Signed APPROVE SPEC; spec kept in sync by every go'],
        ['/forge:mockup', 'One self-contained mockups/ux.html with every screen and the click path', 'hallmark, impeccable, emil, unslop, agent-browser', 'Fixed pipeline: direction, generation, polish, audit; data-testids reused by e2e'],
        ['/forge:db', 'Schema design, ERD, migration, seed, schema tests', 'database-design, postgres-best-practices', 'Scale rule applied: indexes, RLS, constraints'],
        ['/forge:scaffold', 'Clones a pinned production boilerplate from templates.json', 'scaffold.mjs', 'Live licence/activity/stars check, baseline must be green before any change'],
        ['/forge:backlog', 'Spec to vertical-slice tickets', 'Tracker (local / gh / Jira)', 'Walking skeleton first; ACs copied from spec'],
        ['/forge:next', 'NEW: ranks open tickets and recommends the best 3 to start', 'next.mjs; tracker (local / gh / Jira)', 'Read-only; bounded (200 tickets, top 10 code-checked); deterministic score plus code check for size, overlap and branch conflicts'],
        ['/forge:add-ticket', 'One ticket from a description', 'Tracker', 'Not-to-have list, duplicate check'],
        ['/forge:brainstorm', 'Analysis, Q&amp;A, decisions, ACs, test plan in brainstorm/KEY.md', 'goldfish agent; superpowers:brainstorming (full)', 'lean = batched 2-4 questions, one goldfish round; full = references/full.md. Never commits'],
        ['/forge:go', 'Builds a ticket after GO', 'superpowers TDD + verification + writing-plans (full); mutation / property testing; impeccable, unslop; /forge:secure (full)', 'NEW: builds in its own worktree (forge.mjs worktree add/remove), removed after the push. lean = one commit, no PR; full = stage commits, secure + design audit, PR'],
        ['/forge:watch', 'Playwright watchdog with flaky quarantine and auto-fix', 'superpowers:systematic-debugging', 'Escalates after 3 failed attempts'],
        ['/forge:secure', 'Security pass (human-triggered; automatic only in full)', 'Cloudflare, Trail of Bits, GitGuardian, PentAGI', 'Findings feed the verify gate; decoys registered before planting'],
        ['/forge:ops', 'Logging, tracing, alerts, backups, runbook, readiness checklist', '-', 'Readiness blocks production'],
        ['/forge:ship', 'Cloud-agnostic release path', '-', 'Cloud stays \'undecided\' until you choose'],
        ['/forge:launch', 'Release notes, launch copy, SEO, emails, sales and support kit', 'hermes, marketing-skills, sales, customer-support', 'Claims must match what was built; nothing is sent'],
        ['goldfish (agent)', 'Fresh-context reviewer of brainstorm/KEY.md', 'Read, Grep, Glob only', 'Never sees the conversation, so it catches unstated assumptions'],
    ], [0.15 * W, 0.27 * W, 0.24 * W, 0.34 * W]))
    s.append(PageBreak())

    s.append(P('4b. /forge:next: picking the right tickets', H1))
    s.append(P('Read-only: it never changes a ticket\'s status, assignee or fields. The score is computed by a script, so the ranking is repeatable and cheap; the model only reads the code for the top candidates.'))
    s.append(table(['Step', 'What happens'], [
        ['1. Pull', 'local: backlog/*.md. GitHub: gh issue list --limit 200 (--assignee @me for --mine). Jira: JQL statusCategory != Done ORDER BY priority, created; pages of 50, stops at 200.'],
        ['2. Filter', 'Drops done, in-progress and review tickets and any ticket with a local feature/, bug/ or forge/ branch; holds back tickets blocked by an open one.'],
        ['3. Score (next.mjs)', 'Priority P0/P1/P2/P3/P4 = 100/70/40/15/5 (unset 30); +15 per open ticket it unblocks (max 3); bug +10; GO given +20 or brainstorm started +10; acceptance criteria +10; no title -10; +1 per week waiting (max 10).'],
        ['4. Code check', 'Top 10 only: files and modules it touches, size S/M/L, overlap with other candidates (batch them), conflicts with open branches, unclear scope. Reorders only for a stated reason.'],
        ['5. Answer', 'Top 3 table: key, title, why, size, risk, next command (/forge:brainstorm KEY or GO KEY), plus a pair worth batching and the skipped count.'],
    ], [0.18 * W, 0.82 * W]))

    s.append(P('4c. Worktrees: isolated builds', H1))
    s.append(P('With <font face="Courier">"worktree": true</font> (the default for new projects), /forge:go never switches the main checkout.'))
    s.append(table(['Stage', 'What happens'], [
        ['Add (Stage 1)', 'forge.mjs worktree add &lt;branch&gt; --base &lt;base&gt;: checks every ticket\'s signed GO, fetches the base, creates .forge/worktrees/&lt;branch&gt; on a new branch from origin/&lt;base&gt;, copies in brainstorm/KEY.md, backlog/KEY.md and uncommitted control files, and git-excludes the folder.'],
        ['Build', 'Claude installs dependencies there and works only inside it; forge.mjs and verify.sh run with --project &lt;worktree&gt;.'],
        ['Guard', 'Paths, branch and red records are checked against the worktree; allowlist, decoys and config always come from the main checkout, so a worktree cannot widen access.'],
        ['Remove (after push)', 'forge.mjs worktree remove &lt;branch&gt;: refuses while the branch is unpushed or dirty; drops the main checkout\'s uncommitted copies of the ticket files (now on the branch) and keeps the local branch. Running add again reuses the pushed branch for review fixes.'],
    ], [0.18 * W, 0.82 * W]))
    s.append(PageBreak())

    s.append(P('5. Open-source plugins bundled (used as is)', H1))
    s.append(P('All 27 plugins are copied from their upstream repos at a pinned commit (vendor/vendor.lock.json) and <b>not modified</b>. scripts/sync-vendor.mjs only drops excluded paths (tests, docs, CI folders, installers). Forge adapts them only from the outside: by choosing which to call at each stage, by install profile, and by the rules its session hook injects. Licences: MIT, Apache-2.0, CC-BY-SA-4.0 (Trail of Bits), CC-BY-4.0 (Unslop); see THIRD_PARTY.md.'))
    s.append(table(['Plugin', 'Upstream repo', 'Profile', 'What it consists of', 'Status'], [[r[1], r[2], r[3], r[4], 'As is'] for r in PLUGINS], [0.19 * W, 0.2 * W, 0.09 * W, 0.44 * W, 0.08 * W], bold_first=True))
    s.append(Spacer(1, 4))
    s.append(P('A weekly GitHub Action opens one PR per upstream that changed; SKILL.md diffs are reviewed by a human before merge because they are prompts that run on the user\'s machine.'))
    s.append(PageBreak())

    s.append(P('6. Cost and optimisation: lean vs full', H1))
    s.append(P('Token cost is a first-class setting. <font face="Courier">/forge:init</font> asks for it and stores <font face="Courier">"cost"</font> in <font face="Courier">.forge/config.json</font>. Only the human can change it: the guard hook denies Claude any edit to that file (covered by a test). Projects without the field run lean.'))
    s.append(table(['Area', 'lean (default): fewer tokens', 'full: accuracy first'], [
        ['Brainstorm questions', '2-4 independent questions per message; small / normal sizing', 'One question per message with superpowers:brainstorming; 2-3 options and every lens (YAGNI, migration, observability, cost, tech debt, security, scale)'],
        ['Test plan', 'One test per AC at the lowest level that proves it', 'Every angle: unit, negative, property, integration, contract, regression, security, e2e + axe, visual, performance, mutation'],
        ['Goldfish review', 'One round', 'Every ticket, up to 2 rounds'],
        ['Plan', 'Inline AC to test table', 'superpowers:writing-plans'],
        ['Commits', 'One, after your OK and a green suite', 'One per stage: brainstorm, plan, red, green, refactor, gate fixes, docs'],
        ['/forge:secure in go', 'No (you trigger it)', 'Yes, on every diff'],
        ['Design audit', 'Only new screens with no mockup', 'impeccable + unslop on every UI change'],
        ['PR', 'Push only; compare link + PR body', 'PR opened with gh (or body printed)'],
        ['Tracker updates', 'Once, after push', 'At start (In Progress) and at PR (In Review)'],
        ['Extra files loaded', 'None', 'skills/*/references/full.md'],
        ['Guardrails and gates', 'All', 'All (identical)'],
    ], [0.2 * W, 0.35 * W, 0.45 * W]))
    s.append(Spacer(1, 4))
    s.append(P('<b>Unchanged in both modes:</b> signed GO, red before green, test protection, all ./verify.sh gates, worktree isolation, human review before anything is final. Neither mode writes evidence or report files: signed records live in brainstorm/KEY.md and spec.md frontmatter, and discovery.md is the ledger.'))
    s.append(P('How it is wired', H2))
    s += bullets([
        '<font face="Courier">init-project.mjs --cost lean|full --worktree on|off --effort-* low..max</font> validates every value (anything else exits 2) and writes it into config.',
        '<font face="Courier">forge.mjs gate KEY</font> returns cost; /forge:go reads it at Stage 0 and, in full, follows <font face="Courier">skills/go/references/full.md</font>.',
        '/forge:brainstorm reads cost and, in full, loads <font face="Courier">skills/brainstorm/references/full.md</font>. Lean never loads those files, so their tokens are never spent.',
        '<font face="Courier">forge.mjs status</font> reports cost so the router knows the mode.',
    ])
    s.append(P('Models per stage (both modes)', H2))
    s.append(P('<font face="Courier">models.brainstorm / implement / test</font> in .forge/config.json (human-owned; init flags <font face="Courier">--model-brainstorm|--model-implement|--model-test</font>) take inherit (default, the session model), opus, sonnet, haiku or fable, optionally versioned (opus-5.5, opus-5-5, claude-opus-5-5). Subagents take only the family alias (the latest model of that family), so a version is accepted but cannot pin an older model: a non-current version warns. Invalid values fall back to inherit with a warning (modelWarnings in status / gate).'))
    s += bullets([
        '<b>test:</b> /forge:go runs Stage 3 (red tests) and test fixes in a subagent on that model.',
        '<b>implement:</b> Stages 4-5 (green, refactor) run in a subagent on that model.',
        '<b>brainstorm:</b> the Goldfish reviewer runs on it; the Q&amp;A stays in the session, and Forge tells the human once to /model X if it differs.',
        'Review, commit, verify and push stay in the session. forge.mjs status and gate print the resolved models. The skills request the subagent; no hook enforces it.',
    ])
    s.append(P('Thinking effort per stage (both modes)', H2))
    s.append(P('<font face="Courier">effort.brainstorm / implement / test</font> (init flags <font face="Courier">--effort-brainstorm|--effort-implement|--effort-test</font>) take inherit (default, the session effort), low, medium, high, xhigh or max, the same levels as Claude Code; ultrathink is accepted as max. Higher effort reasons longer and spends more tokens. The go subagents and the Goldfish get it as their effort; a stage with an effort but model inherit still runs in a subagent so it applies. For brainstorm, Forge tells the human once to set it for the session. Invalid values fall back to inherit (effortWarnings). Cheap pattern: brainstorm high, implement medium, test low.'))
    s.append(P('Other token savers (always on)', H2))
    s += bullets([
        '<b>Output rule:</b> the session hook tells every tool, skill and vendored plugin to reply with only the necessary text.',
        '<b>Install profiles:</b> only the plugin groups you need are loaded, keeping the skill list (and context) small.',
        '<b>No evidence or report files:</b> gates print a table; signed records go into existing frontmatter.',
        '<b>Batched tickets:</b> GO APP-1 APP-2 shares one analysis, one review, one test run, one commit, one verify and one push.',
        '<b>Deterministic work in scripts:</b> gate checks, red runs, ticket ranking, worktrees, verify and scaffolding are Node scripts, not model reasoning.',
    ])
    s.append(PageBreak())
    s.append(P('Example config', H2))
    s.append(Preformatted('''{
  "baseBranch": "main",
  "cost": "lean",
  "worktree": true,
  "models": { "brainstorm": "inherit", "implement": "inherit", "test": "inherit" },
  "effort": { "brainstorm": "inherit", "implement": "inherit", "test": "inherit" },
  "tracker": { "type": "local", "prefix": "APP" },
  "gates": { "changedLineCoverage": 90, "mutationScore": 70, "blockSeverities": ["high", "critical"] },
  "verify": { "require": ["lint","typecheck","unit","deps","licences","secrets","sast"], "timeoutMinutes": 30 },
  "licences": { "allowed": ["MIT","Apache-2.0","BSD-3-Clause","ISC", "..."] },
  "deploy": { "target": "undecided", "environments": ["staging","production"] },
  "watchdog": { "trigger": "both", "intervalMinutes": 15, "maxAttempts": 3 },
  "brainstorm": { "freshReview": "auto" }
}''', CODE))
    s.append(Spacer(1, 4))

    s.append(P('7. Guardrails enforced by hooks', H1))
    s.append(P('These run on every tool call. They are code, so the model cannot talk its way past them.'))
    s.append(table(['Guardrail', 'How it works'], [
        ['Human GO / APPROVE', 'Only a typed prompt (GO KEY, APPROVE SPEC/MOCKUP/SCHEMA) or the human\'s own terminal records approval with name and time, signed with a key in ~/.config/forge/ that Claude cannot read. Hand-written records fail verification. Agreed sections (hypothesis, decisions, ACs, non-goals, test plan) are frozen after GO.'],
        ['Path allowlist', 'Claude works freely only inside .forge/allowed-paths; everything else asks. Interpreter code (node -e, python -c, heredocs, scripts) is inspected for the paths it touches.'],
        ['Hard deny', '.env*, keys, secrets/, the signing key and every honeytoken decoy can never be read or changed by Claude.'],
        ['Human-only files', 'Allowlist, .forge/config.json (incl. cost and worktree), decoys, signed records, verify.sh, .forge/verify/, Claude settings, the CI workflow.'],
        ['Test protection', 'Committed tests, snapshots, test/coverage/mutation/lint/type/scanner config and related package.json / pyproject sections need human approval to change. New .skip, .only, @ts-ignore, eslint-disable, noqa, coverage-ignore are blocked.'],
        ['Red before green', 'On feature/KEY-* or bug/KEY-* branches, production code is blocked until forge.mjs red KEY signs red_record: new tests ran and failed on assertions, not syntax or import errors. Those tests are then locked.'],
        ['Worktrees', 'Inside .forge/worktrees/&lt;branch&gt; every rule applies to the worktree\'s own paths, branch and red records; the allowlist, decoys and config always come from the main checkout. A worktree is created only after a verified GO and removed only once its branch is pushed and clean.'],
        ['Git policy', 'No commits or pushes on main, no merges, no gh pr merge. Commit messages must read type(KEY): summary.'],
        ['Append-only ledger', 'discovery.md can only grow; merge=union keeps merges clean.'],
        ['Session rules', 'Output (concise), Edit (files changed only with Edit/Write, never Bash), Scale (assume 100,000+ concurrent users).'],
    ], [0.2 * W, 0.8 * W]))
    s.append(P('8. Honeytokens and decoys', H1))
    s.append(P('Honeytokens are fake credentials planted where an attacker (or a misbehaving agent) would look. Anyone using one triggers an alert, so a leak is detected the moment it is exploited.'))
    s += bullets([
        '<b>Planting:</b> /forge:secure step 3 uses GitGuardian\'s <font face="Courier">create-honeytokens</font> skill, once per repo or environment.',
        '<b>Forge never touches its own traps:</b> before planting, the human adds the decoy paths to <font face="Courier">.forge/decoys</font> (a human-only file). The guard merges them into the hard-deny list, so Claude cannot read, edit or leak them.',
        '<b>No echo:</b> decoy values are never printed into chat, commits or the tracker.',
        '<b>Detection and hygiene:</b> GitGuardian <font face="Courier">scan-secrets</font> and <font face="Courier">install-hooks</font> (ggshield) plus gitleaks in verify.sh stop real secrets from being committed.',
        '<b>Release check:</b> \'Honeytokens planted\' is an item on the ops/readiness.md checklist that gates production.',
    ])
    s.append(P('9. PentAGI: optional hacking simulation', H1))
    s.append(P('PentAGI (vxcontrol/pentagi) is a self-hosted autonomous penetration-testing system. It is deliberately <b>not vendored</b>: it is an application, not a skill. /forge:secure can run it only when the human explicitly triggers it, only against staging the human owns, and it needs Docker. Findings are added to the security summary.'))
    s.append(PageBreak())

    s.append(P('10. Quality gates (./verify.sh)', H1))
    s.append(P('Every /forge:go push, in both cost modes, must pass all gates. Thresholds live in .forge/config.json and only the human changes them. verify.sh needs only bash and node, so it runs identically on a laptop, in CI, in a worktree or on a machine without Claude.'))
    s.append(table(['Gate', 'Default'], [
        ['Format, lint, type-check, build (per package)', 'pass; lint, type-check and unit tests required'],
        ['Tests passing', '100%'],
        ['Coverage on changed lines (LCOV)', 'at least 90%'],
        ['Mutation score on changed code (Stryker / mutmut)', 'at least 70%'],
        ['Playwright e2e + axe accessibility', 'clean'],
        ['Security: semgrep (new vs base), gitleaks, npm/pnpm audit, pip-audit, /forge:secure findings', 'no high or critical; every required scanner ran'],
        ['Dependency licences', 'all in licences.allowed or a human exception'],
        ['NFR (optional): bundle size, Lighthouse, k6', 'your budgets'],
    ], [0.55 * W, 0.45 * W]))
    s.append(Spacer(1, 4))
    s.append(P('Auto-detects packages (root, backend/, frontend/, apps/*, workspaces) and uses each package\'s own scripts (Vitest, Jest, pytest, ruff, mypy, Stryker, mutmut). A commented-out GitHub workflow can be enabled to make the same gates a required status check.'))
    s.append(P('11. Files Forge creates in your project', H1))
    s.append(table(['Path', 'Purpose'], [
        ['.forge/config.json', 'Cost mode, worktree mode, models per stage, gates, base branch, tracker, verify, security ignores, licences, NFR, deploy target, goldfish, watchdog, Jira'],
        ['.forge/allowed-paths, .forge/decoys', 'Allowlist; honeytoken paths always denied'],
        ['.forge/worktrees/&lt;branch&gt;/', 'Temporary git worktree per /forge:go branch; git-excluded, removed after the push'],
        ['verify.sh, .forge/verify/', 'One command for every gate; human-owned'],
        ['spec.md', 'Living technical record of the app with a change log'],
        ['brainstorm/KEY.md', 'Per ticket: analysis, Q&amp;A, decisions, goldfish review, ACs, signed GO and red records, test evidence, what changed'],
        ['discovery.md', 'Append-only 5-line entry per ticket'],
        ['backlog/KEY.md', 'Local tickets (priority and depends_on feed /forge:next)'],
        ['mockups/ux.html, db/schema.md', 'New-app outputs'],
        ['ops/, deploy/plan.md', 'Readiness, runbook, SLOs; release and rollback'],
        ['gtm/&lt;release&gt;/', 'Launch material'],
    ], [0.3 * W, 0.7 * W]))
    s.append(P('12. Why this is different', H1))
    s += bullets([
        'Proof over claims: signed GO, signed red runs and hard gates mean \'done\' is verifiable, not asserted.',
        'The agent cannot cheat the process: it cannot weaken tests, lower thresholds, edit its own permissions, flip cost mode or read secrets.',
        'Standing on proven work: security from Trail of Bits, Cloudflare and GitGuardian; process from Superpowers; design from Impeccable, Emil Kowalski, Hallmark and Unslop; GTM from Anthropic and community skills.',
        'One system from idea to market: engineering, security, operations and launch in one traceable flow, with every decision recorded in Git.',
        'Knows what to do next: /forge:next ranks the backlog from priority, dependencies and the code itself.',
        'Tunable cost without tunable safety: lean saves tokens, full maximises accuracy, and the guardrails are identical in both.',
    ])

    out = os.path.join(DOCS, 'Forge-Agentic-SDLC-Technical-Guide.pdf')
    doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=15 * mm, bottomMargin=18 * mm, title='Forge: agentic SDLC + GTM for Claude Code', author='Forge maintainers')
    doc.build(s, onFirstPage=footer, onLaterPages=footer)
    return out


# ---------------------------------------------------------------- plugin lifecycle table
# (stage, plugin, repo, profile, what it consists of)
PLUGINS = [
    ['Process (all stages)', 'superpowers', 'obra/superpowers', 'core', 'brainstorming, writing-plans, executing-plans, test-driven-development, systematic-debugging, verification-before-completion, requesting/receiving-code-review, subagent-driven-development, dispatching-parallel-agents, using-git-worktrees, finishing-a-development-branch, writing-skills, using-superpowers, diagnosing-superpowers'],
    ['Mockup, doctor, browser tests', 'agent-browser', 'vercel-labs/agent-browser', 'core', 'agent-browser: browser automation CLI skill (navigate, click, fill, screenshot, e2e checks)'],
    ['Verify (/forge:go)', 'mutation-testing', 'trailofbits/skills', 'core', 'mutation-testing: configure mewt/muton, analyse surviving mutants'],
    ['Verify (/forge:go)', 'property-based-testing', 'trailofbits/skills', 'core', 'property-based-testing: Hypothesis, fast-check, proptest, Echidna, Medusa'],
    ['Mockup / UI build', 'impeccable', 'pbakaus/impeccable', 'design', 'impeccable skill (design, critique, audit, polish, animate frontend), agents (asset producer, documenter, finish/motion reviewers), hooks'],
    ['Mockup / UI build', 'emil', 'emilkowalski/skills', 'design', 'emil-design-eng, apple-design, animate, animation-performance, improve-animations, review-animations, remove-animations'],
    ['Mockup (layout, theme)', 'hallmark', 'Nutlope/hallmark', 'design', 'hallmark: varied layout shapes and preset themes (direction only in Forge)'],
    ['Mockup (audit)', 'unslop', 'heydamir/unslop', 'design', 'unslop: fixes AI-looking UI (spacing, colour, type, copy, details)'],
    ['Database', 'postgres-best-practices', 'supabase/agent-skills', 'data', 'supabase-postgres-best-practices: schema, indexes, migrations, queries, RLS rules'],
    ['Database / backend / API', 'backend-development', 'wshobson/agents', 'data', 'architecture-patterns, microservices-patterns, cqrs-implementation, event-store-design, projection-patterns, saga-orchestration, temporal-python-testing, workflow-orchestration-patterns'],
    ['API', 'api-scaffolding', 'wshobson/agents', 'data', 'api-design-principles, fastapi-templates, agents'],
    ['Database', 'database-design', 'wshobson/agents', 'data', 'postgresql-table-design skill, database agents'],
    ['Architecture', 'c4-architecture', 'wshobson/agents', 'data', 'C4 architecture agents and commands'],
    ['Security', 'security-audit', 'cloudflare/security-audit-skill', 'security', 'security-audit: six-phase audit of the diff with JSON report schema'],
    ['Security', 'static-analysis', 'trailofbits/skills', 'security', 'codeql, semgrep, sarif-parsing'],
    ['Security', 'variant-analysis', 'trailofbits/skills', 'security', 'variant-analysis: find similar bugs from a known pattern'],
    ['Security', 'differential-review', 'trailofbits/skills', 'security', 'differential-review: security review of changes with blast radius'],
    ['Security', 'insecure-defaults', 'trailofbits/skills', 'security', 'insecure-defaults: hardcoded creds, fallback secrets, weak auth'],
    ['Security', 'sharp-edges', 'trailofbits/skills', 'security', 'sharp-edges: footgun APIs and risky designs'],
    ['Security', 'supply-chain-risk-auditor', 'trailofbits/skills', 'security', 'supply-chain-risk-auditor: npm / PyPI / Go dependency risk'],
    ['Security', 'gitguardian', 'GitGuardian/agent-skills', 'security', 'scan-secrets, create-honeytokens, install-hooks'],
    ['Go to market', 'marketing-skills', 'coreyhaines31/marketingskills', 'gtm', 'ai-seo, seo-audit, copywriting, copy-editing, cro, emails, launch, pricing, paywalls, onboarding, signup, social, analytics, churn-prevention, competitors, customer-research, marketing-plan, product-marketing, sales-enablement, schema'],
    ['Go to market', 'sales', 'anthropics/knowledge-work-plugins', 'gtm', 'call-prep, call-summary, handle-objection, account-research, account-plan, deal-review, pipeline-review, draft-outreach, forecast, and more'],
    ['Go to market', 'customer-support', 'anthropics/knowledge-work-plugins', 'gtm', 'kb-article, ticket-triage, draft-response, customer-escalation, customer-research'],
    ['Go to market', 'marketing', 'anthropics/knowledge-work-plugins', 'gtm', 'campaign-plan, content-creation, brand-review, email-sequence, seo-audit, performance-report, competitive-brief'],
    ['Go to market (docs)', 'hermes', 'divyekant/hermes', 'gtm', 'hermes skill with templates: audience-specific docs and release notes from code'],
    ['3D projects only', 'threejs', 'cloudai-x/threejs-skills', '3d', 'threejs-fundamentals, geometry, materials, lighting, shaders, animation, loaders, textures, postprocessing, performance, interaction, react-three-fiber, asset-pipeline'],
]

FORGE_SKILLS = [
    ['Setup', '/forge:init', 'Creates .forge/ (allowlist, config with cost and worktree mode, decoys), discovery.md, brainstorm/, hard-deny rules.'],
    ['Setup', '/forge:doctor', 'Checks git, gh, tracker, Node, Python, Playwright, scanners, signing key, Docker, hooks.'],
    ['Spec', '/forge:spec', 'Deep interview to spec.md with F-01.. features and G/W/T criteria. Uses superpowers:brainstorming.'],
    ['Mockup', '/forge:mockup', 'One mockups/ux.html, all screens and click path. Sequences hallmark, impeccable, emil, unslop, agent-browser.'],
    ['Database', '/forge:db', 'ERD, migration, seed, schema tests. Uses database-design and postgres-best-practices.'],
    ['Scaffold', '/forge:scaffold', 'Clones a pinned open-source boilerplate, proves green, strips demo, wires coverage/Playwright/mutation.'],
    ['Backlog', '/forge:backlog, /forge:add-ticket', 'Spec to ordered vertical-slice tickets; single ticket creation.'],
    ['Pick work', '/forge:next', 'Ranks open tickets (local, GitHub, Jira) with next.mjs, code-checks the top 10, recommends the best 3. Read-only.'],
    ['Per ticket', '/forge:brainstorm', 'Ticket analysis into brainstorm/KEY.md; goldfish fresh-context reviewer agent.'],
    ['Per ticket', '/forge:go', 'Own git worktree, signed red tests, code to green, one commit, ./verify.sh gates, push, worktree removed. Hooks guard.mjs, go-capture.mjs.'],
    ['Protect', '/forge:watch', 'Playwright watchdog, flaky quarantine, auto-fix branch.'],
    ['Security', '/forge:secure', 'Runs the vendored security plugins in order; optional PentAGI on owned staging.'],
    ['Operate / release', '/forge:ops, /forge:ship', 'Logging, tracing, alerts, backups, runbook; containers, 12-factor, staging to prod, rollback.'],
    ['Go to market', '/forge:launch', 'Calls hermes, marketing-skills, sales, customer-support.'],
    ['Any time', '/forge:forge, /forge:access', 'Router for next step; path allowlist.'],
]


def lifecycle():
    size = landscape(A4)
    W = size[0] - 24 * mm
    title = ParagraphStyle('t', fontName='Helvetica-Bold', fontSize=16, leading=20, alignment=TA_CENTER)
    s = [P('Forge: plugins loaded from existing repos (used as is)', title), Spacer(1, 3 * mm),
         P('All plugins below are vendored from existing open-source repos, pinned to an exact commit and copied unmodified. sync-vendor.mjs only drops excluded paths (tests, docs, CI, installers); no SKILL.md is edited. Order follows building an app from the start.', CELL), Spacer(1, 3 * mm),
         flow_diagram(min(W, 200 * mm)), Spacer(1, 4 * mm)]
    s.append(table(['Stage', 'Plugin to call', 'Source repo', 'What it consists of', 'Profile', 'Status'],
                   [[r[0], f'<b>{r[1]}</b>', r[2], r[4], r[3], '<b>As is</b> (pinned commit, unmodified)'] for r in PLUGINS],
                   [0.11 * W, 0.12 * W, 0.15 * W, 0.42 * W, 0.07 * W, 0.13 * W]))
    s.append(Spacer(1, 6 * mm))
    s.append(KeepTogether([P('Original Forge skills (written for this repo; they call the plugins above)', H2),
                           table(['Stage', 'Command', 'What it consists of', 'Status'],
                                 [[r[0], f'<b>{r[1]}</b>', r[2], 'Original (not from another repo)'] for r in FORGE_SKILLS],
                                 [0.11 * W, 0.17 * W, 0.57 * W, 0.15 * W])]))
    out = os.path.join(DOCS, 'Forge-Plugin-Lifecycle-Table.pdf')
    doc = SimpleDocTemplate(out, pagesize=size, leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm, bottomMargin=18 * mm, title='Forge plugin lifecycle table', author='Forge maintainers')
    doc.build(s, onFirstPage=footer, onLaterPages=footer)
    return out


if __name__ == '__main__':
    print(guide())
    print(lifecycle())
