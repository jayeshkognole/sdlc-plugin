import fs from 'node:fs';
import path from 'node:path';
import { matchAny, dirCovered } from './glob.mjs';
import { bashPathRefs, opaqueWrites } from './bash-paths.mjs';
import { keyDir } from './sign.mjs';
import { locate, trustedOutside, isHardDenied, isWriteDenied, allow, ask, deny, toolFilePath, WRITE_TOOLS } from './common.mjs';

// Glob characters in a path: test a few concrete expansions against hard-deny.
function expansions(rel) {
  if (!/[*?[{]/.test(rel)) return [rel];
  return [rel.replace(/[*?]/g, ''), rel.replace(/[*?]/g, 'x'), rel.replace(/\*/g, '.local').replace(/\?/g, 'x')];
}

/**
 * Classify one path access.
 *   write: whether the access modifies the file
 *   kind:  'file' | 'search' (directory search)
 */
export function classifyPath(ctx, p, { write = false, kind = 'file', cwd } = {}) {
  const loc = locate(ctx.projectDir, p, cwd ?? ctx.cwd);
  const kd = locate(ctx.projectDir, keyDir()).abs;
  if (loc.abs === kd || loc.abs.startsWith(kd + path.sep)) return deny('the Forge signing key is human-only. Claude may not read or change it.');
  if (!loc.inside) {
    // secrets are protected wherever they live (~/.aws/credentials, ~/.ssh/id_rsa, ...)
    if (expansions(loc.abs.replace(/^\/+/, '')).some((r) => isHardDenied(r, ctx.policy))) {
      return deny(`${loc.abs} matches the hard-deny list (secrets). Claude may not read or change it.`);
    }
    if (!write && trustedOutside(loc.abs)) return allow();
    // temp dirs are writable; installed plugin code is read-only for Claude
    if (write && trustedOutside(loc.abs) && !loc.abs.includes(`${path.sep}.claude${path.sep}plugins${path.sep}`)) return allow();
    return ask(`${write ? 'write to' : 'access'} ${loc.abs} is outside the project; Forge only allows paths listed in .forge/allowed-paths`);
  }
  const rel = loc.rel;
  if (expansions(rel).some((r) => isHardDenied(r, ctx.policy))) {
    return deny(`${rel} is on the hard-deny list (secrets / honeytoken decoys). Claude may not read or change it.`);
  }
  if (write && expansions(rel).some((r) => isWriteDenied(r, ctx.policy))) {
    return deny(`${rel} is human-only (access control / GO records / Claude settings). Ask the human to change it.`);
  }
  if (rel === '.') {
    if (kind === 'search' && !dirCovered('', ctx.policy.allow) && ctx.config.askOnUncoveredSearch) {
      return ask('search of the whole project; the allowlist does not cover every path. Prefer searching an allowed folder (path parameter).');
    }
    return allow();
  }
  let isDir = false;
  try {
    isDir = fs.statSync(loc.abs).isDirectory();
  } catch {
    isDir = false;
  }
  if (isDir) {
    if (dirCovered(rel, ctx.policy.allow) || matchAny(rel, ctx.policy.allow)) return allow();
    if (kind === 'search' && !ctx.config.askOnUncoveredSearch) return allow();
    return ask(`${rel}/ is not fully covered by .forge/allowed-paths`);
  }
  if (matchAny(rel, ctx.policy.allow)) return allow();
  return ask(`${rel} is not in .forge/allowed-paths. Approve once, or ask the human to add a glob for it (/forge:access).`);
}

export function checkPathAllowlist(toolName, input, ctx) {
  const file = toolFilePath(toolName, input);
  if (file) return classifyPath(ctx, file, { write: WRITE_TOOLS.has(toolName) });

  if (toolName === 'Glob') {
    const base = input.path || ctx.cwd;
    const loc = locate(ctx.projectDir, base, ctx.cwd);
    if (!loc.inside && !trustedOutside(loc.abs)) return ask(`file listing outside the project: ${loc.abs}`);
    // listing names is low risk; protected names are still hidden from reads
    return allow();
  }
  if (toolName === 'Grep') {
    const base = input.path || ctx.cwd;
    return classifyPath(ctx, base, { kind: 'search' });
  }
  if (toolName === 'Bash') {
    const results = [];
    for (const ref of bashPathRefs(input.command ?? '', ctx.cwd)) {
      const r = classifyPath(ctx, ref.path, { write: ref.write, kind: 'search', cwd: ref.cwd });
      if (r.decision !== 'allow') results.push({ ...r, reason: `${r.reason} (in \`${ref.cmd}\`)` });
    }
    for (const s of opaqueWrites(input.command ?? '', ctx.cwd)) {
      results.push(ask(`${s.interp} ${s.source === 'stdin' ? 'code piped from stdin' : 'inline code'} writes files at paths Forge cannot see. Approve only after reading the code.`));
    }
    const worst = results.find((r) => r.decision === 'deny') ?? results.find((r) => r.decision === 'ask');
    return worst ?? allow();
  }
  return allow();
}
