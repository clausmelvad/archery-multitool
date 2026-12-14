import { h, num, fmt, mean, field, select, fmtDate, todayISO, debounce, confirmDelete, toast } from '../ui.js';
import { store } from '../store.js';

const COL = 'distanceLog'; // entries
const SES = 'distanceSessions';
const SIZES = ['Small', 'Medium', 'Large', 'Extra large'];
const BANDS = [[0, 10, '0–10 m'], [10, 20, '10–20 m'], [20, 30, '20–30 m'], [30, Infinity, '30 m +']];
const MEASURES = [
  ['dist', 'Distance', 'm', 1],
  ['height', 'Target height', 'cm', 0],
  ['angle', 'Angle', '°', 0],
];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19h18M5 19l4-9 3 5 3-8 4 12"/><path d="M3 5h5M3 5l1.5-1.5M3 5l1.5 1.5M8 5L6.5 3.5M8 5 6.5 6.5"/></svg>`;

// ---------- data ----------
// Entries made before sessions existed are moved into one session.
function migrate() {
  const entries = store.list(COL);
  const loose = entries.filter((e) => !e.sessionId);
  if (!loose.length) return;
  const ses = store.save(SES, { name: 'Earlier entries', date: (loose[loose.length - 1].created || todayISO()).slice(0, 10), location: '' });
  store.set(COL, entries.map((e) => (e.sessionId ? e : { ...e, sessionId: ses.id })));
}
const entriesOf = (sid) => store.list(COL).filter((e) => e.sessionId === sid);
const diff = (e, k) => {
  const a = e.est?.[k];
  const b = e.true?.[k];
  return a == null || b == null ? null : a - b;
};
const refDist = (e) => e.true?.dist ?? e.est?.dist ?? null;

// ---------- formatting ----------
const signed = (v, d, unit) => (v == null ? '–' : `${v > 0 ? '+' : ''}${fmt(v, d)}${unit ? ' ' + unit : ''}`);
const abs = (v, d, unit) => (v == null ? '–' : `${fmt(v, d)}${unit ? ' ' + unit : ''}`);
const badge = (v, d, unit, tol) => {
  if (v == null) return h('span', { class: 'badge' }, '–');
  const cls = Math.abs(v) <= tol ? 'ok' : v > 0 ? 'pos' : 'neg';
  return h('span', { class: `badge ${cls}` }, signed(v, d, unit));
};

function groupStats(list) {
  const out = { n: list.length };
  for (const [k] of MEASURES) {
    const ds = list.map((e) => diff(e, k)).filter((v) => v != null);
    out[k] = { n: ds.length, bias: mean(ds), mae: mean(ds.map(Math.abs)) };
  }
  return out;
}

function groupTable(title, rows) {
  return h('div', { class: 'card', style: 'overflow-x:auto' },
    h('h3', {}, title),
    h('table', { class: 'tbl compact' },
      h('thead', {},
        h('tr', {}, h('th', {}, ''), h('th', {}, 'n'), h('th', { colspan: 2, class: 'grp' }, 'Distance (m)'), h('th', { class: 'grp' }, 'Height'), h('th', { class: 'grp' }, 'Angle')),
        h('tr', {}, h('th', {}, ''), h('th', {}, ''), h('th', {}, 'avg'), h('th', {}, 'avg |e|'), h('th', {}, '|e| cm'), h('th', {}, '|e| °'))),
      h('tbody', {}, rows.map(([label, st]) =>
        h('tr', { class: st.n ? '' : 'dim' },
          h('td', {}, label),
          h('td', {}, st.n),
          h('td', {}, signed(st.dist.bias, 1)),
          h('td', {}, abs(st.dist.mae, 1)),
          h('td', {}, abs(st.height.mae, 0)),
          h('td', {}, abs(st.angle.mae, 0)))))));
}

function statsBlock(entries) {
  const withDist = entries.filter((e) => diff(e, 'dist') != null);
  if (!withDist.length && !entries.some((e) => diff(e, 'height') != null || diff(e, 'angle') != null)) {
    return h('div', { class: 'card muted small' }, 'Statistics appear once entries have both an estimated and a true value.');
  }
  const all = groupStats(entries);
  const within = withDist.filter((e) => Math.abs(diff(e, 'dist')) <= 1).length;
  const bySize = SIZES.map((sz) => [sz, groupStats(entries.filter((e) => e.size === sz))]);
  const byBand = BANDS.map(([lo, hi, label]) => [label, groupStats(entries.filter((e) => { const d = refDist(e); return d != null && d >= lo && d < hi; }))])
    .filter(([label, st], i) => i < 3 || st.n); // always show 0–30 m, 30 m + only if used

  return h('div', {},
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('b', {}, signed(all.dist.bias, 1, 'm')), h('span', {}, 'Avg distance error')),
      h('div', { class: 'stat' }, h('b', {}, abs(all.dist.mae, 1, 'm')), h('span', {}, 'Avg absolute error')),
      h('div', { class: 'stat' }, h('b', {}, withDist.length ? `${Math.round((100 * within) / withDist.length)}%` : '–'), h('span', {}, 'Within ±1 m')),
      h('div', { class: 'stat' }, h('b', {}, abs(all.height.mae, 0, 'cm')), h('span', {}, 'Avg height error')),
      h('div', { class: 'stat' }, h('b', {}, abs(all.angle.mae, 0, '°')), h('span', {}, 'Avg angle error')),
    ),
    groupTable('By target size', bySize),
    groupTable('By distance (true distance)', byBand),
    h('p', { class: 'muted small', style: 'margin:-4px 2px 12px' }, 'avg = average error: + you estimate too far/high, − too short/low. |e| = average size of the error, whichever direction.'),
  );
}

