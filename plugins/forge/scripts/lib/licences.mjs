import fs from 'node:fs';
import path from 'node:path';

// Licence policy for shipped dependencies. A product you sell must not pull in
// copyleft (GPL / AGPL / SSPL ...) or unknown licences without a human decision.

const ALIASES = {
  'APACHE 2.0': 'Apache-2.0',
  'APACHE-2': 'Apache-2.0',
  'APACHE LICENSE 2.0': 'Apache-2.0',
  'APACHE SOFTWARE LICENSE': 'Apache-2.0',
  'MIT LICENSE': 'MIT',
  'BSD LICENSE': 'BSD-3-Clause',
  BSD: 'BSD-3-Clause',
  'NEW BSD': 'BSD-3-Clause',
  'SIMPLIFIED BSD': 'BSD-2-Clause',
  'ISC LICENSE (ISCL)': 'ISC',
  'PYTHON SOFTWARE FOUNDATION LICENSE': 'PSF-2.0',
  'MOZILLA PUBLIC LICENSE 2.0 (MPL 2.0)': 'MPL-2.0',
  'THE UNLICENSE (UNLICENSE)': 'Unlicense',
};

const CLASSIFIERS = [
  [/MIT License/, 'MIT'],
  [/Apache Software License/, 'Apache-2.0'],
  [/BSD License/, 'BSD-3-Clause'],
  [/ISC License/, 'ISC'],
  [/Python Software Foundation License/, 'PSF-2.0'],
  [/Mozilla Public License 2\.0/, 'MPL-2.0'],
  [/GNU Affero General Public License/, 'AGPL-3.0'],
  [/GNU Lesser General Public License/, 'LGPL-3.0'],
  [/GNU General Public License/, 'GPL-3.0'],
  [/The Unlicense/, 'Unlicense'],
];

export function normaliseLicence(raw) {
  if (raw == null) return '';
  if (typeof raw === 'object') raw = raw.type ?? raw.name ?? '';
  const s = String(raw).trim();
  return ALIASES[s.toUpperCase()] ?? s;
}

/** SPDX-ish expression check. OR: any side allowed. AND / WITH: every side allowed. */
export function licenceAllowed(expr, allowed) {
  const e = normaliseLicence(expr).replace(/^\(|\)$/g, '').trim();
  if (!e || /^(UNKNOWN|UNLICENSED|SEE LICENSE IN)/i.test(e)) return false;
  if (/\s+OR\s+/i.test(e)) return e.split(/\s+OR\s+/i).some((p) => licenceAllowed(p, allowed));
  if (/\s+AND\s+/i.test(e)) return e.split(/\s+AND\s+/i).every((p) => licenceAllowed(p, allowed));
  const base = e.split(/\s+WITH\s+/i)[0].trim();
  const set = new Set(allowed.map((a) => a.toLowerCase()));
  return set.has(base.toLowerCase()) || set.has(base.replace(/\+$/, '').toLowerCase());
}

/** Evaluate [{ name, version, licence }] against the policy. */
export function evaluateLicences(packages, policy) {
  const exceptions = new Set((policy.exceptions ?? []).map((x) => (typeof x === 'string' ? x : x.name)));
  const violations = packages.filter((p) => !exceptions.has(p.name) && !exceptions.has(`${p.name}@${p.version}`) && !licenceAllowed(p.licence, policy.allowed));
  return { checked: packages.length, violations };
}

/** Python: licence from METADATA fields (License-Expression, License, classifiers). */
export function pythonLicence({ licenseExpression, license, classifiers = [] }) {
  if (licenseExpression) return licenseExpression;
  if (license && license.length < 60 && !/\n/.test(license) && !/^UNKNOWN$/i.test(license)) return normaliseLicence(license);
  for (const c of classifiers) for (const [re, id] of CLASSIFIERS) if (re.test(c)) return id;
  return license ? 'UNKNOWN (long text: read it)' : 'UNKNOWN';
}

/** Node: licences of the packages at the given install paths (from `npm ls --parseable`), or of every node_modules package. */
export function nodePackages(pkgDir, paths = null) {
  const out = new Map();
  const add = (dir) => {
    try {
      const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (!pj.name || pj.private) return;
      const licence = pj.license ?? (Array.isArray(pj.licenses) ? pj.licenses.map(normaliseLicence).join(' OR ') : '');
      out.set(`${pj.name}@${pj.version}`, { name: pj.name, version: pj.version, licence: normaliseLicence(licence) });
    } catch {
      /* not a package */
    }
  };
  if (paths) {
    for (const p of paths) if (path.resolve(p) !== path.resolve(pkgDir)) add(p);
  } else {
    const walk = (nm, depth) => {
      if (depth > 6 || !fs.existsSync(nm)) return;
      for (const e of fs.readdirSync(nm)) {
        if (e.startsWith('.')) continue;
        const d = path.join(nm, e);
        if (e.startsWith('@')) {
          for (const s of fs.readdirSync(d)) {
            add(path.join(d, s));
            walk(path.join(d, s, 'node_modules'), depth + 1);
          }
        } else {
          add(d);
          walk(path.join(d, 'node_modules'), depth + 1);
        }
      }
    };
    walk(path.join(pkgDir, 'node_modules'), 0);
  }
  return [...out.values()];
}

// Printed by `python -c` inside the project's environment.
export const PY_LICENCE_SCRIPT = `
import json, importlib.metadata as m
out = []
for d in m.distributions():
    md = d.metadata
    out.append({"name": md.get("Name"), "version": md.get("Version"), "licenseExpression": md.get("License-Expression"), "license": md.get("License"), "classifiers": [c for c in (md.get_all("Classifier") or []) if c.startswith("License")]})
print(json.dumps(out))
`;
