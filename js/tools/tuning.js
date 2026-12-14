import { h, num, fmt, mean, median, stdev, field, select, todayISO, fmtDate, debounce, confirmDelete, toast } from '../ui.js';
import { store } from '../store.js';

const COL = 'tuningSessions';
const MAX_ENTRIES = 500;

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>`;

function groups(ss) {
  const by = new Map();
  for (const e of ss.entries) {
    if (!by.has(e.setting)) by.set(e.setting, []);
    by.get(e.setting).push(e.dist);
  }
  return [...by.entries()]
    .map(([setting, ds]) => ({ setting, n: ds.length, sd: stdev(ds), avg: mean(ds), med: median(ds) }))
    .sort((a, b) => a.setting - b.setting);
}

function renderList(root, ctx) {
  const list = store.list(COL);
  root.append(
    h('button', { class: 'btn primary block', onclick: () => {
      const ss = store.save(COL, { name: '', date: todayISO(), unit: 'cm', entries: [], done: false });
      ctx.navigate(`tuning/${ss.id}`);
    } }, '+ New tuning session'),
    h('div', { class: 'section-title' }, 'Sessions'),
    list.length
      ? h('ul', { class: 'list' }, list.map((ss) =>
          h('li', {}, h('a', { href: `#/tuning/${ss.id}${ss.done ? '/results' : ''}` },
            h('div', { class: 'main' }, h('strong', {}, ss.name || 'Untitled session'), h('small', {}, `${fmtDate(ss.date)} · ${ss.entries.length} entries · ${groups(ss).length} settings`)),
            h('span', { class: 'chev' }, '›')))))
      : h('div', { class: 'empty card' }, 'No tuning sessions yet. Shoot groups at different settings and find the one that groups tightest.'),
  );
}

function renderEntries(root, ctx, ss) {
  ctx.setTitle(ss.name || 'Tuning session');
  const save = () => store.save(COL, ss);
  const saveSoon = debounce(save, 300);

  const name = h('input', { type: 'text', value: ss.name, placeholder: 'e.g. Button tension, 50 m' });
  name.addEventListener('input', () => { ss.name = name.value; ctx.setTitle(ss.name || 'Tuning session'); saveSoon(); });
  const date = h('input', { type: 'date', value: ss.date });
  date.addEventListener('change', () => { ss.date = date.value || todayISO(); save(); });
  const unit = select([['cm', 'cm'], ['mm', 'mm']], ss.unit || 'cm');
  unit.addEventListener('change', () => { ss.unit = unit.value; save(); drawList(); distLabel.textContent = `Distance from centre (${ss.unit})`; });

  const setting = h('input', { type: 'number', inputmode: 'decimal', step: 'any', placeholder: 'e.g. 3', value: ss.lastSetting ?? '' });
  const dist = h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: 0, placeholder: 'e.g. 4.5' });
  const distField = field(`Distance from centre (${ss.unit || 'cm'})`, dist);
  const distLabel = distField.firstChild;
  const counter = h('span', { class: 'muted small' });
  const list = h('div');

  const add = () => {
    const sv = num(setting.value);
    const dv = num(dist.value);
    if (sv == null) return toast('Enter the setting number'), setting.focus();
    if (dv == null || dv < 0) return toast('Enter the distance from centre'), dist.focus();
    if (ss.entries.length >= MAX_ENTRIES) return toast(`Maximum ${MAX_ENTRIES} entries`);
    ss.entries.unshift({ setting: sv, dist: dv, t: Date.now() });
    ss.lastSetting = sv;
    save();
    dist.value = '';
    dist.focus();
    drawList();
  };
  [setting, dist].forEach((el) => el.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), el === setting ? dist.focus() : add())));

  function drawList() {
    counter.textContent = `${ss.entries.length} / ${MAX_ENTRIES} entries`;
    list.replaceChildren(
      ss.entries.length
        ? h('ul', { class: 'list' }, ss.entries.map((e, i) =>
            h('li', {}, h('div', { class: 'li' },
              h('span', { class: 'muted small', style: 'width:34px' }, `#${ss.entries.length - i}`),
              h('div', { class: 'main' }, h('strong', {}, `Setting ${e.setting}`)),
              h('div', { class: 'side' }, h('b', { style: 'font-size:16px' }, `${e.dist} ${ss.unit || 'cm'}`)),
              h('button', { class: 'icon-btn', 'aria-label': 'Delete entry', style: 'color:var(--muted)', onclick: () => { ss.entries.splice(i, 1); save(); drawList(); } }, '✕')))))
        : h('div', { class: 'empty card' }, 'No entries yet.'),
    );
  }

  root.append(
    h('div', { class: 'card' },
      field('Session name', name),
      h('div', { class: 'grid2' }, field('Date', date), field('Unit', unit)),
    ),
    h('div', { class: 'card' },
      h('h3', {}, 'Add entry'),
      h('div', { class: 'grid2' }, field('Setting', setting), distField),
      h('button', { class: 'btn primary block', onclick: add }, 'Add entry'),
      h('div', { class: 'row', style: 'margin-top:8px' }, counter),
    ),
    h('button', { class: 'btn block', style: 'margin-bottom:12px', onclick: () => {
      if (!ss.entries.length) return toast('Add some entries first');
      ss.done = true;
      save();
      ctx.navigate(`tuning/${ss.id}/results`);
    } }, 'Done – show results'),
    h('div', { class: 'section-title' }, 'Entries (newest first)'),
    list,
    h('button', { class: 'btn danger block', style: 'margin-top:16px', onclick: () => {
      if (confirmDelete('this tuning session')) { store.remove(COL, ss.id); ctx.navigate('tuning', { replace: true }); }
    } }, 'Delete session'),
  );
  drawList();
  if (setting.value) dist.focus();
  return () => saveSoon.flush();
}

