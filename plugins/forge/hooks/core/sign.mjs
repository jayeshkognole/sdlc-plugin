import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Local signing key for human records (GO, approvals) and red-run evidence.
// It lives outside the project (hard-denied to Claude's tools), so a record that
// Claude writes by hand into .forge/ does not verify.
//   FORGE_KEY_DIR overrides the location (tests).

export function keyDir() {
  return process.env.FORGE_KEY_DIR || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'forge');
}

export function keyPath() {
  return path.join(keyDir(), 'signing.key');
}

export function loadKey({ create = true } = {}) {
  const f = keyPath();
  try {
    return fs.readFileSync(f, 'utf8').trim();
  } catch {
    if (!create) return null;
    const key = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    fs.writeFileSync(f, `${key}\n`, { mode: 0o600 });
    return key;
  }
}

export const keyIdOf = (key) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);

function canonical(obj) {
  const clean = Object.fromEntries(Object.entries(obj).filter(([k]) => k !== 'sig' && k !== 'keyId').sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify(clean);
}

/** Returns obj plus { keyId, sig }. */
export function sign(obj) {
  const key = loadKey();
  const sig = crypto.createHmac('sha256', key).update(canonical(obj)).digest('hex');
  return { ...obj, keyId: keyIdOf(key), sig };
}

/** { ok, reason } */
export function verifySigned(obj) {
  if (!obj?.sig || !obj?.keyId) return { ok: false, reason: 'record is not signed (made by an older Forge or by hand)' };
  const key = loadKey({ create: false });
  if (!key) return { ok: false, reason: 'no Forge signing key on this machine' };
  if (obj.keyId !== keyIdOf(key)) return { ok: false, reason: 'record was signed on another machine' };
  const want = crypto.createHmac('sha256', key).update(canonical(obj)).digest('hex');
  const ok = want.length === obj.sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(obj.sig));
  return ok ? { ok: true } : { ok: false, reason: 'signature does not match (record edited after it was made)' };
}

export const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
