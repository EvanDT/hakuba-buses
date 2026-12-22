// Writes a fingerprint of the site into sw.js. Run after any change: node tools/stamp.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url), sw = readFileSync(new URL('sw.js', root), 'utf8');
const files = [...sw.match(/FILES = \[(.*?)\]/s)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
const h = createHash('sha256');
for (const f of files) h.update(readFileSync(new URL(f, root)));
const v = h.digest('hex').slice(0, 10), next = sw.replace(/VERSION = '[^']*'/, `VERSION = '${v}'`);
if (process.argv.includes('--check')) { if (next !== sw) { console.error('sw.js is out of date: run node tools/stamp.mjs'); process.exit(1); } console.log('stamp ok'); }
else { writeFileSync(new URL('sw.js', root), next); console.log('stamped', v); }