function progressBlock(sessions) {
  const rows = sessions
    .map((s) => {
      const es = entriesOf(s.id);
      const ds = es.map((e) => diff(e, 'dist')).filter((v) => v != null);
      return { s, n: es.length, mae: mean(ds.map(Math.abs)), bias: mean(ds), within: ds.length ? (100 * ds.filter((v) => Math.abs(v) <= 1).length) / ds.length : null };
    })
    .sort((a, b) => (a.s.date || '').localeCompare(b.s.date || '') || (a.s.created || '').localeCompare(b.s.created || ''));
  const pts = rows.filter((r) => r.mae != null);
  let chart = null;
  if (pts.length >= 2) {
    const W = 320, H = 90, pad = 8;
    const max = Math.max(...pts.map((p) => p.mae)) * 1.15 || 1;
    const x = (i) => pad + (i * (W - 2 * pad)) / (pts.length - 1);
    const y = (v) => H - pad - (v / max) * (H - 2 * pad);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.mae).toFixed(1)}`).join(' ');
    chart = h('div', { html: `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Average distance error per session"><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.mae)}" r="3.5" fill="var(--accent)"/>`).join('')}</svg>` });
  }
  return h('div', { class: 'card', style: 'overflow-x:auto' },
    h('h3', {}, 'Progress – average distance error per session'),
    chart, chart ? h('p', { class: 'muted small', style: 'margin:2px 0 8px' }, 'Lower is better. Oldest session on the left.') : null,
    h('table', { class: 'tbl compact' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Session'), h('th', {}, 'n'), h('th', {}, 'avg'), h('th', {}, 'avg |e|'), h('th', {}, '±1 m'))),
      h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', {}, h('a', { href: `#/distance/${r.s.id}`, style: 'color:inherit' }, `${fmtDate(r.s.date)}${r.s.name ? ' · ' + r.s.name : ''}`)),
        h('td', {}, r.n), h('td', {}, signed(r.bias, 1)), h('td', {}, abs(r.mae, 1)), h('td', {}, r.within == null ? '–' : `${Math.round(r.within)}%`))))));
}

// ---------- views ----------
function renderSessions(root, ctx) {
  const sessions = store.list(SES).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''));
  root.append(
    h('button', { class: 'btn primary block', onclick: () => {
      const s = store.save(SES, { name: '', date: todayISO(), location: '' });
      ctx.navigate(`distance/${s.id}`);
    } }, '+ New session'),
    h('div', { class: 'section-title' }, 'Sessions'),
    sessions.length
      ? h('ul', { class: 'list' }, sessions.map((s) => {
          const es = entriesOf(s.id);
          const ds = es.map((e) => diff(e, 'dist')).filter((v) => v != null);
          const mae = mean(ds.map(Math.abs));
          return h('li', {}, h('a', { href: `#/distance/${s.id}` },
            h('div', { class: 'main' }, h('strong', {}, s.name || s.location || 'Session'), h('small', {}, [fmtDate(s.date), s.location && s.name ? s.location : null, `${es.length} targets`].filter(Boolean).join(' · '))),
            h('div', { class: 'side' }, h('b', { style: 'font-size:16px' }, mae == null ? '–' : `±${fmt(mae, 1)} m`), h('div', { class: 'small muted' }, 'avg error')),
            h('span', { class: 'chev' }, '›')));
        }))
      : h('div', { class: 'empty card' }, 'No sessions yet. Start one for each course or training day, and add one target at a time.'),
  );
  if (sessions.length) {
    const all = store.list(COL);
    root.append(
      h('div', { class: 'section-title' }, 'All sessions'),
      progressBlock(sessions),
      statsBlock(all),
    );
  }
}

