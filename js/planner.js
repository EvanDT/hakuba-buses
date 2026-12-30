// Trip search. No page code here, so it can be tested on its own.
export const MIN_CHANGE = 5; // minutes
const MAX_WAIT = 90; // longest wait offered at a change
const UNKNOWN = 30; // sort allowance when no arrival time is published

export const fmt = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

export function japanNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const within = (ranges, date) => ranges.some(([a, b]) => date >= a && date <= b);
export const lineRuns = (line, date) => within(line.dates, date);
export const tripRuns = (line, trip, date) => lineRuns(line, date) && (!trip.dates || within(trip.dates, date));

/** What one ride costs. A Hakuba Valley pass covers the Valley Shuttle only. */
const fareOf = (line, pass) => (pass && line.kind === 'valley' ? 0 : line.fare || 0);

/** Temporary changes in force for a line on a date. */
export const noticesFor = (data, line, date) => (data.notices ?? []).filter((n) => n.lines.includes(line.id) && date >= n.from && (!n.to || date <= n.to));

/** A trip's stops on a date, with any temporary changes applied. */
export function callsOn(data, line, trip, date) {
  let calls = trip.calls;
  for (const n of noticesFor(data, line, date)) {
    if (n.skip) calls = calls.filter((c) => c[0] !== n.skip);
    if (n.swap) calls = calls.map((c) => (c[0] === n.swap[0] ? [n.swap[1], c[1], c[2], 'approximate time'] : c));
  }
  return calls;
}

/** Every single-bus ride on a date from any of `from` (Map stop -> walk minutes), to any stop. */
function rides(data, date, from) {
  const out = [];
  for (const line of data.lines) {
    if (!lineRuns(line, date)) continue;
    if (line.frequency) {
      const { stops, from: a, to: b, every } = line.frequency;
      stops.forEach((s, i) => {
        if (from.has(s)) out.push({ line, from: s, to: stops[1 - i], frequency: { a, b, every }, calls: [] });
      });
      continue;
    }
    for (const route of line.routes) for (const trip of route.trips) {
      if (!tripRuns(line, trip, date)) continue;
      const stops = callsOn(data, line, trip, date);
      const base = trip.calls.find((c) => c[1] !== null)[1];
      stops.forEach((c, i) => {
        if (!from.has(c[0]) || c[2] === 'a') return;
        const seen = new Set([c[0]]);
        for (let j = i + 1; j < stops.length; j++) {
          const e = stops[j];
          if (e[0] === c[0]) break; // back at the start of a loop
          if (e[2] === 'b' || seen.has(e[0])) continue;
          seen.add(e[0]);
          out.push({ line, route, trip, from: c[0], to: e[0], dep: c[1], arr: e[1], base, calls: stops.slice(i, j + 1), all: stops });
        }
      });
    }
  }
  return out;
}

const areaOf = (data, id) => data.areas?.find((a) => a.id === id);
/** The stops an id stands for: every stop of an area, or just the stop itself. */
export const members = (data, id) => areaOf(data, id)?.stops ?? [id];

function near(data, stop) {
  const area = areaOf(data, stop);
  if (area) return new Map(area.stops.map((s) => [s, 0]));
  const m = new Map([[stop, 0]]);
  for (const [a, b, w] of data.walks) {
    if (a === stop) m.set(b, w);
    if (b === stop) m.set(a, w);
  }
  return m;
}

const walkLeg = (from, to, minutes) => ({ walk: minutes, from, to });

/** All sensible trips for a whole day, sorted by departure. `direct` leaves out trips with a change. */
function dayTrips(data, from, to, date, direct) {
  const A = near(data, from), B = near(data, to);
  const first = rides(data, date, A).filter((r) => !(B.has(r.from) && A.has(r.to)));
  const trips = [];
  const push = (legs) => {
    const bus = legs.filter((l) => l.line), a = bus[0], z = bus[bus.length - 1];
    const w0 = A.get(a.from), w1 = B.get(z.to);
    const all = [...(w0 ? [walkLeg(from, a.from, w0)] : []), ...legs, ...(w1 ? [walkLeg(z.to, to, w1)] : [])];
    const dep = a.dep === null ? null : a.dep - w0;
    const arr = z.arr === null ? null : z.arr + w1;
    trips.push({
      legs: all, dep, arr, start: dep ?? a.base,
      end: arr ?? (z.dep ?? z.base) + UNKNOWN, approx: dep === null || arr === null,
      changes: bus.length - 1, walk: all.reduce((n, l) => n + (l.walk || 0), 0),
      breaksRule: bus.length > 1 && bus.some((l) => l.line.kind === 'free'),
      fare: bus.reduce((n, l) => n + fareOf(l.line, false), 0),
      passFare: bus.reduce((n, l) => n + fareOf(l.line, true), 0),
    });
  };
  const timed = (r) => !r.frequency && r.dep !== null && r.arr !== null;
  for (const r of first) if (!r.frequency && B.has(r.to)) push([r]);

  // one change, timed services only
  const mids = new Map();
  if (!direct) for (const r of first) if (timed(r) && !B.has(r.to) && !A.has(r.to)) {
    if (!mids.has(r.to)) mids.set(r.to, []);
    mids.get(r.to).push(r);
  }
  for (const [mid, arrivals] of mids) {
    const M = near(data, mid);
    const second = rides(data, date, M).filter((r) => timed(r) && B.has(r.to) && !A.has(r.from));
    for (const a of arrivals) for (const b of second) {
      const w = M.get(b.from), gap = b.dep - a.arr - w;
      if (gap < MIN_CHANGE || gap > MAX_WAIT || (a.trip === b.trip)) continue;
      push([a, ...(w ? [walkLeg(mid, b.from, w)] : []), b]);
    }
  }
  if (!areaOf(data, from) && !areaOf(data, to)) return prune(trips);
  // Areas: one result per bus. Direct buses are never pruned, because each may suit a different corner of the area.
  const one = onePerBus(trips);
  const kept = new Set(prune([...one]));
  const out = one.filter((t) => !t.changes || kept.has(t));
  for (const t of out) others(t, areaOf(data, from) && A, areaOf(data, to) && B);
  return out;
}

