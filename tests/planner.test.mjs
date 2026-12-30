import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plan, nextService, japanNow, fmt, noticesFor } from '../js/planner.js';
const data = JSON.parse(readFileSync(new URL('../data/timetable.json', import.meta.url)));
const at = (s) => { const [h, m] = s.split(':'); return h * 60 + +m; };
const find = (from, to, date, time, limit = 50) => plan(data, { from, to, date, minutes: at(time), limit });
const has = (r, line, dep, arr) => r.trips.some((t) => t.changes === 0 && t.legs.some((l) => l.line?.id === line && fmt(l.dep) === dep && fmt(l.arr) === arr));
const first = (r) => { const t = r.trips[0], b = t.legs.filter((l) => l.line); return [b.map((l) => l.line.id).join('+'), fmt(t.dep), fmt(t.arr)]; };
const lines = (r) => r.trips.flatMap((t) => t.legs.filter((l) => l.line).map((l) => l.line.id));

test('Gondola to Sakka uses H1', () => assert.deepEqual(first(find('happo-gondola', 'happo-sakka', '2027-01-10', '10:00')), ['H1', '10:11', '10:21']));
test('V2 full service on 23 Dec', () => assert.deepEqual(first(find('tsugaike-gondola', 'happo-nakiyama', '2026-12-23', '7:30')), ['V2', '7:57', '8:25']));
test('V2 circle trips only on 22 Dec', () => assert.deepEqual(first(find('tsugaike-gondola', 'happo-nakiyama', '2026-12-22', '7:30')), ['V2', '8:27', '9:04']));
test('V2 star trips only on 24 Mar', () => {
  assert.ok(has(find('tsugaike-gondola', 'happo-nakiyama', '2027-03-24', '7:00'), 'V2', '9:27', '10:04'));
  assert.ok(!has(find('tsugaike-gondola', 'happo-nakiyama', '2027-03-24', '7:00'), 'V2', '9:57', '10:34'));
});
test('V2 does not run on 27 Mar', () => assert.ok(!lines(find('tsugaike-gondola', 'happo-nakiyama', '2027-03-27', '7:00')).includes('V2')));
test('northbound 27-1 ends at Iwatake in main season', () => {
  assert.ok(!has(find('happo-bus-terminal', 'tsugaike-gondola', '2027-01-10', '16:30'), 'V2', '16:48', '17:11'));
  assert.ok(has(find('happo-bus-terminal', 'tsugaike-gondola', '2026-12-22', '16:30'), 'V2', '16:48', '17:11'));
});
test('last night bus to Tsugaike, and none after 21 Feb', () => {
  assert.deepEqual(first(find('happo-bus-terminal', 'tsugaike-gondola', '2027-01-10', '21:00')), ['KN', '21:30', '21:44']);
  assert.equal(find('happo-bus-terminal', 'tsugaike-gondola', '2027-02-22', '21:00').trips.length, 0);
});
test('T3 Tsugaike to Sakka', () => assert.ok(has(find('tsugaike-gondola', 'happo-sakka', '2027-01-10', '14:30'), 'T3', '14:50', '15:45')));
test('T2 leaves Tsugaike Gondola at 15:05', () => assert.ok(has(find('tsugaike-gondola', 'happo-gondola', '2027-01-10', '14:30'), 'T2', '15:05', '15:35')));
test('board-only and drop-off-only stops are respected everywhere', () => {
  for (const [f, t] of [['happo-sakka', 'happo-bus-terminal'], ['misorano-rotary', 'happo-bus-terminal'], ['happo-bus-terminal', 'echoland-main-street'], ['mount', 'happo-gondola'], ['happo-gondola', 'mount']])
    for (const tr of find(f, t, '2027-01-10', '0:00').trips) for (const l of tr.legs) if (l.line && l.calls.length) {
      assert.notEqual(l.calls[0][2], 'a'); assert.notEqual(l.calls.at(-1)[2], 'b');
    }
});
test('connections leave at least 5 minutes and never go back in time', () => {
  let n = 0;
  for (const f of ['tsugaike-gondola', 'cortina', 'happo-sakka', 'echoland-spicy']) for (const t of ['goryu-escal-plaza', 'happo-sakka', 'hakuba47', 'jigatake']) {
    if (f === t) continue;
    for (const tr of find(f, t, '2027-01-10', '0:00').trips) if (tr.changes) {
      const b = tr.legs.filter((l) => l.line); n++;
      assert.ok(b[1].dep - b[0].arr >= 5, `${f} ${t}`);
    }
  }
  assert.ok(n > 0);
});
test('changes involving a free shuttle are flagged', () => {
  for (const t of find('tsugaike-gondola', 'happo-sakka', '2027-01-10', '0:00').trips)
    assert.equal(t.breaksRule, t.changes > 0 && t.legs.some((l) => l.line?.kind === 'free'));
});
test('start-only lines never invent a time', () => {
  const g = find('jr-kamishiro-station', 'goryu-escal-plaza', '2027-01-10', '7:00').trips;
  assert.equal(g.length, 3); assert.ok(g.every((t) => t.approx && t.dep === null && t.arr === null));
});
test('apres-ski shuttle shows as a frequency', () => {
  assert.equal(find('happo-bus-terminal', 'echoland-spicy', '2027-01-10', '20:00').frequency.length, 1);
  assert.equal(find('happo-bus-terminal', 'echoland-spicy', '2027-01-10', '23:30').frequency.length, 0);
});
test('last trip and next day', () => {
  assert.equal(fmt(find('happo-gondola', 'happo-sakka', '2027-01-10', '9:00').last.dep), '16:41');
  const n = nextService(data, 'happo-gondola', 'happo-sakka', '2027-01-10');
  assert.equal(n.date, '2027-01-11'); assert.equal(fmt(n.trip.dep), '8:11');
});
test('Japan time wherever the phone is', () => assert.deepEqual(japanNow(new Date('2026-12-22T21:05:00Z')), { date: '2026-12-23', minutes: 365 }));
test('every pair of stops plans without error, quickly', () => {
  const t0 = performance.now(); let n = 0;
  for (const a of data.stops) for (const b of data.stops.filter((_, i) => i % 7 === 0)) { plan(data, { from: a.id, to: b.id, date: '2027-01-10', minutes: 480 }); n++; }
  const per = (performance.now() - t0) / n; console.log(`${per.toFixed(1)} ms per plan`); assert.ok(per < 60);
});

