# /forge:reel - marketing reels from research - design

Date: 2026-12-25. Status: draft for approval.

## Intent

The user markets their applications with short vertical videos (Instagram Reels, TikTok, YouTube Shorts). The reels are **marketing content, not product ads**: each one names a problem the app's users have, shows the gap in the market (what existing tools get wrong), and says what to do about it. Example for Roamies (travel-test): "Solo travellers get stuck splitting costs over WhatsApp. Here's why the usual apps fail them, and what to do instead."

A product promo, or any mention of the app, appears only when the user's brief asks for it ("end with Roamies as the fix").

## Goals

- One command, `/forge:reel`, runs the whole loop: research, angles, script, scenes, voice and captions, check, render, loudness, review. It loops until the checks pass.
- The material is real. Problems and gaps come from a **mix of the user's notes and web research**. Every line in the script traces back to the user's notes or a cited source.
- Everything is free and local: no API keys, no paid services, no uploads.
- The output looks designed: real screens and brand colours when the app is shown, readable type and safe zones that suit each platform.

## Non-goals

- Posting, scheduling or uploading reels anywhere.
- Promo or feature ads by default. These happen only when the brief asks.
- AI-generated video or images, avatars, voice cloning, or paid voices.
- Landscape (16:9) films. Square and 4:5 feed sizes are possible later, not in v1.

## Anti-goals (a failure even if it works)

- Invented statistics, quotes, reviews or "studies". A claim with no source.
- A reel or its media committed to git, or posted.
- Any data sent to HeyGen, HyperFrames or other services: telemetry, share links, cloud renders, sign-in.
- Unpinned tool versions that silently change.

## Constraints

