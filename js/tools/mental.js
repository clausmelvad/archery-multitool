import { h, toast, todayISO, fmtDate, autoGrow, debounce, field, confirmDelete } from '../ui.js';
import { store, uid } from '../store.js';

const TOPICS = 'mentalTopics';
const NOTES = 'mentalNotes';
const GENERAL = 'general';
const DEFAULT_TOPICS = [
  'Pre-shot routine', 'Focus and concentration', 'Competition nerves', 'Confidence', 'Self-talk',
  'Visualisation', 'Breathing and relaxation', 'Goals', 'Handling bad shots',
];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3.5a4 4 0 0 0-4 4 3.5 3.5 0 0 0-1.5 6.2A3.5 3.5 0 0 0 8 19.5h1.5V3.5z"/><path d="M14.5 3.5a4 4 0 0 1 4 4 3.5 3.5 0 0 1 1.5 6.2 3.5 3.5 0 0 1-4 5.8h-1.5V3.5z"/><path d="M9.5 9H8M14.5 9H16M9.5 14H7.5M14.5 14h2"/></svg>`;

// ---------- data ----------
function topics() {
  let list = store.get(TOPICS, null);
  if (!list) {
    list = [{ id: GENERAL, name: 'General' }, ...DEFAULT_TOPICS.map((name) => ({ id: uid(), name }))];
    store.set(TOPICS, list);
  }
  if (!list.some((t) => t.id === GENERAL)) {
    list.unshift({ id: GENERAL, name: 'General' });
    store.set(TOPICS, list);
  }
  return list;
}
const saveTopics = (list) => store.set(TOPICS, list);
const notes = () => store.list(NOTES);
const topicName = (id) => topics().find((t) => t.id === id)?.name || 'General';
const sortNotes = (list) => [...list].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.date || '').localeCompare(a.date || '') || (b.updated || '').localeCompare(a.updated || ''));
const preview = (n) => (n.text || '').replace(/\s+/g, ' ').trim().slice(0, 90);

function noteList(list, showTopic) {
  return list.length
    ? h('ul', { class: 'list' }, sortNotes(list).map((n) =>
        h('li', {}, h('a', { href: `#/mental/n/${n.id}` },
          h('div', { class: 'main' },
            h('strong', {}, (n.pinned ? '📌 ' : '') + (n.title || preview(n).slice(0, 40) || 'Untitled note')),
            h('small', {}, [fmtDate(n.date), showTopic ? topicName(n.topicId) : null, n.title ? preview(n) : null].filter(Boolean).join(' · '))),
          h('span', { class: 'chev' }, '›')))))
    : h('div', { class: 'empty card' }, 'No notes yet.');
}

// ---------- views ----------
function renderHome(root) {
  const all = notes();
  const search = h('input', { type: 'search', placeholder: 'Search all notes' });
  const results = h('div');
  const topicBox = h('div');
  const drawTopics = () => {
    const q = search.value.trim().toLowerCase();
    if (q) {
      topicBox.hidden = true;
      results.replaceChildren(h('div', { class: 'section-title' }, 'Search results'),
        noteList(all.filter((n) => `${n.title} ${n.text} ${topicName(n.topicId)}`.toLowerCase().includes(q)), true));
      return;
    }
    results.replaceChildren();
    topicBox.hidden = false;
    topicBox.replaceChildren(
      h('div', { class: 'section-title' }, 'Topics'),
      h('ul', { class: 'list' }, topics().map((t) => {
        const tn = all.filter((n) => (n.topicId || GENERAL) === t.id);
        const latest = sortNotes(tn)[0];
        return h('li', {}, h('a', { href: `#/mental/t/${t.id}` },
          h('div', { class: 'main' }, h('strong', {}, t.name), h('small', {}, latest ? `Latest: ${latest.title || preview(latest).slice(0, 50)}` : 'No notes yet')),
          h('div', { class: 'side' }, h('b', { style: 'font-size:16px' }, tn.length)),
          h('span', { class: 'chev' }, '›')));
      })),
      h('a', { class: 'btn block ghost', style: 'margin-top:10px', href: '#/mental/topics' }, 'Edit topics'),
    );
  };
  search.addEventListener('input', drawTopics);
  root.append(
    h('a', { class: 'btn primary block', href: '#/mental/new' }, '+ New note'),
    h('div', { style: 'height:12px' }),
    search, results, topicBox,
  );
  drawTopics();
}

function renderTopic(root, ctx, topic) {
  ctx.setTitle(topic.name);
  ctx.setBack('mental');
  root.append(
    h('a', { class: 'btn primary block', href: `#/mental/new/${topic.id}` }, `+ New note in ${topic.name}`),
    h('div', { class: 'section-title' }, 'Notes'),
    noteList(notes().filter((n) => (n.topicId || GENERAL) === topic.id), false),
  );
}