// ---- Areas ----
const DAY = '2027-01-10';
test('area search names a real boarding and arrival stop, one result per bus', () => {
  const r = find('area:happo', 'area:tsugaike', DAY, '0:00', 999), seen = new Set();
  const areas = Object.fromEntries(data.areas.map((a) => [a.id, a.stops]));
  assert.ok(r.trips.length > 10);
  for (const t of r.trips) {
    assert.ok(areas['area:happo'].includes(t.legs[0].from) && areas['area:tsugaike'].includes(t.legs.at(-1).to));
    const key = t.legs.filter((l) => l.line).map((l) => `${l.route.id}/${l.trip.no}`).join('+');
    assert.ok(!seen.has(key), key); seen.add(key);
  }
});
test('every direct bus between member stops is in the area result', () => {
  for (const [f, g] of [['happo', 'tsugaike'], ['wadano', 'tsugaike'], ['echoland', 'happo'], ['goryu', 'misorano'], ['tsugaike', 'wadano']]) {
    const F = data.areas.find((a) => a.id === `area:${f}`), T = data.areas.find((a) => a.id === `area:${g}`);
    const ids = (r) => r.trips.filter((t) => !t.changes).map((t) => t.legs.find((l) => l.line)).map((l) => `${l.route.id}/${l.trip.no}`);
    const area = new Set(ids(find(F.id, T.id, DAY, '0:00', 999)));
    for (const a of F.stops) for (const b of T.stops) for (const x of ids(find(a, b, DAY, '0:00', 999))) assert.ok(area.has(x), `${a} ${b} ${x}`);
  }
});
test('T2 from the Happo area boards last at the terminal and lists the gondola', () => {
  const t = find('area:happo', 'area:tsugaike', DAY, '0:00', 999).trips.find((x) => !x.changes && x.legs[0].line?.id === 'T2');
  assert.deepEqual([t.legs[0].from, fmt(t.dep), t.legs[0].to, fmt(t.arr)], ['happo-bus-terminal', '9:10', 'tsugaike-gondola', '9:30']);
  assert.deepEqual(t.boards.map(([s, m]) => [s, fmt(m)]), [['happo-gondola', '9:00']]);
  assert.deepEqual(t.alights.map(([s, m]) => [s, fmt(m)]), [['kanenonaruoka', '9:35']]);
});
test('a stop inside the chosen area is reported as overlapping', () => assert.ok(find('area:happo', 'happo-gondola', DAY, '9:00').overlap));
test('area results respect board-only and drop-off-only stops', () => {
  for (const a of data.areas) for (const b of data.areas) if (a !== b) for (const t of find(a.id, b.id, DAY, '0:00', 999).trips) {
    const l = t.legs.filter((x) => x.line);
    for (const x of l) { assert.notEqual(x.calls[0][2], 'a'); assert.notEqual(x.calls.at(-1)[2], 'b'); }
    for (const [s, m] of t.boards) assert.ok(l[0].trip.calls.some((c) => c[0] === s && c[1] === m && c[2] !== 'a'));
    for (const [s, m] of t.alights) assert.ok(l.at(-1).trip.calls.some((c) => c[0] === s && c[1] === m && c[2] !== 'b'));
  }
});