- Forge repo rules: no npm dependencies in Forge itself, Node >= 22.20. Every guard change gets a test (`npm test`, node:test in `tests/`). `marketplace.json` and `THIRD_PARTY.md` are regenerated with `node scripts/build-marketplace.mjs`, never hand-edited. Vendored files are synced with `scripts/sync-vendor.mjs` and their diff is reviewed by the human before commit.
- Edits happen only through the Edit and Write tools (the repo's edit rule).
- The scale rule applies to whatever the generated content describes. For this skill it mostly means bounded work: a cap on search queries per topic, a cap on review loops, and timeouts on renders.

## Approaches considered

| | Approach | Trade-off | Picked |
|---|---|---|---|
| A | One `/forge:reel` skill, with guards enforced by Forge hooks | One larger skill, but a single command and the hard rules actually hold | **Yes** (user picked) |
| B | Three chained skills (`reel-research`, `reel-script`, `reel-make`) | Stages can be rerun alone, but there's more to maintain and the hand-offs can drift; A can already resume from its files | No |
| C | One skill whose rules live in the prompt only | Fastest to build, but "never commit, never post" depends on the agent following the prompt | No |

Engine choice, from trials on travel-test, 2026-12-24/25:
- **HyperFrames** (heygen-com/hyperframes, Apache-2.0, v0.10.66): the best look, a 123-rule `check`, built-in Kokoro voice and whisper captions. **Chosen.**
- **explainroo** (MIT): the safest code, and its `record` drives a live app with zooms timed to the voice. Its themes look templated. A possible second mode later.
- **reel-studio engine** (MIT): works, but has one bug and a single maintainer. Fallback only.
- Rejected: Remotion (paid licence for teams of 4 or more), MoneyPrinterTurbo (stock footage), onetake (non-commercial licence), vibe-motion (no licence), Revideo (stale).

## Decided design

### Install and vendoring
- Add a `hyperframes` entry to `vendor/vendor.json`: repo `heygen-com/hyperframes`, pinned through `vendor.lock.json`, licence Apache-2.0, profile **gtm**. Include only `skills/hyperframes`, `skills/hyperframes-cli`, `skills/media-use`, the plugin manifest (`plugin.json` and `.claude-plugin/`) and `LICENSE`. Exclude the Pro skills `style-sampling` and `reverse-any-video`, plus `figma`, `slideshow`, `remotion-to-hyperframes` and community skills.
- The plugin manifest is what pins the CLI version: the launcher `skills/hyperframes/scripts/plugin-cli.mjs` reads it. Bumping HyperFrames means a vendor update plus review.
- The CLI itself (`hyperframes@<pinned>`) is fetched by npx on first use and cached in `~/.npm/_npx`. It is not vendored.
- The gtm profile description gains "marketing reels (HyperFrames)".

### The skill: `plugins/forge/skills/reel/SKILL.md`
It reads `marketingskills` (`customer-research`, `competitors`, `copywriting`, `social`) for method, and the vendored HyperFrames skills for the render contract. Stages, each resumable from its files:

1. **Brief.** Inputs:
   - the user's request (topic, platform, length, default about 15 to 30 s, and whether to show the app);
   - the user's notes, from a path they give or `gtm/reels/notes/` if it exists;
   - `spec.md` (vision, users, GTM section) and `discovery.md`.
   Ask only what's missing, one question at a time.
2. **Research.** Web search on: competitor apps and their app-store reviews, Reddit and forum threads, and articles. Bounded: at most about 12 searches and 15 page reads per topic.
   - **Generic queries only (user's decision).** Search queries never contain the app's name, its features as named in spec.md, or details from the user's notes. Queries describe the category and problem ("group trip expense splitting problems"), and competitor names found in results may be searched. Before each search the skill checks the query against the app name and distinctive note terms, and rewrites it if it matches. Page fetches go only to URLs returned by search.
   - Write `gtm/reels/<topic>/research.md` with three lists: pain points, market gaps (competitor → what it misses) and "what to do". Every item carries its source: `[note: <file>]` or a URL with the date read.
   - Where the user's notes and the research disagree, list the conflict for the user. Don't resolve it silently.
3. **Angles.** If no topic was given, propose 3 to 5 reel angles from the research. The user picks one or more, and each angle becomes its own folder.
4. **Script.** `script.md` has a hook line, beats and the closing line, plus on-screen text per beat.
   - **Traceability rule:** every claim has an id pointing to a line in `research.md`. A claim with no id is cut.
   - Platform rules: the hook lands in the first second, the frame changes every 2 to 4 s, and claims stay short (about 5 words a line).
   - The app appears only if the brief says so. The user approves the script before any render.
5. **Scenes.** A HyperFrames project in `gtm/reels/<topic>/video/`, created with `init --skip-skills`.
   - Visuals are kinetic type, cards and simple data visuals, drawn in HTML. When the app is shown, use its real screens: screenshots of `mockups/ux.html` or the running frontend, captured with Playwright. No AI-made product screens.
   - Brand colours and fonts come from the project's mockup or frontend, or the user.
   - **GSAP is vendored locally into `video/assets/`, not loaded from the CDN.**
6. **Voice and captions.** `hyperframes tts` (Kokoro, local) per line, then `hyperframes transcribe` (whisper, local) for word timings, and captions built from them.
7. **Check loop.** Run `hyperframes check --json`, fix every error and weigh every warning, then re-run. Cap: 5 rounds. After that, report what's left to the user.
8. **Render, then normalise loudness.** `hyperframes render`, then a Forge helper normalises to −14 LUFS with a true peak of −1 dBTP or lower, and reports the measured values.
9. **Review.** Take a frame strip at the hook, each cut and the end, and look at it. Check against: hook readable without sound, nothing in platform UI zones, every claim on screen traces to `research.md`, no invented numbers. Fix and loop back to stage 7, at most 3 times. Then show the user the reel path, the frame strip and the claim → source table.
10. **Deliver.** Write `gtm/reels/<topic>/out/reel.mp4` and `gtm/reels/<topic>/post.md` (caption and hashtags, as a draft). `post.md` sits beside `research.md` and `script.md`, not in `out/`, which holds only media. Nothing is posted.

**Preflight (my call).** If the HyperFrames plugin isn't installed (the gtm profile is missing), the skill stops and says to run `./install.sh --profile gtm`. It doesn't fall back to anything else. The doctor's reel checks run only when gtm is installed.

**Downloads (my call).** Fetching tools and model weights is allowed, because nothing of the user's is sent: the CLI from npm, the Kokoro and whisper weights from HuggingFace or GitHub, GSAP. On first use, the skill lists what it will install, for example `pip install kokoro-onnx soundfile` into a venv at `~/.cache/forge/reel-venv` (pointed to with `HYPERFRAMES_PYTHON`), and installs only after the user says yes, once. Nothing is installed globally without that yes.

Environment for every HyperFrames call: `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1`. Also skip the core skill's "usage note" step (`hyperframes events`), and point to ffmpeg with `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH` when it isn't on PATH.

### Guards (Forge hooks, enforced in code)
Added to `plugins/forge/hooks/core/`, wired through `guard.mjs`, each with tests in `tests/hooks.test.mjs`:

1. **No reel media in git.** Block `git add` / `git commit` (including `-a` and pathspecs) when the staged or named paths include media under `gtm/reels/`: `*.mp4 *.mov *.webm *.wav *.mp3 *.m4a *.png *.jpg *.gif`, `video/**` and `out/**`. `research.md`, `script.md` and `post.md` (all at `gtm/reels/<topic>/`) stay committable.

Like the existing guards, these are active only in Forge-initialised projects (`.forge/allowed-paths` present). That's my call, for consistency.
2. **No upload commands.** Block Bash commands that run HyperFrames `share`, `publish`, `cloud`, `lambda`, `cloudrun`, `auth`, `login`, `events`, or `render --file-issue`, whether through `npx hyperframes`, `hyperframes` or `plugin-cli.mjs`.
3. **Telemetry.** The skill sets both environment variables. The guard also blocks a HyperFrames Bash call that lacks `HYPERFRAMES_NO_TELEMETRY=1`. (This one is the builder's call; see below.)

`/forge:init` (`init-project.mjs`) appends to `.gitignore`:
```
gtm/reels/**/video/
gtm/reels/**/out/
```
It adds the lines only if they're missing (idempotent), and a test covers it.

### Helpers (`plugins/forge/scripts/`)
- `reel-loudness.mjs <in.mp4> [out.mp4]`: a two-pass ffmpeg `loudnorm` to −14 LUFS and −1 dBTP, reporting the measured I and TP. No dependencies. It finds ffmpeg on PATH or through an env var, and fails with a clear message if none is found.
- `reel-frames.mjs <mp4> <t...>`: writes a frame strip JPG for the review step.

### Doctor
`/forge:doctor` adds optional checks in the gtm profile: ffmpeg and ffprobe, the Python `kokoro-onnx` and `soundfile` packages (for `hyperframes tts`), and the pinned HyperFrames version. It warns on each; none of them fails.

### Docs
- README: a `/forge:reel` row in the commands table, and HyperFrames in the plugin table.
- `THIRD_PARTY.md` and `marketplace.json`, regenerated with the script.
- PDFs are regenerated with `scripts/build-docs.py` only if the user asks.

## Left to the builder
- How to detect HyperFrames commands robustly in the Bash guard: reuse `core/shell.mjs` parsing.
- Whether the telemetry guard (3) blocks or rewrites. Blocking with a message is the safer default.
- The exact wording and section layout of SKILL.md, following the style of the other Forge skills: tables for inputs and outputs, a short rules list.
- Where the vendored GSAP file comes from: copy it from the npx-cached CLI's runtime or the HyperFrames package, at the version the template names.
- Test fixtures for the guards.