function renderSession(root, ctx, ses) {
  ctx.setTitle(ses.name || '3D session');
  ctx.setBack('distance');
  const saveSoon = debounce(() => store.save(SES, ses), 300);
  const name = h('input', { type: 'text', value: ses.name || '', placeholder: 'e.g. Club course, round 1' });
  const date = h('input', { type: 'date', value: ses.date || todayISO() });
  const loc = h('input', { type: 'text', value: ses.location || '', placeholder: 'Course or club' });
  name.addEventListener('input', () => { ses.name = name.value; ctx.setTitle(ses.name || '3D session'); saveSoon(); });
  loc.addEventListener('input', () => { ses.location = loc.value; saveSoon(); });
  date.addEventListener('change', () => { ses.date = date.value || todayISO(); saveSoon(); saveSoon.flush(); });

  const entries = entriesOf(ses.id).sort((a, b) => (a.created || '').localeCompare(b.created || ''));
  root.append(
    h('div', { class: 'card' }, field('Session name', name), h('div', { class: 'grid2' }, field('Date', date), field('Location', loc))),
    h('a', { class: 'btn primary block', href: `#/distance/${ses.id}/new` }, '+ Add target'),
    h('div', { class: 'section-title' }, `Targets (${entries.length})`),
    entries.length
      ? h('ul', { class: 'list' }, entries.map((e, i) =>
          h('li', {}, h('a', { href: `#/distance/${ses.id}/${e.id}` },
            h('span', { class: 'muted small', style: 'width:26px' }, `${i + 1}`),
            h('div', { class: 'main' },
              h('strong', {}, e.name || 'Target'),
              h('small', {}, [e.size, e.est?.dist != null ? `est. ${e.est.dist} m` : null, e.true?.dist != null ? `true ${e.true.dist} m` : null].filter(Boolean).join(' · '))),
            h('div', { class: 'side' }, badge(diff(e, 'dist'), 1, 'm', 1)),
            h('span', { class: 'chev' }, '›')))))
      : h('div', { class: 'empty card' }, 'No targets yet.'),
    h('div', { class: 'section-title' }, 'Results for this session'),
    statsBlock(entries),
    h('button', { class: 'btn danger block', style: 'margin-top:8px', onclick: () => {
      if (!confirmDelete(`this session and its ${entries.length} targets`)) return;
      store.set(COL, store.list(COL).filter((e) => e.sessionId !== ses.id));
      store.remove(SES, ses.id);
      ctx.navigate('distance', { replace: true });
    } }, 'Delete session'),
  );
  return () => saveSoon.flush();
}

function renderEntry(root, ctx, ses, entry) {
  ctx.setTitle(entry ? entry.name || 'Target' : 'New target');
  ctx.setBack(`distance/${ses.id}`);
  const e = entry || { name: '', size: 'Medium', est: {}, true: {}, notes: '' };
  const name = h('input', { type: 'text', value: e.name, placeholder: 'e.g. Target 7 – deer' });
  const size = select(SIZES, e.size);
  const numIn = (v, step) => h('input', { type: 'number', inputmode: 'decimal', step, value: v ?? '' });
  const est = {};
  const tru = {};
  for (const [k, , , d] of MEASURES) {
    est[k] = numIn(e.est?.[k], d ? 0.5 : 1);
    tru[k] = numIn(e.true?.[k], d ? 0.1 : 1);
  }
  const notes = h('textarea', { rows: 2, placeholder: 'Special circumstances: uphill shot, dark forest, light on the target…' }, e.notes || '');
  const group = (title, set) =>
    h('div', { class: 'card' }, h('h3', {}, title),
      h('div', { class: 'grid3' }, MEASURES.map(([k, label, unit]) => field(`${label} (${unit})`, set[k]))));
  const collect = () => {
    const pick = (set) => Object.fromEntries(MEASURES.map(([k]) => [k, num(set[k].value)]));
    return { ...e, sessionId: ses.id, name: name.value.trim(), size: size.value, est: pick(est), true: pick(tru), notes: notes.value.trim() };
  };
  root.append(
    h('div', { class: 'card' }, field('Target name', name), field('Target size', size)),
    group('Estimated', est),
    group('True', tru),
    h('div', { class: 'card' }, field('Special circumstances', notes)),
    h('button', { class: 'btn primary block', onclick: () => {
      const item = collect();
      if (!item.name && item.est.dist == null) return toast('Enter at least a name or an estimated distance');
      if (!item.name) item.name = `Target ${entriesOf(ses.id).length + (entry ? 0 : 1)}`;
      store.save(COL, item);
      toast(entry ? 'Target updated' : 'Target added');
      ctx.navigate(`distance/${ses.id}`, { replace: true });
    } }, entry ? 'Save changes' : 'Add target'),
    entry
      ? h('button', { class: 'btn danger block', style: 'margin-top:10px', onclick: () => {
          if (confirmDelete(`“${e.name}”`)) { store.remove(COL, e.id); ctx.navigate(`distance/${ses.id}`, { replace: true }); }
        } }, 'Delete target')
      : '',
  );
  if (!entry) name.focus();
}

export default {
  id: 'distance',
  title: '3D Distance Log',
  short: 'Estimate distance, height and angle – then compare.',
  icon,
  render(root, [sid, eid], ctx) {
    migrate();
    if (!sid) return renderSessions(root, ctx);
    const ses = store.find(SES, sid);
    if (!ses) return void root.append(h('div', { class: 'empty' }, 'Session not found.'));
    if (!eid) return renderSession(root, ctx, ses);
    if (eid === 'new') return renderEntry(root, ctx, ses, null);
    const e = store.find(COL, eid);
    if (!e) return void root.append(h('div', { class: 'empty' }, 'Target not found.'));
    return renderEntry(root, ctx, ses, e);
  },
};
