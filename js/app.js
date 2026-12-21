import { h, toast, confirmDelete, field, num } from './ui.js';
import { store } from './store.js';
import { BOW_TYPES } from './tools/score.js';
import { RING_COLORS, DEFAULT_RING, ringColor } from './target.js';

import score from './tools/score.js';
import analyze from './tools/analyze.js';
import journal from './tools/journal.js';
import shotTimer from './tools/shot-timer.js';
import spt from './tools/spt.js';
import distance from './tools/distance.js';
import sight from './tools/sight.js';
import tuning from './tools/tuning.js';
import autoscore from './tools/autoscore.js';
import waTimer from './tools/wa-timer.js';
import foc from './tools/foc.js';
import mental from './tools/mental.js';
import feedback from './tools/feedback.js';

import { APP_VERSION } from './version.js';
export { APP_VERSION };

const TOOLS = [score, analyze, journal, mental, waTimer, shotTimer, spt, distance, sight, foc, tuning, autoscore, feedback];

const app = document.getElementById('app');
const titleEl = document.getElementById('pageTitle');
const backBtn = document.getElementById('backBtn');
const settingsBtn = document.getElementById('settingsBtn');

let cleanup = null;

export function navigate(path, { replace = false } = {}) {
  const url = '#/' + path.replace(/^#?\/?/, '');
  if (url === location.hash || (url === '#/' && !location.hash)) return route();
  if (replace) location.replace(url);
  else location.hash = url;
  // the hashchange listener renders the new page
}

function setTitle(t) {
  titleEl.textContent = t;
  document.title = t === 'Archery Multitool' ? t : `${t} · Archery Multitool`;
}

function parse() {
  const raw = location.hash.replace(/^#\/?/, '');
  return raw ? raw.split('/').map(decodeURIComponent) : [];
}

function route() {
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  const [id, ...rest] = parse();
  app.replaceChildren();
  window.scrollTo(0, 0);

  const goBack = (target) => () => navigate(target);
  if (!id) {
    backBtn.hidden = true;
    settingsBtn.hidden = false;
    document.querySelector('.topbar').classList.add('home');
    setTitle('Archery Multitool');
    renderHome();
    return;
  }
  document.querySelector('.topbar').classList.remove('home');
  backBtn.hidden = false;
  settingsBtn.hidden = id === 'settings' || id === 'equipment';

  if (id === 'settings') {
    backBtn.onclick = goBack('');
    setTitle('Settings');
    renderSettings();
    return;
  }
  if (id === 'equipment') {
    backBtn.onclick = () => (history.length > 1 ? history.back() : navigate('settings'));
    setTitle('Equipment');
    renderEquipment();
    return;
  }

  const tool = TOOLS.find((t) => t.id === id);
  if (!tool) {
    navigate('', { replace: true });
    return;
  }
  setTitle(tool.title);
  // inside a tool, back goes one level up: tool/x/y -> tool/x -> tool -> home
  backBtn.onclick = goBack(rest.length ? [id, ...rest.slice(0, -1)].join('/') : '');
  cleanup = tool.render(app, rest, { setTitle, navigate, setBack: (p) => (backBtn.onclick = goBack(p)), tools: TOOLS.filter((t) => t.id !== 'feedback').map((t) => t.title) }) || null;
}

// ---------------- home ----------------
function renderHome() {
  app.append(
    h('div', { class: 'hero' }, h('h2', {}, 'Archery Multitool'), h('div', { class: 'version' }, `Version ${APP_VERSION}`), h('p', {}, 'Your training tools, on your phone.')),
    h(
      'div',
      { class: 'tool-grid' },
      TOOLS.map((t, i) =>
        h(
          'a',
          { class: 'tool-tile', href: '#/' + t.id },
          h('span', { class: 'ico', html: t.icon }),
          h('strong', {}, t.title, t.badge ? h('span', { class: 'beta', style: 'margin-left:6px' }, t.badge) : ''),
          h('small', {}, t.short),
        ),
      ),
      h('div', { class: 'tool-tile soon' }, h('span', { class: 'ico', html: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>' }), h('strong', {}, 'More to come'), h('small', {}, 'New tools are on the way.')),
    ),
    installHint() || '',
  );
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function installHint() {
  if (isStandalone() || store.get('hideInstallHint')) return null;
  const isiOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const card = h(
    'div',
    { class: 'card install-hint', style: 'margin-top:16px' },
    h('h3', {}, 'Install on your home screen'),
    h(
      'p',
      { class: 'muted', style: 'margin:0 0 10px' },
      isiOS
        ? 'In Safari, tap the Share button, then “Add to Home Screen”. The app then opens full screen and works offline.'
        : 'Use your browser menu and choose “Install app” or “Add to Home Screen”. The app then works offline.',
    ),
    h('button', { class: 'btn small', onclick: () => { store.set('hideInstallHint', true); card.remove(); } }, 'Hide'),
  );
  return card;
}

// ---------------- settings ----------------
function renderSettings() {
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const payload = JSON.parse(await f.text());
      store.importAll(payload, { merge: true });
      toast('Backup imported');
    } catch (e) {
      alert(e.message || 'Could not read the file.');
    }
    fileInput.value = '';
  });

  app.append(
    h('div', { class: 'section-title' }, 'Equipment'),
    h('ul', { class: 'list' },
      h('li', {}, h('a', { href: '#/equipment' },
        h('div', { class: 'main' }, h('strong', {}, 'Bows and arrows'), h('small', {}, `${store.list('bows').length} ${store.list('bows').length === 1 ? 'bow' : 'bows'} · ${store.list('arrowsets').length} ${store.list('arrowsets').length === 1 ? 'arrow set' : 'arrow sets'}`)),
        h('span', { class: 'chev' }, '›'))),
    ),

    h('div', { class: 'section-title' }, 'Score Logger'),
    ringColorCard(),

    h('div', { class: 'section-title' }, 'Your data'),
    h('div', { class: 'card' },
      h('p', { class: 'muted small', style: 'margin-top:0' },
        'Everything you enter is stored only on this device, in this browser. No login and no server. Export a backup now and then, and to move your data to another phone.'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn primary', onclick: exportBackup }, 'Export backup'),
        h('button', { class: 'btn', onclick: () => fileInput.click() }, 'Import backup'),
      ),
      fileInput,
    ),
    h('div', { class: 'card' },
      h('button', {
        class: 'btn danger block',
        onclick: () => {
          if (confirmDelete('ALL data in Archery Multitool on this device')) {
            store.clearAll();
            toast('All data deleted');
          }
        },
      }, 'Delete all data'),
    ),
    h('p', { class: 'muted small center' }, `Archery Multitool v${APP_VERSION}`),
  );
}

function ringColorCard() {
  const card = h('div', { class: 'card' });
  const draw = () => {
    const cur = ringColor();
    const custom = h('input', { type: 'color', value: cur, 'aria-label': 'Custom colour', class: 'color-input' });
    custom.addEventListener('input', () => { store.set('ringColor', custom.value); draw(); });
    card.replaceChildren(
      h('h3', {}, 'Arrow ring colour'),
      h('p', { class: 'muted small', style: 'margin:-4px 0 10px' }, 'The ring that marks each arrow on the target face when scoring.'),
      h('div', { class: 'swatches' },
        RING_COLORS.map(([c, name]) => h('button', {
          type: 'button', class: 'swatch' + (c.toLowerCase() === cur.toLowerCase() ? ' on' : ''), title: name, 'aria-label': name,
          style: `--sw:${c}`, onclick: () => { store.set('ringColor', c); draw(); },
        })),
        h('label', { class: 'swatch custom', title: 'Custom colour' }, custom)),
      h('div', { class: 'ring-preview' },
        h('span', { class: 'muted small' }, 'Preview'),
        h('span', { html: `<svg viewBox="0 0 120 44" width="120" height="44"><rect width="120" height="44" rx="8" fill="#ffe14a"/><rect x="60" width="60" height="44" fill="#e5352c"/><circle cx="60" cy="22" r="11" fill="none" stroke="${cur}" stroke-width="2.5"/></svg>` }),
        cur.toLowerCase() !== DEFAULT_RING ? h('button', { class: 'btn small ghost', onclick: () => { store.set('ringColor', DEFAULT_RING); draw(); } }, 'Reset') : ''),
    );
  };
  draw();
  return card;
}

async function exportBackup() {
  const payload = store.exportAll();
  const json = JSON.stringify(payload, null, 2);
  const name = `archery-multitool-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([json], name, { type: 'application/json' });
  // Prefer the share sheet on iPhone (Save to Files, AirDrop, mail …)
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Archery Multitool backup' });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = h('a', { href: URL.createObjectURL(file), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------------- equipment ----------------
function renderEquipment() {
  const wrap = h('div');
  app.append(wrap);

  const draw = () => {
    const bows = store.list('bows');
    const sets = store.list('arrowsets');
    wrap.replaceChildren(
      h('div', { class: 'section-title' }, 'Bows'),
      bows.length
        ? h('ul', { class: 'list' }, bows.map((b) => h('li', {}, h('a', { href: 'javascript:void 0', onclick: () => editBow(b) },
            h('div', { class: 'main' }, h('strong', {}, b.name), h('small', {}, [(BOW_TYPES.find(([v]) => v === (b.type || 'recurve')) || [])[1], b.notes].filter(Boolean).join(' · '))), h('span', { class: 'chev' }, '›')))))
        : h('div', { class: 'empty card' }, 'No bows yet.'),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: () => editBow({}) }, '+ Add bow')),

      h('div', { class: 'section-title' }, 'Arrow sets'),
      sets.length
        ? h('ul', { class: 'list' }, sets.map((s) => h('li', {}, h('a', { href: 'javascript:void 0', onclick: () => editSet(s) },
            h('div', { class: 'main' }, h('strong', {}, s.name), h('small', {}, `${s.count} arrows · ⌀ ${s.diameter} mm`)), h('span', { class: 'chev' }, '›')))))
        : h('div', { class: 'empty card' }, 'No arrow sets yet.'),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: () => editSet({}) }, '+ Add arrow set')),
    );
  };

  const editBow = (bow) => {
    const name = h('input', { type: 'text', value: bow.name || '', placeholder: 'e.g. Hoyt Formula, 38 lbs' });
    const notes = h('input', { type: 'text', value: bow.notes || '', placeholder: 'Optional: limbs, brace height …' });
    let type = bow.type || 'recurve';
    const types = h('div', { class: 'radio-list' }, BOW_TYPES.map(([v, t]) =>
      h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'bowtype', value: v, checked: v === type, onchange: () => (type = v) }), h('span', {}, t))));
    wrap.replaceChildren(
      h('div', { class: 'card' }, h('h3', {}, bow.id ? 'Edit bow' : 'New bow'), field('Name', name),
        h('div', { class: 'field' }, h('span', { class: 'small muted' }, 'Bow type'), types),
        field('Notes', notes),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn primary', onclick: () => {
            if (!name.value.trim()) return toast('Enter a name');
            store.save('bows', { ...bow, name: name.value.trim(), notes: notes.value.trim(), type });
            draw();
          } }, 'Save'),
          h('button', { class: 'btn', onclick: draw }, 'Cancel'),
        ),
        bow.id ? h('button', { class: 'btn danger block', style: 'margin-top:10px', onclick: () => { if (confirmDelete(bow.name)) { store.remove('bows', bow.id); draw(); } } }, 'Delete bow') : null,
      ),
    );
    name.focus();
  };

  const editSet = (set) => {
    const name = h('input', { type: 'text', value: set.name || '', placeholder: 'e.g. X10 470' });
    const count = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 24, value: set.count ?? 12 });
    const dia = h('input', { type: 'number', inputmode: 'decimal', step: '0.1', min: 3, max: 12, value: set.diameter ?? 5.5 });
    wrap.replaceChildren(
      h('div', { class: 'card' }, h('h3', {}, set.id ? 'Edit arrow set' : 'New arrow set'),
        field('Name', name),
        h('div', { class: 'grid2' },
          field('Number of arrows', count),
          field('Shaft diameter (mm)', dia, 'Used for line-cutter scoring')),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn primary', onclick: () => {
            if (!name.value.trim()) return toast('Enter a name');
            store.save('arrowsets', { ...set, name: name.value.trim(), count: Math.max(1, Math.min(24, num(count.value, 12))), diameter: num(dia.value, 5.5) });
            draw();
          } }, 'Save'),
          h('button', { class: 'btn', onclick: draw }, 'Cancel'),
        ),
        set.id ? h('button', { class: 'btn danger block', style: 'margin-top:10px', onclick: () => { if (confirmDelete(set.name)) { store.remove('arrowsets', set.id); draw(); } } }, 'Delete arrow set') : null,
      ),
    );
    name.focus();
  };

  draw();
}

// ---------------- boot ----------------
settingsBtn.addEventListener('click', () => navigate('settings'));
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed', e));
}
