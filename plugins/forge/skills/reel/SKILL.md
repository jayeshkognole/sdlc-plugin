---
name: reel
description: Short vertical marketing reel about the problems, market gaps and what to do in the app's space, built from the user's notes plus generic web research, rendered locally with HyperFrames (HTML + GSAP, Kokoro voice, whisper captions), checked, loudness-normalised and reviewed in a loop. Not an ad; the app appears only if the brief asks. Use when the user asks for a reel, short, TikTok/Reels/Shorts video or a "problems / gaps" video. Nothing is posted or committed.
---

# Forge reel

Marketing content, not a promo: pain points, market gaps (competitor → what it misses) and what to do. Every claim traces to the user's notes or a cited source.

## Preflight
- The `hyperframes` plugin (gtm profile) must be installed. If not, stop: "run `./install.sh --profile gtm` in the Forge repo, restart Claude Code". No fallback engine.
- Every HyperFrames call: `HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 npx hyperframes ...` (the Forge guard blocks calls without it). If ffmpeg is not on PATH, also set `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH`.
- Skip the HyperFrames skill's "usage note" / `hyperframes events` step. Never use `/media-use`, HeyGen, Gemini or any cloud voice; never run `share`, `publish`, `cloud`, `lambda`, `cloudrun`, `auth`, `login` or `render --file-issue` (all blocked).
- First use only: list what will be installed (`uv venv ~/.cache/forge/reel-venv && uv pip install --python ~/.cache/forge/reel-venv kokoro-onnx soundfile`; the CLI via npx; Kokoro and whisper weights; GSAP) and install only after the user says yes, once. Then `HYPERFRAMES_PYTHON=~/.cache/forge/reel-venv/bin/python`. Nothing global without that yes.

## Inputs and outputs

| Input | From |
|---|---|
| Topic, platform, length (default 15 to 30 s), show the app or not | The user's request; ask only what is missing, one question at a time |
| Notes | A path the user gives, else `gtm/reels/notes/` if it exists |
| Product context | `spec.md` (vision, users, GTM section), `discovery.md` |
| Brand colours and fonts | `mockups/ux.html` or the frontend, else ask |

| Output (`gtm/reels/<topic>/`) | Git |
|---|---|
| `research.md`, `script.md`, `post.md` | May be committed |
| `video/` (HyperFrames project), `out/reel.mp4`, frame strip | Never: gitignored and blocked by the Forge guard |

## Stages (each resumes from its files)
1. **Brief.** Read the inputs above.
2. **Research.** Method: marketing-skills `customer-research` and `competitors`. Competitor apps and app-store reviews, Reddit and forum threads, articles. At most ~12 searches and 15 page reads per topic.
   - **Generic queries only.** A query never contains the app's name, its feature names from spec.md or details from the notes. Describe the category and the problem: "group trip expense splitting problems", not "<AppName> cost split". Before each search, check the query against the app name and distinctive note terms; rewrite it if it matches. Competitor names found in results may be searched. Fetch only URLs returned by search.
   - `research.md`: three numbered lists, pain points (P1…), gaps (G1…, competitor → what it misses), what to do (D1…). Each item ends with `[note: <file>]` or `<url> (read YYYY-MM-DD)`. List note/research conflicts for the user under `## Conflicts`; never resolve them silently.
3. **Angles.** No topic given: propose 3 to 5 angles from the research; each one the user picks gets its own folder.
4. **Script.** Method: `copywriting`, `social`. `script.md`: hook line, beats, closing line, on-screen text per beat.
   - Every claim carries its research id (`[P2]`, `[G1]`). A claim with no id is cut. No invented numbers or quotes.
   - Hook in the first second; frame changes every 2 to 4 s; on-screen lines about 5 words.
   - The app appears only if the brief says so.
   - **The user approves the script before anything renders.**
5. **Scenes.** `HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 npx hyperframes init gtm/reels/<topic>/video --skip-skills`, 1080x1920. Kinetic type, cards and simple data visuals in HTML. If the app is shown, use its real screens (Playwright screenshots of `mockups/ux.html` or the running frontend); never AI-made product screens. Copy GSAP into `video/assets/` from the HyperFrames package; no CDN `<script src>`. Follow the vendored `hyperframes` skill's composition contract.
6. **Voice and captions.** `hyperframes tts` per line (Kokoro, local), `hyperframes transcribe <voice.wav> --engine whisper --model small.en --json` (local; never `--engine heygen`, which is blocked) for word timings. Build captions from those timings but with the script's spelling (whisper mishears names). Music is optional: a royalty-free file the user supplies, or a simple ffmpeg-made bed.
7. **Check loop.** `hyperframes check --json`; fix every error, weigh every warning, re-run. At most 5 rounds, then report what is left.
8. **Render and loudness.** `hyperframes render`, then `node ${CLAUDE_PLUGIN_ROOT}/scripts/reel-loudness.mjs <render.mp4> gtm/reels/<topic>/out/reel.mp4` (−14 LUFS, true peak ≤ −1 dBTP; prints the measured values).
9. **Review.** `node ${CLAUDE_PLUGIN_ROOT}/scripts/reel-frames.mjs out/reel.mp4 <hook> <each cut> <end> --out out/frames.jpg`, then look at it: hook readable without sound, nothing in platform UI zones, every on-screen claim traces to `research.md`, no invented numbers. Fix and go back to stage 7, at most 3 times.
10. **Deliver.** `post.md`: caption and hashtags, as a draft. Report: reel path, frame strip path, claim → source table, measured LUFS and TP.

## Rules
- Nothing is posted, uploaded or shared, and reel media is never committed or pushed. Drafts only.
- Search queries stay generic (stage 2).
- Claims must trace to `research.md`; the app appears only when asked.