function renderResults(root, ctx, ss) {
  ctx.setTitle(ss.name || 'Results');
  ctx.setBack('tuning');
  const rows = groups(ss);
  const u = ss.unit || 'cm';
  const withSd = rows.filter((r) => r.sd != null);
  const bestAvg = rows.length ? Math.min(...rows.map((r) => r.avg)) : null;
  const bestSd = withSd.length ? Math.min(...withSd.map((r) => r.sd)) : null;
  const mark = (v, best) => (v != null && best != null && v === best ? { style: 'color:var(--green);font-weight:700' } : {});

  root.append(
    h('p', { class: 'muted small', style: 'margin:0 0 10px' }, `${fmtDate(ss.date)} · ${ss.entries.length} entries · distances in ${u}`),
    h('div', { class: 'card', style: 'overflow-x:auto' },
      h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Setting'), h('th', {}, 'n'), h('th', {}, 'Std dev'), h('th', {}, 'Average'), h('th', {}, 'Median'))),
        h('tbody', {}, rows.map((r) =>
          h('tr', {},
            h('td', {}, h('b', {}, r.setting)),
            h('td', {}, r.n),
            h('td', mark(r.sd, bestSd), fmt(r.sd, 2)),
            h('td', mark(r.avg, bestAvg), fmt(r.avg, 2)),
            h('td', {}, fmt(r.med, 2))))),
      ),
    ),
    h('p', { class: 'muted small' }, 'Green marks the lowest average and the lowest standard deviation (tightest, most consistent group). Standard deviation is the sample standard deviation and needs at least 2 entries per setting.'),
    h('a', { class: 'btn block', href: `#/tuning/${ss.id}` }, 'Add more entries'),
  );
}

export default {
  id: 'tuning',
  title: 'Group Tuning',
  short: 'Compare settings by how tightly the arrows group.',
  icon,
  render(root, [sub, view], ctx) {
    if (!sub) return renderList(root, ctx);
    const ss = store.find(COL, sub);
    if (!ss) return void root.append(h('div', { class: 'empty' }, 'Session not found.'));
    ss.entries = ss.entries || [];
    if (view === 'results') return renderResults(root, ctx, ss);
    ctx.setBack('tuning');
    return renderEntries(root, ctx, ss);
  },
};