/** The same bus often calls at several stops of an area: keep the latest boarding and earliest arrival. */
function onePerBus(trips) {
  const best = new Map();
  const size = (t) => t.legs.reduce((n, l) => n + (l.calls?.length || 0), 0);
  const order = (a, b) => (a.dep === null) - (b.dep === null) || (a.arr === null) - (b.arr === null) || b.start - a.start || a.end - b.end || a.walk - b.walk || size(a) - size(b);
  for (const t of trips) {
    const key = t.legs.filter((l) => l.line).map((l) => `${l.route.id}/${l.trip.no}`).join('+');
    if (!best.has(key) || order(t, best.get(key)) < 0) best.set(key, t);
  }
  return [...best.values()];
}

/** Lists the other stops of the area where this bus can be boarded (before) or left (after). */
function others(t, A, B) {
  const bus = t.legs.filter((l) => l.line), a = bus[0], z = bus[bus.length - 1];
  const pick = (calls, set, not, skip) => calls.filter((c, i) => set.has(c[0]) && c[2] !== not && c[0] !== skip && calls.findIndex((x) => x[0] === c[0] && x[2] !== not) === i).map((c) => [c[0], c[1]]);
  if (A) t.boards = pick(a.all.slice(0, a.all.indexOf(a.calls[0])), A, 'a', a.from);
  if (B) t.alights = pick(z.all.slice(z.all.indexOf(z.calls[z.calls.length - 1]) + 1), B, 'b', z.to);
}

/** Drop trips beaten by one that leaves no earlier, arrives no later and is no more trouble. */
function prune(trips) {
  const cost = (t) => t.changes * 100 + (t.breaksRule ? 50 : 0) + t.walk;
  const sorted = trips.sort((a, b) => a.start - b.start || a.end - b.end || cost(a) - cost(b));
  return sorted.filter((t, i) => !sorted.some((o, k) => k !== i && !o.approx && !t.approx &&
    o.start >= t.start && o.end <= t.end && cost(o) <= cost(t) &&
    (o.start > t.start || o.end < t.end || cost(o) < cost(t) || k < i)));
}

/** The operator-approved options come first; rule-breaking changes only if they are clearly quicker. */
function drop(trips) {
  return trips.filter((t) => !t.breaksRule || !trips.some((o) => !o.breaksRule && !o.approx && o.start >= t.start && o.end <= t.end + 10));
}

/** `only` can hold: direct (no changes), free (nothing to pay) and pass (the rider has a Hakuba Valley pass). */
export function plan(data, { from, to, date, minutes = 0, limit = 6, only = {} }) {
  if (!from || !to || from === to) return { trips: [], last: null, frequency: [], walk: null };
  const ends = new Set(members(data, from));
  if (members(data, to).some((s) => ends.has(s))) return { trips: [], last: null, frequency: [], walk: null, overlap: true };
  // Paid lines go before the search, not after it: a quicker paid bus would otherwise hide a free one.
  if (only.free) data = { ...data, lines: data.lines.filter((l) => !fareOf(l, only.pass)) };
  const all = drop(dayTrips(data, from, to, date, only.direct));
  const trips = all.filter((t) => t.start >= minutes).sort((a, b) => a.end - b.end || a.changes - b.changes || b.start - a.start);
  const A = near(data, from), B = near(data, to);
  const frequency = rides(data, date, A).filter((r) => r.frequency && B.has(r.to) && minutes <= r.frequency.b);
  const best = all.filter((t) => !t.approx);
  const last = best.length ? best.reduce((x, y) => (y.start > x.start ? y : x)) : null;
  return { trips: trips.slice(0, limit), more: Math.max(0, trips.length - limit), last, frequency, walk: A.get(to) ?? null };
}

/** First day from `date` onward with any service between the two stops. */
export function nextService(data, from, to, date, only = {}, days = 120) {
  // Service only appears on the next day, or on a day when a line, trip or temporary change starts or ends.
  const starts = new Set([...data.lines.flatMap((l) => [...l.dates, ...l.routes.flatMap((r) => r.trips.flatMap((t) => t.dates ?? []))].map((x) => x[0])),
    ...(data.notices ?? []).flatMap((n) => [n.from, n.to && addDays(n.to, 1)])]);
  for (let i = 1; i <= days; i++) {
    const d = addDays(date, i);
    if (i > 1 && !starts.has(d)) continue;
    const r = plan(data, { from, to, date: d, limit: 1, only });
    if (r.trips.length || r.frequency.length) {
      const firstTrip = plan(data, { from, to, date: d, limit: 99, only }).trips.sort((a, b) => a.start - b.start)[0];
      return { date: d, trip: firstTrip || null };
    }
  }
  return null;
}

export function distance([a, b], [c, d]) {
  const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r;
  return Math.hypot(x, y) * 6371000;
}