function renderNote(root, ctx, note, topicId) {
  const n = note || { topicId: topicId || GENERAL, title: '', text: '', date: todayISO(), pinned: false };
  ctx.setTitle(note ? note.title || 'Note' : 'New note');
  ctx.setBack(`mental/t/${n.topicId || GENERAL}`);
  const status = h('span', { class: 'muted small' }, note ? 'Saved' : 'Saved automatically as you type');
  const persist = debounce(() => {
    const isNew = !n.id;
    if (isNew && !(n.title.trim() || n.text.trim())) return;
    store.save(NOTES, n);
    if (isNew) history.replaceState(null, '', `#/mental/n/${n.id}`);
    status.textContent = 'Saved';
  }, 400);
  const changed = () => { status.textContent = 'Saving…'; persist(); };

  const topicSel = h('select', {}, topics().map((t) => h('option', { value: t.id }, t.name)));
  topicSel.value = n.topicId || GENERAL;
  topicSel.addEventListener('change', () => { n.topicId = topicSel.value; ctx.setBack(`mental/t/${n.topicId}`); changed(); persist.flush(); });
  const title = h('input', { type: 'text', value: n.title, placeholder: 'Short title, e.g. “Anchor, then breathe out”' });
  title.addEventListener('input', () => { n.title = title.value; ctx.setTitle(n.title || 'Note'); changed(); });
  const date = h('input', { type: 'date', value: n.date });
  date.addEventListener('change', () => { n.date = date.value || todayISO(); changed(); persist.flush(); });
  const text = autoGrow(h('textarea', { placeholder: 'Write your thoughts, cues and what works for you…', style: 'min-height:160px;overflow:hidden;resize:none' }, n.text));
  text.addEventListener('input', () => { n.text = text.value; changed(); });
  text.addEventListener('blur', () => persist.flush());
  const pin = h('input', { type: 'checkbox', checked: n.pinned, style: 'width:24px;height:24px' });
  pin.addEventListener('change', () => { n.pinned = pin.checked; changed(); persist.flush(); });

  root.append(
    h('div', { class: 'card' },
      h('div', { class: 'grid2' }, field('Topic', topicSel), field('Date', date)),
      field('Title', title),
      field('Note', text),
      h('label', { class: 'row tight', style: 'gap:12px;font-size:15px' }, pin, h('span', { style: 'flex:1' }, 'Pin to the top of the topic'))),
    h('div', { class: 'row', style: 'margin:4px 2px 12px' }, status),
    h('button', { class: 'btn danger block', onclick: () => {
      persist.flush();
      if (!n.id) return ctx.navigate('mental', { replace: true });
      if (confirmDelete('this note')) { store.remove(NOTES, n.id); ctx.navigate(`mental/t/${n.topicId || GENERAL}`, { replace: true }); }
    } }, 'Delete note'),
  );
  if (!note) title.focus();
  return () => persist.flush();
}

function renderTopics(root, ctx) {
  ctx.setTitle('Edit topics');
  ctx.setBack('mental');
  const box = h('div');
  const draw = () => {
    const list = topics();
    const counts = Object.fromEntries(list.map((t) => [t.id, notes().filter((n) => (n.topicId || GENERAL) === t.id).length]));
    box.replaceChildren(
      h('div', { class: 'card' }, list.map((t, i) => {
        const inp = h('input', { type: 'text', value: t.name });
        inp.addEventListener('change', () => {
          const v = inp.value.trim();
          if (!v) { inp.value = t.name; return; }
          const l = topics();
          l.find((x) => x.id === t.id).name = v;
          saveTopics(l);
          toast('Topic renamed');
        });
        const move = (d) => () => {
          const l = topics();
          const j = i + d;
          if (j < 0 || j >= l.length) return;
          [l[i], l[j]] = [l[j], l[i]];
          saveTopics(l);
          draw();
        };
        return h('div', { class: 'topic-row' },
          inp,
          h('span', { class: 'muted small', style: 'min-width:26px;text-align:center' }, counts[t.id]),
          h('button', { class: 'icon-btn', 'aria-label': 'Move up', onclick: move(-1) }, '↑'),
          h('button', { class: 'icon-btn', 'aria-label': 'Move down', onclick: move(1) }, '↓'),
          t.id === GENERAL
            ? h('span', { class: 'icon-btn' })
            : h('button', { class: 'icon-btn', 'aria-label': 'Delete topic', style: 'color:var(--red)', onclick: () => {
                const msg = counts[t.id] ? `“${t.name}” and move its ${counts[t.id]} notes to General` : `“${t.name}”`;
                if (!confirmDelete(msg)) return;
                store.set(NOTES, notes().map((n) => (n.topicId === t.id ? { ...n, topicId: GENERAL } : n)));
                saveTopics(topics().filter((x) => x.id !== t.id));
                draw();
              } }, '✕'));
      })),
    );
  };
  const newName = h('input', { type: 'text', placeholder: 'New topic name' });
  const add = () => {
    const v = newName.value.trim();
    if (!v) return toast('Enter a topic name');
    saveTopics([...topics(), { id: uid(), name: v }]);
    newName.value = '';
    draw();
  };
  newName.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  root.append(
    box,
    h('div', { class: 'card' }, field('Add a topic', newName), h('button', { class: 'btn primary block', onclick: add }, 'Add topic')),
    h('p', { class: 'muted small' }, 'Rename a topic by editing its name. Deleting a topic moves its notes to General.'),
  );
  draw();
}

export default {
  id: 'mental',
  title: 'Mental Game Notes',
  short: 'Notes on routine, focus and nerves – grouped by topic.',
  icon,
  render(root, [a, b], ctx) {
    topics();
    if (!a) return renderHome(root, ctx);
    if (a === 'topics') return renderTopics(root, ctx);
    if (a === 'new') return renderNote(root, ctx, null, b);
    if (a === 't') {
      const t = topics().find((x) => x.id === b);
      if (!t) return void root.append(h('div', { class: 'empty' }, 'Topic not found.'));
      return renderTopic(root, ctx, t);
    }
    if (a === 'n') {
      const n = store.find(NOTES, b);
      if (!n) return void root.append(h('div', { class: 'empty' }, 'Note not found.'));
      return renderNote(root, ctx, n);
    }
    root.append(h('div', { class: 'empty' }, 'Page not found.'));
  },
};
