import { h, num, fmt, mean, field, select, fmtDate, confirmDelete, toast } from '../ui.js';
import { store } from '../store.js';

const COL = 'distanceLog';
const SIZES = ['Small', 'Medium', 'Large', 'Extra large'];
const MEASURES = [
  ['dist', 'Distance', 'm', 1],
  ['height', 'Target height', 'cm', 0],
  ['angle', 'Angle', '°', 0],
];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19h18M5 19l4-9 3 5 3-8 4 12"/><path d="M3 5h5M3 5l1.5-1.5M3 5l1.5 1.5M8 5L6.5 3.5M8 5 6.5 6.5"/></svg>`;

const diff = (e, k) => {
  const a = e.est?.[k];
  const b = e.true?.[k];
  return a == null || b == null ? null : a - b;
};
const signed = (v, d, unit) => (v == null ? '–' : `${v > 0 ? '+' : ''}${fmt(v, d)} ${unit}`);
const badge = (v, d, unit, tol) => {
  if (v == null) return h('span', { class: 'badge' }, '–');
  const cls = Math.abs(v) <= tol ? 'ok' : v > 0 ? 'pos' : 'neg';
  return h('span', { class: `badge ${cls}` }, signed(v, d, unit));
};

function form(root, ctx, entry) {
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
    return { ...e, name: name.value.trim(), size: size.value, est: pick(est), true: pick(tru), notes: notes.value.trim() };
  };

  root.append(
    h('div', { class: 'card' }, field('Target name', name), field('Target size', size)),
    group('Estimated', est),
    group('True', tru),
    h('div', { class: 'card' }, field('Special circumstances', notes)),
    h('button', { class: 'btn primary block', onclick: () => {
      const item = collect();
      if (!item.name && item.est.dist == null) return toast('Enter at least a name or an estimated distance');
      if (!item.name) item.name = `Target ${store.list(COL).length + (entry ? 0 : 1)}`;
      store.save(COL, item);
      toast(entry ? 'Entry updated' : 'Entry added');
      ctx.navigate('distance', { replace: true });
    } }, entry ? 'Save changes' : 'Add entry'),
    entry
      ? h('button', { class: 'btn danger block', style: 'margin-top:10px', onclick: () => {
          if (confirmDelete(`“${e.name}”`)) { store.remove(COL, e.id); ctx.navigate('distance', { replace: true }); }
        } }, 'Delete entry')
      : '',
  );
  name.focus();
}

function statsBlock(entries) {
  const rows = MEASURES.map(([k, label, unit, d]) => {
    const ds = entries.map((e) => diff(e, k)).filter((v) => v != null);
    return { label, unit, d, n: ds.length, bias: mean(ds), mae: mean(ds.map(Math.abs)) };
  });
  const distDiffs = entries.map((e) => diff(e, 'dist')).filter((v) => v != null);
  const within1 = distDiffs.filter((v) => Math.abs(v) <= 1).length;

  const bySize = SIZES.map((sz) => {
    const ds = entries.filter((e) => e.size === sz).map((e) => diff(e, 'dist')).filter((v) => v != null);
    return { sz, n: ds.length, bias: mean(ds), mae: mean(ds.map(Math.abs)) };
  }).filter((r) => r.n);

  if (!distDiffs.length && !rows.some((r) => r.n)) {
    return h('div', { class: 'card muted small' }, 'Statistics appear once entries have both an estimated and a true value.');
  }
  return h('div', {},
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('b', {}, signed(rows[0].bias, 1, 'm')), h('span', {}, 'Avg distance error')),
      h('div', { class: 'stat' }, h('b', {}, rows[0].mae == null ? '–' : fmt(rows[0].mae, 1) + ' m'), h('span', {}, 'Avg absolute error')),
      h('div', { class: 'stat' }, h('b', {}, distDiffs.length ? `${Math.round((100 * within1) / distDiffs.length)}%` : '–'), h('span', {}, 'Within ±1 m')),
    ),
    h('div', { class: 'card' },
      h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'n'), h('th', {}, 'Avg error'), h('th', {}, 'Avg |error|'))),
        h('tbody', {},
          rows.map((r) => h('tr', {}, h('td', {}, r.label), h('td', {}, r.n), h('td', {}, signed(r.bias, r.d, r.unit)), h('td', {}, r.mae == null ? '–' : `${fmt(r.mae, r.d)} ${r.unit}`))),
        ),
      ),
      bySize.length
        ? h('div', {},
            h('h3', { style: 'margin:14px 0 6px' }, 'Distance error by target size'),
            h('table', { class: 'tbl' },
              h('thead', {}, h('tr', {}, h('th', {}, 'Size'), h('th', {}, 'n'), h('th', {}, 'Avg error'), h('th', {}, 'Avg |error|'))),
              h('tbody', {}, bySize.map((r) => h('tr', {}, h('td', {}, r.sz), h('td', {}, r.n), h('td', {}, signed(r.bias, 1, 'm')), h('td', {}, `${fmt(r.mae, 1)} m`))))))
        : null,
      h('p', { class: 'muted small', style: 'margin:10px 0 0' }, '+ means you estimated too much (too far / too high), − too little.'),
    ),
  );
}

function renderList(root) {
  const entries = store.list(COL);
  root.append(
    h('a', { class: 'btn primary block', href: '#/distance/new' }, '+ Add entry'),
    h('div', { class: 'section-title' }, 'Statistics'),
    statsBlock(entries),
    h('div', { class: 'section-title' }, `Entries (${entries.length})`),
    entries.length
      ? h('ul', { class: 'list' }, entries.map((e) =>
          h('li', {}, h('a', { href: `#/distance/${e.id}` },
            h('div', { class: 'main' },
              h('strong', {}, e.name || 'Target'),
              h('small', {}, [e.size, e.est?.dist != null ? `est. ${e.est.dist} m` : null, e.true?.dist != null ? `true ${e.true.dist} m` : null, fmtDate(e.created)].filter(Boolean).join(' · '))),
            h('div', { class: 'side' }, badge(diff(e, 'dist'), 1, 'm', 1)),
            h('span', { class: 'chev' }, '›')))))
      : h('div', { class: 'empty card' }, 'No entries yet. Add one target at a time.'),
  );
}

export default {
  id: 'distance',
  title: '3D Distance Log',
  short: 'Estimate distance, height and angle – then compare.',
  icon,
  render(root, [sub], ctx) {
    if (!sub) return renderList(root, ctx);
    if (sub === 'new') {
      ctx.setTitle('New entry');
      return form(root, ctx, null);
    }
    const e = store.find(COL, sub);
    if (!e) return void root.append(h('div', { class: 'empty' }, 'Entry not found.'));
    ctx.setTitle(e.name || 'Entry');
    return form(root, ctx, e);
  },
};