// ---- Direct only, free only ----
const some = (from, to, only) => plan(data, { from, to, date: DAY, limit: 999, only });
const PAIRS = [['happo-bus-terminal', 'tsugaike-gondola'], ['area:happo', 'high-village-hakuba'], ['area:echoland', 'area:happo'], ['happo-bus-terminal', 'cortina'], ['hakuba-tokyu-hotel', 'iwatake'], ['happo-bus-terminal', 'echoland-spicy']];
test('direct only gives exactly the trips without a change', () => {
  for (const [a, b] of PAIRS) assert.deepEqual(some(a, b, { direct: true }).trips, some(a, b).trips.filter((t) => !t.changes), `${a} ${b}`);
  assert.ok(some('area:echoland', 'area:happo').trips.some((t) => t.changes) || some('hakuba-tokyu-hotel', 'iwatake').trips.some((t) => t.changes));
});
test('free only never costs anything and keeps every free trip', () => {
  for (const [a, b] of PAIRS) for (const pass of [false, true]) {
    const cost = (t) => (pass ? t.passFare : t.fare), free = some(a, b, { free: true, pass }), at = (t) => `${t.start} ${t.end} ${t.changes}`;
    assert.ok(free.trips.every((t) => cost(t) === 0) && free.frequency.length === 0, `${a} ${b}`);
    const got = new Set(free.trips.map(at));
    for (const t of some(a, b).trips) if (!cost(t)) assert.ok(got.has(at(t)), `${a} ${b} ${at(t)}`);
  }
});
test('free only finds free trips that a quicker paid bus was hiding', () => {
  const all = some('area:happo', 'high-village-hakuba').trips.filter((t) => !t.fare), free = some('area:happo', 'high-village-hakuba', { free: true }).trips;
  assert.ok(free.length > all.length);
});
test('a Valley pass makes V2 count as free, the night bus still costs', () => {
  const ids = (only) => new Set(some('happo-bus-terminal', 'cortina', only).trips.flatMap((t) => t.legs.filter((l) => l.line).map((l) => l.line.id)));
  assert.ok(!ids({ free: true }).has('V2')); assert.ok(ids({ free: true, pass: true }).has('V2')); assert.ok(!ids({ free: true, pass: true }).has('KN'));
});
test('last trip and next day follow the choice', () => {
  assert.equal(some('happo-bus-terminal', 'cortina', { free: true, direct: true }).last, null);
  assert.equal(nextService(data, 'happo-bus-terminal', 'cortina', DAY, { free: true, direct: true }), null);
  assert.equal(nextService(data, 'happo-bus-terminal', 'cortina', DAY, { direct: true }).date, '2027-01-11');
  assert.equal(nextService(data, 'happo-bus-terminal', 'norikura', '2026-12-20', { free: true, direct: true }).date, '2026-12-27');
});

