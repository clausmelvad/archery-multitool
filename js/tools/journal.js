import { h, todayISO, fmtDate, autoGrow, debounce, field, confirmDelete } from '../ui.js';
import { store } from '../store.js';

const COL = 'journal';
const QUESTIONS = [
  ['tried', 'What did I try?'],
  ['learned', 'What did I learn?'],
  ['challenges', 'Challenges (internal and external)'],
  ['wentWell', 'What went well?'],
  ['better', 'What could have been better?'],
  ['newStuff', 'New technique or equipment tried'],
  ['feeling', 'Physical and mental feeling'],
  ['goal', 'Goal for next training session'],
  ['notes', 'Custom notes'],
];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 3.5h11a2 2 0 0 1 2 2v15H7a2 2 0 0 1-2-2z"/><path d="M5 18.5a2 2 0 0 1 2-2h11M9 8h6M9 11.5h4"/></svg>`;

function renderList(root) {
  const entries = store.list(COL).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''));
  const search = h('input', { type: 'search', placeholder: 'Search the journal' });
  const list = h('div');
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = q ? entries.filter((e) => JSON.stringify(e).toLowerCase().includes(q)) : entries;
    list.replaceChildren(
      shown.length
        ? h('ul', { class: 'list' }, shown.map((e) => {
            const first = QUESTIONS.map(([k]) => e[k]).find((v) => v && v.trim()) || '';
            return h('li', {}, h('a', { href: `#/journal/${e.id}` },
              h('div', { class: 'main' },
                h('strong', {}, fmtDate(e.date) + (e.location ? ` · ${e.location}` : '')),
                h('small', {}, first.slice(0, 90) || 'Empty entry')),
              h('span', { class: 'chev' }, '›')));
          }))
        : h('div', { class: 'empty card' }, q ? 'No matches.' : 'No journal entries yet.'),
    );
  };
  search.addEventListener('input', draw);
  root.append(h('a', { class: 'btn primary block', href: '#/journal/new' }, '+ New entry'), h('div', { style: 'height:12px' }), search, h('div', { class: 'section-title' }, 'Entries'), list);
  draw();
}

function renderEntry(root, ctx, entry) {
  const e = entry || { date: todayISO(), location: '', weather: '' };
  ctx.setTitle(entry ? fmtDate(e.date) : 'New entry');

  const status = h('span', { class: 'muted small' }, entry ? 'Saved' : 'Saved automatically as you type');
  const persist = debounce(() => {
    const isNew = !e.id;
    const hasContent = e.location || e.weather || QUESTIONS.some(([k]) => (e[k] || '').trim());
    if (isNew && !hasContent) return;
    store.save(COL, e);
    if (isNew) history.replaceState(null, '', `#/journal/${e.id}`); // keep editing without re-rendering
    status.textContent = 'Saved';
  }, 400);
  const bind = (el, key) => {
    el.addEventListener('input', () => {
      e[key] = el.value;
      status.textContent = 'Saving…';
      persist();
    });
    el.addEventListener('blur', () => persist.flush());
    return el;
  };

  const date = bind(h('input', { type: 'date', value: e.date }), 'date');
  date.addEventListener('change', () => { e.date = date.value || todayISO(); persist(); persist.flush(); });
  root.append(
    h('div', { class: 'card' },
      field('Date', date),
      field('Location', bind(h('input', { type: 'text', value: e.location, placeholder: 'Club, field or hall' }), 'location')),
      field('Weather', bind(h('input', { type: 'text', value: e.weather, placeholder: 'e.g. 12 °C, light crosswind from the left' }), 'weather')),
    ),
    ...QUESTIONS.map(([k, q], i) =>
      h('div', { class: 'card' },
        h('h3', {}, `${i + 1}) ${q}`),
        bind(autoGrow(h('textarea', { rows: 2, placeholder: 'Write here…', style: 'min-height:64px;overflow:hidden;resize:none' }, e[k] || '')), k),
      )),
    h('div', { class: 'row', style: 'margin:4px 2px 12px' }, status),
    h('button', { class: 'btn danger block', onclick: () => {
      persist.flush();
      if (!e.id) return ctx.navigate('journal', { replace: true });
      if (confirmDelete('this journal entry')) { store.remove(COL, e.id); ctx.navigate('journal', { replace: true }); }
    } }, 'Delete entry'),
  );
  return () => persist.flush();
}

export default {
  id: 'journal',
  title: 'Archery Journal',
  short: 'Reflect on each training: what worked and what is next.',
  icon,
  render(root, [sub], ctx) {
    if (!sub) return renderList(root, ctx);
    if (sub === 'new') return renderEntry(root, ctx, null);
    const e = store.find(COL, sub);
    if (!e) return void root.append(h('div', { class: 'empty' }, 'Entry not found.'));
    return renderEntry(root, ctx, e);
  },
};
