// Sanity checks on data/timetable.json. Run: node tools/check.mjs
import { readFileSync } from 'node:fs';
const d = JSON.parse(readFileSync(new URL('../data/timetable.json', import.meta.url)));
const errors = [], ids = new Set(d.stops.map((s) => s.id)), used = new Set();
const isDate = (x) => /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x));

// Trips per direction, counted by eye from the PDF header rows.
const EXPECT = {
  V1: [3, 3], V2: [32, 31], KN: [3, 3], HAS: [], N1: [2, 1], T1: [2, 2], T2: [1, 1], T3: [2, 2], H1: [10], H2: [10], H3: [5, 5],
  I1: [1, 1], I2: [4, 4], I3: [3, 5], E1: [3, 3], E2: [3, 3], E3: [3, 3], E4: [3, 3], F1: [4, 4], F2: [4, 4], F3: [4, 4], F4: [4, 4],
  F5: [4, 4], F6: [3, 2], G1: [3, 4], G2: [3, 4], G3: [3, 4], G4: [3, 4], G5: [3, 4], G6: [3, 4], G7: [4, 4], G8: [3, 4], G9: [2, 2],
  L1: [11, 12], R1: [2, 2], R2: [2, 2], O1: [7, 6], GO: [1, 1],
};
for (const l of d.lines) {
  const n = l.routes.map((r) => r.trips.length);
  if (JSON.stringify(n) !== JSON.stringify(EXPECT[l.id])) errors.push(`${l.id}: ${n} trips, expected ${EXPECT[l.id]}`);
  for (const [a, b] of l.dates) if (!isDate(a) || !isDate(b) || a > b) errors.push(`${l.id}: bad dates`);
  for (const r of l.routes) for (const t of r.trips) {
    let prev = -1;
    if (t.calls.length < 2) errors.push(`${r.id}/${t.no}: fewer than two stops`);
    for (const [s, m, mode] of t.calls) {
      used.add(s);
      if (!ids.has(s)) errors.push(`${r.id}/${t.no}: unknown stop ${s}`);
      if (!['', 'a', 'b'].includes(mode)) errors.push(`${r.id}/${t.no}: bad mode`);
      if (m === null) { if (!l.startOnly) errors.push(`${r.id}/${t.no}: missing time`); continue; }
      if (m < prev) errors.push(`${r.id}/${t.no}: time goes backwards at ${s}`);
      if (prev >= 0 && m - prev > 45) errors.push(`${r.id}/${t.no}: ${m - prev} min gap before ${s}`);
      prev = m;
    }
    if (!t.calls.some((c) => c[2] !== 'a') || !t.calls.some((c) => c[2] !== 'b')) errors.push(`${r.id}/${t.no}: nobody can ride`);
    for (const x of t.dates || []) if (!isDate(x[0]) || !isDate(x[1])) errors.push(`${r.id}/${t.no}: bad trip dates`);
  }
}
for (const id of Object.keys(EXPECT)) if (!d.lines.some((l) => l.id === id)) errors.push(`missing line ${id}`);
for (const n of d.notices) {
  if (!n.lines.every((id) => d.lines.some((l) => l.id === id))) errors.push(`notice: unknown line in ${n.lines}`);
  for (const s of [n.skip, ...(n.swap || [])]) if (s && !ids.has(s)) errors.push(`notice: unknown stop ${s}`);
  if (!isDate(n.from) || (n.to && (!isDate(n.to) || n.to < n.from))) errors.push(`notice: bad dates for ${n.lines}`);
  if (!n.text || !n.url?.startsWith('https://')) errors.push(`notice: text or source missing for ${n.lines}`);
}
const inArea = new Set();
for (const a of d.areas) for (const s of a.stops) {
  if (!ids.has(s)) errors.push(`${a.id}: unknown stop ${s}`);
  if (inArea.has(s)) errors.push(`${s}: in two areas`);
  inArea.add(s);
}
for (const s of d.stops) if (!used.has(s.id)) errors.push(`unused stop ${s.id}`);
for (const s of d.stops) if (s.at && !(s.at[0] > 36.45 && s.at[0] < 36.82 && s.at[1] > 137.74 && s.at[1] < 137.95)) errors.push(`${s.id}: location outside the valley`);
console.log(`${d.lines.length} lines, ${d.stops.length} stops (${d.stops.filter((s) => s.at).length} with a location)`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('All checks passed');
