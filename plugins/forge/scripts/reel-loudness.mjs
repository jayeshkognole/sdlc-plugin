#!/usr/bin/env node
// Normalise a reel to -14 LUFS integrated, true peak <= -1 dBTP (two-pass loudnorm).
//   node reel-loudness.mjs <in.mp4> [out.mp4]
// Prints one JSON line: {"in":{"I","TP"},"out":{"I","TP"},"file"}
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './lib/ffmpeg.mjs';

const TARGET = 'I=-14:TP=-1.5:LRA=11';

function measure(ffmpeg, file) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', `loudnorm=${TARGET}:print_format=json`, '-f', 'null', '-'],
    { encoding: 'utf8', timeout: 120000 });
  const m = (r.stderr ?? '').match(/\{[^{}]*"input_i"[^{}]*\}/g);
  if (r.status !== 0 || !m) throw new Error(`loudness measure failed for ${file}: ${(r.stderr ?? '').trim().split('\n').pop()}`);
  return JSON.parse(m.at(-1));
}

let tools;
try {
  tools = findFfmpeg();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const [input, outArg] = process.argv.slice(2);
if (!input) {
  console.error('usage: reel-loudness.mjs <in.mp4> [out.mp4]');
  process.exit(2);
}
const output = outArg ?? input.replace(/(\.[^./]+)?$/, '.norm.mp4');
try {
  const m = measure(tools.ffmpeg, input);
  const af = `loudnorm=${TARGET}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const r = spawnSync(tools.ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-i', input, '-af', af, '-ar', '48000', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', output],
    { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error(`loudnorm failed: ${(r.stderr ?? '').trim()}`);
  const o = measure(tools.ffmpeg, output);
  console.log(JSON.stringify({ in: { I: +m.input_i, TP: +m.input_tp }, out: { I: +o.input_i, TP: +o.input_tp }, file: output }));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
