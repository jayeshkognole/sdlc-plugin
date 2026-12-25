#!/usr/bin/env node
// Frame strip for reviewing a reel: one horizontal JPG of the frames at the given seconds.
//   node reel-frames.mjs <reel.mp4> <t...> [--out strip.jpg]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './lib/ffmpeg.mjs';

let tools;
try {
  tools = findFfmpeg();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const out = oi >= 0 ? args.splice(oi, 2)[1] : null;
const [input, ...times] = args;
if (!input || !times.length || times.some((t) => !/^\d+(\.\d+)?$/.test(t))) {
  console.error('usage: reel-frames.mjs <reel.mp4> <seconds...> [--out strip.jpg]');
  process.exit(2);
}
const target = out ?? input.replace(/(\.[^./]+)?$/, '.frames.jpg');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-frames-'));
const run = (a) => {
  const r = spawnSync(tools.ffmpeg, ['-hide_banner', '-v', 'error', '-y', ...a], { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) {
    console.error(r.stderr.trim());
    process.exit(1);
  }
};
const frames = times.map((t, i) => {
  const f = path.join(tmp, `f${i}.jpg`);
  run(['-ss', t, '-i', input, '-frames:v', '1', '-vf', 'scale=-2:640', f]);
  return f;
});
if (frames.length === 1) fs.copyFileSync(frames[0], target);
else run([...frames.flatMap((f) => ['-i', f]), '-filter_complex', `hstack=inputs=${frames.length}`, target]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(target);
