import { plan, nextService, japanNow, addDays, distance, fmt, lineRuns, tripRuns, callsOn, noticesFor, members } from './planner.js';

const $ = (s) => document.querySelector(s);
const view = $('#view'), picker = $('#picker'), toast = $('#toast');

/** Build an element. Text is always inserted as text, never as HTML. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'c') e.style.setProperty('--c', v);
    else if (k === 'value' || k === 'checked' || k === 'open') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
function icon(d) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p);
  return s;
}
const SWAP = 'M8 4v15M8 19l-4-4M8 19l4-4M16 20V5M16 5l-4 4M16 5l4 4', STAR = 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.500 9.700l5.900-.8z', BACK = 'M15 5l-7 7 7 7';

// Saved on this phone only.
const KEY = 'hakuba-buses';
const saved = { favs: [], recent: [], pass: false, direct: false, free: false, from: null, to: null };
try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* private mode or damaged data: start fresh */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage unavailable */ } };

let data, byId, position = null;
const state = { now: true, date: null, minutes: null, open: new Set(), more: false };

const name = (id) => byId.get(id)?.en ?? id;
const yen = (n) => `¥${n.toLocaleString('en')}`;
const badge = (l) => h('span', { class: 'badge', c: l.color }, l.id);
const clock = () => (state.now ? japanNow() : { date: state.date, minutes: state.minutes });
const dateLabel = (d, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
function span(m) { return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; }

const noticeNote = (n) => h('p', { class: 'note' }, `${n.text} `, h('a', { href: n.url, target: '_blank', rel: 'noopener' }, 'Source'));

/* ---------- Plan ---------- */
function setEnds(from, to) { saved.from = from; saved.to = to; state.more = false; state.open.clear(); save(); render(); }

const only = () => ({ direct: saved.direct, free: saved.free, pass: saved.pass });
/** "free ", "direct ", "free direct " or "", to go in front of "bus" or "trip". */
const kind = () => `${saved.free ? 'free ' : ''}${saved.direct ? 'direct ' : ''}`;
function setOnly(change, focus) {
  Object.assign(saved, change); state.more = false; save(); render();
  view.querySelector(`[data-key=${focus}]`)?.focus({ preventScroll: true });
}

function planView() {
  const { date, minutes } = clock();
  const end = (label, key) => h('button', { class: 'end', type: 'button', 'data-key': key, onclick: () => openPicker(key) },
    h('i', {}, label), h('b', { class: saved[key] ? null : 'none' }, saved[key] ? name(saved[key]) : 'Choose a stop or area'));
  const toggle = (key, label) => h('button', { type: 'button', 'data-key': key, 'aria-pressed': String(saved[key]), onclick: () => setOnly({ [key]: !saved[key] }, key) }, label);
  const choose = (d, m) => { state.now = false; state.date = d; state.minutes = m; state.more = false; render(); };
  const top = h('header', { class: 'top' },
    h('h1', {}, 'Hakuba Buses', h('small', {}, `Winter ${data.season}`)),
    h('div', { class: 'ends' }, end('From', 'from'), end('To', 'to'),
      h('button', { class: 'swap', type: 'button', 'aria-label': 'Swap from and to', onclick: () => setEnds(saved.to, saved.from) }, icon(SWAP))),
    h('div', { class: 'when' },
      h('button', { type: 'button', 'aria-pressed': String(state.now), onclick: () => { state.now = true; state.more = false; render(); } }, 'Now'),
      h('input', { type: 'time', 'aria-label': 'Leave at', value: fmt(minutes).padStart(5, '0'), onchange: (e) => { if (e.target.value) { const [a, b] = e.target.value.split(':'); choose(date, +a * 60 + +b); } } }),
      h('input', { type: 'date', 'aria-label': 'Date', value: date, onchange: (e) => { if (e.target.value) choose(e.target.value, minutes); } })),
    h('div', { class: 'when only', role: 'group', 'aria-label': 'Show only' }, toggle('direct', 'Direct only'), toggle('free', 'Free only')));
  const favs = saved.favs.length ? h('div', { class: 'chips', 'aria-label': 'Saved trips' }, saved.favs.map((f) =>
    h('button', { class: 'chip', type: 'button', 'aria-pressed': String(f.from === saved.from && f.to === saved.to), onclick: () => setEnds(f.from, f.to) }, `${name(f.from)} → ${name(f.to)}`))) : null;
  return [top, h('div', { class: 'body' }, favs, results(date, minutes), foot())];
}

function results(date, minutes) {
  const { from, to } = saved;
  if (!from || !to) return h('div', { class: 'empty' }, h('h2', {}, 'Where to?'), h('p', {}, 'Choose two stops or areas to see the next buses.'));
  if (from === to) return h('div', { class: 'empty' }, h('h2', {}, 'Same stop'), h('p', {}, 'Choose a different destination.'));
  const r = plan(data, { from, to, date, minutes, limit: state.more ? 99 : 5, only: only() });
  const isFav = saved.favs.some((f) => f.from === from && f.to === to);
  const today = japanNow().date === date;
  const bar = h('div', { class: 'bar' },
    h('h2', {}, state.now ? 'Next buses' : `After ${fmt(minutes)}, ${today ? 'today' : dateLabel(date)}`),
    h('button', { class: 'star', type: 'button', 'aria-pressed': String(isFav), onclick: () => {
      saved.favs = isFav ? saved.favs.filter((f) => !(f.from === from && f.to === to)) : [{ from, to }, ...saved.favs];
      save(); render();
    } }, icon(STAR), isFav ? 'Saved' : 'Save trip'));
  const walk = r.walk ? h('p', { class: 'lastbus' }, h('span', {}, 'On foot'), h('b', {}, `about ${r.walk} min`)) : null;
  const freq = r.frequency.map((f) => h('div', { class: 'trip' }, h('div', { class: 'legs' }, h('div', { class: 'leg' },
    h('h3', {}, badge(f.line), f.line.name), h('p', { class: 'walk' }, `About every ${f.frequency.every} min, ${fmt(f.frequency.a)} to ${fmt(f.frequency.b)}. No fixed times. ${yen(f.line.fare)}.`)))));
  if (r.overlap) return h('div', { class: 'empty' }, h('h2', {}, 'Already in that area'), h('p', {}, `Choose an exact stop at both ends to travel within the ${name(from.startsWith('area:') ? from : to)}.`));
  const ends = [...members(data, from), ...members(data, to)];
  const left = data.notices.filter((n) => n.skip && ends.includes(n.skip) && date >= n.from && (!n.to || date <= n.to))
    .map((n) => h('p', { class: 'foot' }, `${n.lines.join(', ')} is left out for ${name(n.skip)} for now. `, h('a', { href: `#line/${n.lines[0]}` }, 'Why?')));
  // With a pass the Valley Shuttle is free, so say why it is missing if the app does not know about one.
  if (saved.free && !saved.pass && plan(data, { from, to, date, minutes, limit: 99, only: { direct: saved.direct } }).trips.some((t) => t.legs.some((l) => l.line?.kind === 'valley')))
    left.push(h('p', { class: 'foot' }, 'V1 and V2 are left out because they cost money. ', h('a', { href: '#info' }, 'Have a Valley pass?')));
  if (!r.trips.length) {
    const none = [bar, left, walk, freq];
    if (!r.frequency.length) none.push(noMore(from, to, date, r));
    return none;
  }
  const last = r.last && r.last.start >= minutes ? h('p', { class: 'lastbus' }, h('span', {}, `Last ${kind()}trip of the day`), h('b', {}, `${fmt(r.last.dep)} → ${fmt(r.last.arr)}`)) : null;
  return [bar, left, walk, freq, r.trips.map((t) => tripCard(t, date, minutes)),
    r.more ? h('button', { class: 'chip', type: 'button', onclick: () => { state.more = true; render(); } }, `Show ${r.more} more`) : null, last && h('div', { class: 'lastwrap' }, last)];
}

function noMore(from, to, date, r) {
  const n = nextService(data, from, to, date, only());
  const none = `No ${kind()}buses on this day`, text = r.last ? `No more ${kind()}buses today` : none;
  const all = kind() ? h('button', { class: 'btn', type: 'button', onclick: () => setOnly({ direct: false, free: false }, 'direct') }, 'Show all buses') : null;
  if (!n && all) return h('div', { class: 'empty' }, h('h2', {}, 'No route found'), h('p', {}, `No ${kind()}bus links these stops.`), all);
  if (!n) return h('div', { class: 'empty' }, h('h2', {}, 'No route found'), h('p', {}, 'No bus links these stops with one change or fewer. Try a nearby stop, or change at Happo Bus Terminal.'));
  const go = () => { state.now = false; state.date = n.date; state.minutes = n.trip ? Math.max(0, n.trip.start - 5) : 960; render(); };
  return h('div', { class: 'empty' }, h('h2', {}, state.now || r.last ? text : none),
    h('p', {}, `Next: ${n.date === addDays(japanNow().date, 1) ? 'tomorrow' : dateLabel(n.date)}${n.trip ? ` at ${fmt(n.trip.start)}` : ''}.`),
    h('button', { class: 'btn', type: 'button', onclick: go }, 'Show that day'), all && [' ', all]);
}

function tripCard(t, date, minutes) {
  const now = japanNow(), wait = now.date === date ? t.start - now.minutes : null;
  const key = t.legs.map((l) => (l.line ? `${l.line.id}${l.trip.no}${l.from}` : '')).join();
  const buses = t.legs.filter((l) => l.line), a = buses[0], z = buses[buses.length - 1];
  const until = wait === null || wait < 0 ? null : h('em', { class: wait <= 10 ? 'soon' : null }, wait === 0 ? 'now' : `in ${span(wait)}`);
  const times = t.dep === null
    ? h('div', { class: 'times' }, h('div', { class: 'txt' }, `Bus sets off at ${fmt(a.base)}, reaches this stop later`), until)
    : h('div', { class: 'times' }, fmt(t.dep), h('span', {}, '→'), t.arr === null ? h('div', { class: 'txt' }, 'arrival not published') : fmt(t.arr), until);
  const fare = saved.pass ? t.passFare : t.fare;
  const w0 = t.legs[0].walk, w1 = t.legs[t.legs.length - 1].walk;
  const via = h('div', { class: 'via' }, buses.map((l, i) => [i ? '›' : null, badge(l.line)]),
    t.changes ? h('span', {}, `change at ${name(z.from)}`) : h('span', {}, 'direct'),
    w0 ? h('span', {}, `· walk ${w0} min first`) : null, w1 ? h('span', {}, `· then walk ${w1} min`) : null,
    h('span', { class: 'sum' }, [t.approx ? null : span(t.arr - t.dep), fare ? yen(fare) : 'Free'].filter(Boolean).join(' · ')));
  const isArea = (id) => id.startsWith('area:');
  const where = isArea(saved.from) || isArea(saved.to) ? h('p', { class: 'where' }, h('b', {}, name(t.legs[0].from)), ' → ', h('b', {}, name(t.legs[t.legs.length - 1].to))) : null;
  const also = (label, list) => (list?.length ? h('p', { class: 'walk' }, `${label} `, list.map(([s, m]) => (m === null ? name(s) : `${name(s)} ${fmt(m)}`)).join(', '), '.') : null);
  const legs = h('div', { class: 'legs' }, also('You can also board this bus earlier at', t.boards?.filter(([, m]) => m === null || m >= minutes)), also('It then goes on to', t.alights), t.legs.map((l) => (l.line ? legView(l, date) : h('p', { class: 'walk' }, `Walk about ${l.walk} min to ${name(l.to)}`))));
  return h('details', { class: 'trip', open: state.open.has(key), ontoggle: (e) => { e.target.open ? state.open.add(key) : state.open.delete(key); } },
    h('summary', {}, times, where, via), legs);
}

function legView(l, date) {
  return h('div', { class: 'leg' }, h('h3', {}, badge(l.line), l.line.name), noticesFor(data, l.line, date).map(noticeNote),
    h('ul', { class: 'calls', c: l.line.color }, l.calls.map(([s, m, , note]) => h('li', {}, h('time', {}, m === null ? '–' : fmt(m)), h('span', {}, name(s), note ? h('small', {}, note) : null)))),
    l.line.kind === 'free' ? h('p', { class: 'walk' }, 'Free, for travel between the ski resort and where you are staying.') : null,
    h('a', { class: 'tel', href: `tel:${l.line.phone}` }, `Call operator, ${l.line.phone}`));
}

const foot = () => h('p', { class: 'foot' }, `Unofficial. Scheduled times, not live. Snow and traffic cause delays. Checked ${dateLabel(data.checked, { day: 'numeric', month: 'long', year: 'numeric' })}.`);

/* ---------- Stop picker ---------- */
const fold = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\s\-()&]/g, '');
function openPicker(key) {
  const list = h('div', { class: 'picklist' });
  const input = h('input', { type: 'search', placeholder: key === 'from' ? 'From: stop or area' : 'To: stop or area', 'aria-label': 'Search stops', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  const pick = (id) => {
    saved.recent = [id, ...saved.recent.filter((x) => x !== id)].slice(0, 6);
    picker.close();
    key === 'from' ? setEnds(id, saved.to) : setEnds(saved.from, id);
    view.querySelector(`[data-key=${key}]`)?.focus({ preventScroll: true });
  };
  const opt = (s, extra) => h('button', { class: 'opt', type: 'button', onclick: () => pick(s.id) }, h('span', {}, s.en, s.ja ? h('small', { lang: 'ja' }, s.ja) : null), extra ? h('em', {}, extra) : null);
  const placed = data.stops.filter((s) => s.at).length;
  let message = null;
  const draw = () => {
    const q = fold(input.value);
    if (q) {
      const hit = [...data.areas, ...data.stops].filter((s) => fold(s.en).includes(q) || fold(s.ja).includes(q)).sort((a, b) => !!b.stops - !!a.stops || fold(b.en).startsWith(q) - fold(a.en).startsWith(q));
      list.replaceChildren(...(hit.length ? hit.map((s) => opt(s)) : [h('p', { class: 'empty' }, 'No stop with that name.')]));
      return;
    }
    const parts = [];
    if (position) {
      const near = data.stops.filter((s) => s.at).map((s) => [s, distance(position, s.at)]).sort((a, b) => a[1] - b[1]).slice(0, 5);
      if (near.length && near[0][1] < 30000) parts.push(h('h2', {}, 'Nearest, in a straight line'), ...near.map(([s, d]) => opt(s, d < 950 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`)), h('p', { class: 'foot' }, `Only ${placed} of ${data.stops.length} stops have a confirmed location, so a closer one may be missing.`));
      else parts.push(h('p', { class: 'empty' }, 'You are too far from Hakuba for a nearest stop.'));
    } else if (data.stops.some((s) => s.at) && 'geolocation' in navigator) {
      parts.push(h('button', { class: 'near', type: 'button', onclick: (e) => {
        e.target.disabled = true; e.target.textContent = 'Finding you…';
        navigator.geolocation.getCurrentPosition((p) => { position = [p.coords.latitude, p.coords.longitude]; draw(); },
          (err) => { message = err.code === 1 ? 'Location is turned off for this page. You can still search for a stop.' : 'Could not find your location. Try again outside, or search.'; draw(); },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
      } }, 'Find my nearest stop'));
      if (message) parts.push(h('p', { class: 'note' }, message));
    }
    const recent = [...new Set([...saved.recent, ...saved.favs.flatMap((f) => [f.from, f.to])])].filter((x) => byId.has(x)).slice(0, 6);
    if (recent.length) parts.push(h('h2', {}, 'Recent and saved'), ...recent.map((x) => opt(byId.get(x))));
    parts.push(h('h2', {}, 'Areas'), ...data.areas.map((s) => opt(s, `${s.stops.length} stops`)), h('h2', {}, 'All stops'), ...data.stops.map((s) => opt(s)));
    list.replaceChildren(...parts);
  };
  input.addEventListener('input', () => { draw(); list.scrollTop = 0; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value) list.querySelector('.opt')?.click(); });
  picker.replaceChildren(h('div', { class: 'pick' }, h('div', { class: 'pickhead' }, input, h('button', { type: 'button', onclick: () => picker.close() }, 'Cancel')), list));
  draw();
  picker.showModal();
}

/* ---------- Timetables ---------- */
const GROUPS = [['Valley shuttle', ['V2', 'V1']], ['Evening', ['KN', 'HAS']], ['Happo-One', ['H1', 'H2', 'H3']], ['Tsugaike and Norikura', ['T1', 'T2', 'T3', 'N1']],
  ['Iwatake', ['I1', 'I2', 'I3', 'E1', 'E2', 'E3', 'E4']], ['Hakuba47 and Goryu', ['L1', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9']],
  ['Sanosaka, Kashimayari, Omachi', ['R1', 'R2', 'O1', 'GO']]];
const table = { route: 0, date: null };

function linesView() {
  return [h('header', { class: 'head' }, h('h1', {}, 'Timetables')), h('div', { class: 'body' }, GROUPS.map(([g, ids]) => [h('h2', { class: 'group' }, g),
    h('div', { class: 'lines' }, ids.map((id) => { const l = data.lines.find((x) => x.id === id); return h('a', { href: `#line/${id}` }, badge(l), h('span', {}, l.name, h('small', {}, `${dateLabel(l.dates[0][0], { day: 'numeric', month: 'short' })} to ${dateLabel(l.dates[0][1], { day: 'numeric', month: 'short' })}${l.fare ? `, ${yen(l.fare)}` : ', free'}`))); }))]), foot())];
}

/** One row per stop, repeated when a loop passes it twice. */
function rowsFor(trips) {
  const keyed = trips.map((t) => { const n = {}; return t.calls.map((c) => [`${c[0]}#${(n[c[0]] = (n[c[0]] || 0) + 1)}`, c]); });
  const order = [];
  for (const k of [...keyed].sort((a, b) => b.length - a.length)) k.forEach(([id], i) => { if (!order.includes(id)) order.splice(i ? order.indexOf(k[i - 1][0]) + 1 : 0, 0, id); });
  return { order, cells: keyed.map((k) => new Map(k)) };
}

function lineView(id) {
  const l = data.lines.find((x) => x.id === id);
  if (!l) return linesView();
  const now = japanNow(), date = table.date ?? now.date;
  const head = h('header', { class: 'head' }, h('a', { class: 'back', href: '#lines' }, icon(BACK), 'All lines'), h('div', { class: 'titled' }, badge(l), h('h1', {}, l.name)),
    h('p', {}, l.kind === 'valley' ? `${yen(l.fare)}, children ${yen(l.child)}. Free with a Hakuba Valley all-mountain pass. No cash on board.` : l.fare ? `${yen(l.fare)}${l.child !== l.fare ? `, children ${yen(l.child)}` : ''}.` : 'Free, for travel between the ski resort and where you are staying. No transfers.'));
  const bar = h('label', { class: 'datebar' }, 'Date', h('input', { type: 'date', value: date, onchange: (e) => { table.date = e.target.value || null; render(); } }));
  const body = h('div', { class: 'body' }, bar);
  const call = h('p', { class: 'foot' }, h('a', { href: `tel:${l.phone}` }, `Operator: ${l.phone}`));
  if (l.frequency) { body.append(h('p', { class: 'panel' }, lineRuns(l, date) ? `Runs between ${l.frequency.stops.map(name).join(' and ')} about every ${l.frequency.every} minutes, ${fmt(l.frequency.from)} to ${fmt(l.frequency.to)}. There are no fixed times.` : 'Not running on this date.'), call, foot()); return [head, body]; }
  body.append(...noticesFor(data, l, date).map(noticeNote));
  const route = l.routes[table.route] ?? l.routes[0], trips = route.trips.filter((t) => tripRuns(l, t, date)).map((t) => ({ ...t, calls: callsOn(data, l, t, date) }));
  if (l.routes.length > 1) body.append(h('div', { class: 'chips' }, l.routes.map((r, i) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(r === route), onclick: () => { table.route = i; render(); } }, r.dir))));
  if (!trips.length) { body.append(h('p', { class: 'empty' }, `Not running on ${dateLabel(date)}.`), call, foot()); return [head, body]; }
  const { order, cells } = rowsFor(trips), today = date === now.date;
  const lastTime = (t) => Math.max(...t.calls.map((c) => c[1] ?? 0)), next = today ? trips.findIndex((t) => lastTime(t) >= now.minutes) : -1;
  const mark = { a: '●', b: '▲' };
  const modes = trips.some((t) => t.calls.some((c) => c[2])), notes = new Set(trips.flatMap((t) => t.calls.map((c) => c[3]).filter(Boolean)));
  body.append(h('div', { class: 'wrap', tabindex: '0', role: 'region', 'aria-label': `${l.id} ${route.dir}` }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Stop'), trips.map((t, i) => h('th', { scope: 'col', class: i === next ? 'next' : null }, t.no)))),
    h('tbody', {}, order.map((k) => h('tr', {}, h('th', { scope: 'row' }, name(k.split('#')[0])), cells.map((m, i) => {
      const c = m.get(k), cls = i === next ? 'next' : today && c?.[1] < now.minutes ? 'past' : null;
      return h('td', { class: cls }, c ? (c[1] === null ? h('i', {}, 'stops') : fmt(c[1])) : '–', c?.[2] ? h('sup', {}, mark[c[2]]) : null);
    })))))),
  h('p', { class: 'foot' }, [modes && '▲ boarding only. ● getting off only.', l.startOnly && '“stops” means the bus calls there but no time is published.', ...[...notes].filter((n) => n !== 'approximate time')].filter(Boolean).join(' ')), call, foot());
  return [head, body];
}

/* ---------- Info ---------- */
function infoView() {
  const link = (href, t) => h('a', { href, rel: 'noopener', target: '_blank' }, t);
  return [h('header', { class: 'head' }, h('h1', {}, 'Info')), h('div', { class: 'plain' },
    h('section', { class: 'panel' }, h('label', { class: 'toggle' }, 'I have a Hakuba Valley all-mountain pass', h('input', { type: 'checkbox', checked: saved.pass, onchange: (e) => { saved.pass = e.target.checked; save(); } })), h('p', {}, 'Shows V1 and V2 as free, and keeps them when you choose Free only. With a day-based lift pass, a bus-only day still uses up one day.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Unofficial timetable'), h('p', {}, 'Made from the official 2026-27 PDF. Times are scheduled, not live, and can change without notice. Check the official page before relying on a last bus.'), h('p', {}, link(data.source, 'Official shuttle page')), h('p', {}, link(data.pdf, 'Official timetable PDF'))),
    h('section', { class: 'panel' }, h('h2', {}, 'Free resort shuttles'), h('p', {}, 'Lines H, T, I, E, F, G, L, N, R and O are meant for travel between a ski resort and where you are staying. The operators say transfers are not allowed.')),
    h('section', { class: 'panel' }, h('h2', {}, 'Your privacy'), h('p', {}, 'Saved trips and your location stay on this phone. There is no tracking.'),
      h('button', { class: 'btn', type: 'button', onclick: () => { Object.assign(saved, { favs: [], recent: [], pass: false, direct: false, free: false, from: null, to: null }); save(); position = null; render(); say('Saved trips cleared'); } }, 'Clear saved trips')),
    h('section', { class: 'panel' }, h('h2', {}, 'Credits'), h('p', {}, 'Timetable: Hakuba Valley. Walking times are estimates.'), data.stops.some((s) => s.at) ? h('p', {}, 'Stop locations: ', link('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors'), '.') : null))];
}

/* ---------- Shell ---------- */
let shown = null;
function render() {
  const [page, arg] = (location.hash.slice(1) || 'plan').split('/');
  const nodes = page === 'line' ? lineView(arg) : page === 'lines' ? linesView() : page === 'info' ? infoView() : planView();
  const keep = shown === location.hash, y = scrollY, x = keep ? view.querySelector('.wrap')?.scrollLeft : null;
  view.replaceChildren(...nodes.flat(9).filter(Boolean));
  document.querySelectorAll('#tabs a').forEach((a) => { a.hash === `#${page === 'line' ? 'lines' : ['lines', 'info'].includes(page) ? page : 'plan'}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  scrollTo(0, keep ? y : 0);
  const wrap = view.querySelector('.wrap'), next = wrap?.querySelector('thead .next');
  if (wrap && x) wrap.scrollLeft = x; else if (next) wrap.scrollLeft = next.offsetLeft - 150;
  shown = location.hash;
}
function say(text, action) {
  toast.replaceChildren(action ? h('button', { type: 'button', onclick: action }, text) : h('p', {}, text));
  if (!action) setTimeout(() => toast.replaceChildren(), 2500);
}

async function offline() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const had = !!navigator.serviceWorker.controller;
  const offer = (w) => say('Updated timetable, tap to refresh', () => w.postMessage('update'));
  if (reg.waiting && had) offer(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
  let done = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !done) { done = true; location.reload(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
}

try {
  data = await (await fetch('data/timetable.json')).json();
  byId = new Map([...data.areas, ...data.stops].map((s) => [s.id, s]));
  saved.favs = (Array.isArray(saved.favs) ? saved.favs : []).filter((f) => byId.has(f?.from) && byId.has(f?.to));
  saved.recent = Array.isArray(saved.recent) ? saved.recent : [];
  for (const k of ['from', 'to']) if (!byId.has(saved[k])) saved[k] = null;
  addEventListener('hashchange', () => { table.route = 0; render(); view.focus({ preventScroll: true }); });
  render();
  let minute = japanNow().minutes;
  setInterval(() => {
    const m = japanNow().minutes;
    if (m !== minute && !document.hidden && !picker.open && !document.activeElement?.matches('input')) { minute = m; render(); }
  }, 5000);
  offline().catch(() => {});
} catch (e) {
  console.error(e);
  view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load the timetable'), h('p', {}, 'Check your connection and open the page again.')));
}