// ---- Temporary notices ----
const day = (f, t, d) => find(f, t, d, '0:00', 999);
test('H3 skips Sakka from 23 to 29 Dec, H1 and H2 still go there', () => {
  for (const d of ['2026-12-23', '2026-12-29']) {
    const uses = (r) => r.trips.some((t) => t.legs.some((l) => l.line?.id === 'H3' && [l.from, l.to].includes('happo-sakka')));
    for (const s of data.stops) if (s.id !== 'happo-sakka') { assert.ok(!uses(day(s.id, 'happo-sakka', d)), s.id); assert.ok(!uses(day('happo-sakka', s.id, d)), s.id); }
    assert.ok(lines(day('happo-bus-terminal', 'happo-sakka', d)).includes('H2'));
    assert.ok(lines(day('happo-gondola', 'happo-sakka', d)).includes('H1'));
  }
  assert.ok(lines(day('happo-bus-terminal', 'happo-nakiyama', DAY)).includes('H3'));
});
test('H3 serves Sakka again from 30 Dec, with no warning', () => {
  for (const d of ['2026-12-30', DAY]) {
    for (const [dep, arr] of [['8:20', '8:53'], ['9:10', '9:43'], ['10:00', '10:33'], ['10:50', '11:23'], ['13:34', '14:07']]) assert.ok(has(day('hotel-oak-forest', 'happo-sakka', d), 'H3', dep, arr), dep);
    for (const [dep, arr] of [['13:00', '13:24'], ['14:15', '14:39'], ['15:05', '15:29'], ['15:55', '16:19'], ['16:45', '17:09']]) assert.ok(has(day('happo-sakka', 'la-vigne-hakuba-north-parking', d), 'H3', dep, arr), dep);
    for (const id of ['H3', 'N1']) assert.equal(noticesFor(data, data.lines.find((l) => l.id === id), d).length, 0, id);
  }
});
test('N1 starts on 27 Dec', () => {
  assert.ok(!lines(day('happo-bus-terminal', 'norikura', '2026-12-26')).includes('N1'));
  assert.ok(lines(day('happo-bus-terminal', 'norikura', '2026-12-27')).includes('N1'));
});
test('E1 stops at the Gondola until 29 Dec, then at Nakiyama', () => {
  const e1 = (stop, d) => lines(day('snowlines-lodge', stop, d)).includes('E1') && day('snowlines-lodge', stop, d).trips.some((t) => !t.changes && !t.walk && t.legs[0].line.id === 'E1');
  assert.deepEqual([e1('happo-gondola', '2026-12-29'), e1('happo-nakiyama', '2026-12-29')], [true, false]);
  assert.deepEqual([e1('happo-gondola', '2026-12-30'), e1('happo-nakiyama', '2026-12-30')], [false, true]);
});
test('R1, R2 and O1 start on 24 Dec', () => {
  for (const [f, t, l] of [['misorano-rotary', 'sanosaka', 'R1'], ['hakuba-highland-hotel', 'sanosaka', 'R2'], ['jr-shinano-omachi-station', 'jigatake', 'O1']]) {
    assert.ok(!lines(day(f, t, '2026-12-23')).includes(l), l); assert.ok(lines(day(f, t, '2026-12-24')).includes(l), l);
  }
});
