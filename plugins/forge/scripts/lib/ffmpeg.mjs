// Locate ffmpeg / ffprobe: HYPERFRAMES_FFMPEG_PATH / HYPERFRAMES_FFPROBE_PATH first, then PATH.
import fs from 'node:fs';
import path from 'node:path';

function onPath(name) {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const p = path.join(dir, name);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {}
  }
  return null;
}

function pick(envVar, name) {
  const e = process.env[envVar];
  if (e && fs.existsSync(e)) return e;
  return onPath(name);
}

export function findFfmpeg() {
  const ffmpeg = pick('HYPERFRAMES_FFMPEG_PATH', 'ffmpeg');
  if (!ffmpeg) throw new Error('ffmpeg not found: install it or set HYPERFRAMES_FFMPEG_PATH');
  const ffprobe = pick('HYPERFRAMES_FFPROBE_PATH', 'ffprobe');
  if (!ffprobe) throw new Error('ffprobe not found: install it or set HYPERFRAMES_FFPROBE_PATH');
  return { ffmpeg, ffprobe };
}
