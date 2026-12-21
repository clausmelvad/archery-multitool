import { h, toast, todayISO, fmtDate, num, fmt, mean, field, select, confirmDelete, seg } from '../ui.js';
import { store } from '../store.js';
import { createTarget, layout, scoreAt, nearestSpot, usesInnerTen, migrateVegas, ringColor, FACE_TYPES, FACE_SIZES } from '../target.js';
import { renderTune, tuneText, tuneFromLast } from './bowsettings.js';

const COL = 'scoreSessions';
const MAX_ENDS = 200;
const WEATHER = ['Sunny', 'Partly cloudy', 'Overcast', 'Light rain', 'Heavy rain', 'Snow', 'Fog', 'Indoor'];
const WIND = ['Calm', 'Light (1–3 m/s)', 'Moderate (4–7 m/s)', 'Strong (8+ m/s)', 'Gusty'];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>`;

// ---------- helpers ----------
export const BOW_TYPES = [['recurve', 'Recurve'], ['compound', 'Compound'], ['barebow', 'Barebow'], ['traditional', 'Traditional'], ['longbow', 'Longbow']];
export const lay = (ss) => layout(ss.face, ss.size);
// compound + indoor face: only the inner 10 counts (cached per session object)
const innerTen = (ss) => {
  if (ss._inner === undefined) {
    const bow = ss.bowId ? store.find('bows', ss.bowId) : null;
    Object.defineProperty(ss, '_inner', { value: usesInnerTen(bow?.type, ss.size), writable: true, enumerable: false, configurable: true });
  }
  return ss._inner;
};
// shaft diameter: the arrow set's current value (so editing the set updates scoring)
export const shaftDiameter = (ss) => {
  if (ss._dia === undefined) {
    const set = ss.arrowSetId ? store.find('arrowsets', ss.arrowSetId) : null;
    Object.defineProperty(ss, '_dia', { value: set?.diameter || ss.diameter || 5.5, writable: true, enumerable: false, configurable: true });
  }
  return ss._dia;
};
export const scoreOf = (ss, a) => scoreAt(lay(ss), a.x, a.y, shaftDiameter(ss), innerTen(ss));
const endScores = (ss, end) => end.map((a) => ({ ...a, s: scoreOf(ss, a) }));
const sortDesc = (arr) => [...arr].sort((a, b) => b.s.value - a.s.value || (b.s.label === 'X') - (a.s.label === 'X'));
const endSum = (ss, end) => end.reduce((t, a) => t + scoreOf(ss, a).value, 0);
export const sessionTotal = (ss) => ss.ends.reduce((t, e) => t + endSum(ss, e), 0);
export const arrowCount = (ss) => ss.ends.reduce((t, e) => t + e.length, 0);
const chip = (label, extra = '') => h('span', { class: `chip s-${label.toLowerCase()} ${extra}` }, label);
export const faceText = (ss) => `${ss.size} cm ${ss.face === 'full' ? 'face' : ss.face === 'vertical' ? 'vertical triple' : 'Vegas triple'}`;

function getSession(id) {
  const ss = store.find(COL, id);
  if (!ss) return null;
  if (!Array.isArray(ss.ends) || !ss.ends.length) ss.ends = [[]];
  if (migrateVegas(ss)) store.save(COL, ss);
  return ss;
}
const save = (ss) => store.save(COL, ss);
export const avgPerArrow = (ss) => { const n = arrowCount(ss); return n ? sessionTotal(ss) / n : null; };
export const bowTypeOf = (ss) => (ss.bowId ? store.find('bows', ss.bowId)?.type : null) || 'recurve';

/**
 * Every scored arrow of a session, end by end, with its position relative to the centre of the
 * spot it hit, in ring widths (so faces of different sizes can be compared): nx > 0 is right, ny > 0 is low.
 */
export function scoredEnds(ss) {
  const L = lay(ss);
  return ss.ends.filter((e) => e.length).map((e) => e.map((a) => {
    const sc = scoreOf(ss, a);
    const sp = L.spots[sc.spot];
    return { x: a.x, y: a.y, n: a.n, s: sc, spot: sc.spot, nx: (a.x - sp.x) / L.ringW, ny: (a.y - sp.y) / L.ringW };
  }));
}

// unsaved new session while its bow settings page is open
let draft = null;

// ---------- views ----------
function renderList(root, ctx) {
  draft = null;
  const sessions = store.list(COL);
  const listBox = h('div');
  const sorters = {
    date: (a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || '').localeCompare(a.created || ''),
    name: (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base', numeric: true }) || sorters.date(a, b),
    avg: (a, b) => (avgPerArrow(b) ?? -1) - (avgPerArrow(a) ?? -1) || sorters.date(a, b),
  };
  const draw = (by) => {
    const list = [...sessions].sort(sorters[by] || sorters.date);
    listBox.replaceChildren(h('ul', { class: 'list' }, list.map((ss) => {
      const n = arrowCount(ss);
      return h('li', {}, h('a', { href: `#/score/${ss.id}${ss.done ? '/summary' : ''}` },
        h('div', { class: 'main' },
          h('strong', {}, ss.name || 'Session'),
          h('small', {}, [fmtDate(ss.date), `${ss.distance} m`, faceText(ss)].filter(Boolean).join(' · '))),
        h('div', { class: 'side' }, h('b', {}, sessionTotal(ss)),
          h('div', { class: 'small muted' }, n ? `${n} arrows · ${fmt(sessionTotal(ss) / n, 2)}` : '0 arrows')),
        h('span', { class: 'chev' }, '›')));
    })));
  };
  const sortBy = store.get('scoreSort', 'date');
  root.append(
    h('a', { class: 'btn primary block', href: '#/score/new' }, '+ New session'),
    sessions.length > 1 ? h('a', { class: 'btn block', style: 'margin-top:8px', href: '#/analyze' }, '📈 Analyze sessions') : '',
    h('div', { class: 'section-title' }, 'Sessions'),
  );
  if (!sessions.length) {
    root.append(h('div', { class: 'empty card' }, 'No sessions yet. Start one and drag your arrows onto the target face.'));
    return;
  }
  root.append(
    h('div', { class: 'row tight', style: 'gap:8px;align-items:center;margin-bottom:2px' },
      h('span', { class: 'small muted' }, 'Sort by'),
      h('div', { style: 'flex:1' }, seg([['date', 'Date'], ['name', 'Name'], ['avg', 'Score / arrow']], sortBy, (v) => { store.set('scoreSort', v); draw(v); }))),
    listBox,
  );
  draw(sortBy);
}

// A new session starts with the setup of the most recent session (same bow, arrows, face,
// distance, weather …) – archers often shoot several sessions in a row under the same conditions.
function newSessionFromLast() {
  const fresh = {
    name: '', date: todayISO(), bowId: '', arrowSetId: '', numbered: false, perEnd: 6,
    face: 'full', size: 122, distance: 70, weather: WEATHER[0], wind: WIND[0], ends: [[]], current: 0, layoutVersion: 2,
  };
  const last = store.list(COL).sort((a, b) => (b.created || '').localeCompare(a.created || ''))[0];
  if (!last) return fresh;
  const keep = ['bowId', 'arrowSetId', 'numbered', 'perEnd', 'face', 'size', 'distance', 'weather', 'wind', 'diameter', 'arrowCount'];
  for (const k of keep) if (last[k] !== undefined && last[k] !== '') fresh[k] = last[k];
  // equipment that has been deleted since is not carried over
  if (fresh.bowId && !store.find('bows', fresh.bowId)) fresh.bowId = '';
  if (fresh.arrowSetId && !store.find('arrowsets', fresh.arrowSetId)) fresh.arrowSetId = '';
  // keep a name the archer typed; an automatic "70 m · 20 Dec 2026" name gets today's date instead
  if (last.name && last.name !== `${last.distance} m · ${fmtDate(last.date)}`) fresh.name = last.name;
  fresh.tune = tuneFromLast(fresh.bowId);
  fresh.fromLast = true;
  return fresh;
}

function renderSetup(root, ctx, existing) {
  const ss = existing || draft || newSessionFromLast();
  if (!existing) draft = ss;
  const locked = existing && arrowCount(existing) > 0; // face geometry can't change once arrows are placed

  const name = h('input', { type: 'text', value: ss.name, placeholder: 'e.g. 70 m practice' });
  const date = h('input', { type: 'date', value: ss.date });

  const bowSel = h('select');
  const setSel = h('select');
  const fillBows = (val) => {
    bowSel.replaceChildren(h('option', { value: '' }, '— Select bow —'), ...store.list('bows').map((b) => h('option', { value: b.id }, b.name)), h('option', { value: '__new' }, '+ Add new bow…'));
    bowSel.value = val || '';
  };
  const fillSets = (val) => {
    setSel.replaceChildren(h('option', { value: '' }, '— Select arrows —'), ...store.list('arrowsets').map((a) => h('option', { value: a.id }, `${a.name} (${a.count})`)), h('option', { value: '__new' }, '+ Add new arrow set…'));
    setSel.value = val || '';
  };
  fillBows(ss.bowId);
  fillSets(ss.arrowSetId);
  const bowType = h('select', {}, BOW_TYPES.map(([v, t]) => h('option', { value: v }, t)));
  const bowTypeField = field('Bow type', bowType);
  const innerHint = h('p', { class: 'muted small', style: 'margin:-4px 0 10px' });
  const tuneLine = h('small');
  const tuneBtn = h('ul', { class: 'list', style: 'margin:0 0 14px' }, h('li', {}, h('a', { href: 'javascript:void 0', onclick: () => {
    if (!store.find('bows', bowSel.value)) return toast('Select a bow first');
    collect();
    ctx.navigate(existing ? `score/${ss.id}/bow` : 'score/new/bow');
  } }, h('div', { class: 'main' }, h('strong', {}, 'Bow settings'), tuneLine), h('span', { class: 'chev' }, '›'))));
  const syncTune = () => {
    const bow = store.find('bows', bowSel.value);
    tuneLine.textContent = !bow ? 'Select a bow first' : tuneText(ss.tune, bow.type || 'recurve') || 'Sight, stabilizers, weights – tap to add';
  };
  const syncBowType = () => {
    const bow = store.find('bows', bowSel.value);
    bowTypeField.hidden = !bow;
    if (bow) bowType.value = bow.type || 'recurve';
    const sizeNow = Number(size?.value || ss.size);
    innerHint.textContent = bow && usesInnerTen(bow.type, sizeNow) ? 'Compound on an indoor face: only the inner 10 (X) scores 10.' : '';
  };
  bowType.addEventListener('change', () => {
    const bow = store.find('bows', bowSel.value);
    if (bow) store.save('bows', { ...bow, type: bowType.value });
    delete ss._inner;
    syncBowType();
  });
  bowSel.addEventListener('change', () => { delete ss._inner; setTimeout(() => { syncBowType(); syncTune(); }); });
  bowSel.addEventListener('change', () => {
    if (existing || ss.tuneEdited || bowSel.value === '__new') return;
    ss.tune = tuneFromLast(bowSel.value);
  });
  bowSel.addEventListener('change', () => {
    if (bowSel.value !== '__new') return onChange();
    const n = prompt('Name of the bow');
    if (n && n.trim()) fillBows(store.save('bows', { name: n.trim(), notes: '', type: 'recurve' }).id);
    else fillBows(ss.bowId);
    onChange();
  });
  // diameter of the selected arrow set (editable here, saved on the set)
  const diaIn = h('input', { type: 'number', inputmode: 'decimal', step: '0.1', min: 3, max: 12 });
  const diaField = field('Shaft diameter (mm)', diaIn, 'Used for line cutters: an arrow touching a line scores the higher ring.');
  const syncDia = () => {
    const set = store.find('arrowsets', setSel.value);
    diaField.hidden = !set;
    if (set) diaIn.value = set.diameter ?? 5.5;
  };
  diaIn.addEventListener('change', () => {
    const set = store.find('arrowsets', setSel.value);
    const v = num(diaIn.value);
    if (!set || v == null || v < 3 || v > 12) return toast('Enter a diameter between 3 and 12 mm');
    store.save('arrowsets', { ...set, diameter: v });
    delete ss._dia;
    onChange();
  });
  // inline form for a new arrow set
  const nsName = h('input', { type: 'text', placeholder: 'e.g. X10 470' });
  const nsCount = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 24, value: 12 });
  const nsDia = h('input', { type: 'number', inputmode: 'decimal', step: '0.1', min: 3, max: 12, value: 5.5 });
  const newSetCard = h('div', { class: 'card inset', hidden: true },
    h('h3', {}, 'New arrow set'),
    field('Name', nsName),
    h('div', { class: 'grid2' }, field('Number of arrows', nsCount), field('Shaft diameter (mm)', nsDia)),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => {
        const nm = nsName.value.trim();
        const d = num(nsDia.value);
        if (!nm) return toast('Enter a name');
        if (d == null || d < 3 || d > 12) return toast('Enter a diameter between 3 and 12 mm');
        const saved = store.save('arrowsets', { name: nm, count: Math.max(1, Math.min(24, Math.round(num(nsCount.value, 12)))), diameter: d });
        newSetCard.hidden = true;
        fillSets(saved.id);
        delete ss._dia;
        syncDia();
        onChange();
      } }, 'Save arrow set'),
      h('button', { type: 'button', class: 'btn', onclick: () => { newSetCard.hidden = true; fillSets(ss.arrowSetId); syncDia(); } }, 'Cancel')));
  setSel.addEventListener('change', () => {
    if (setSel.value === '__new') {
      newSetCard.hidden = false;
      nsName.value = '';
      nsName.focus();
      return;
    }
    newSetCard.hidden = true;
    delete ss._dia;
    syncDia();
    onChange();
  });

  const numbered = h('input', { type: 'checkbox', checked: ss.numbered, style: 'width:24px;height:24px' });
  const perEnd = select([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], ss.perEnd);
  const face = select(Object.entries(FACE_TYPES), ss.face);
  const size = h('select');
  const fillSizes = () => {
    const sizes = FACE_SIZES[face.value];
    const cur = sizes.includes(Number(size.value || ss.size)) ? Number(size.value || ss.size) : sizes[0];
    size.replaceChildren(...sizes.map((x) => h('option', { value: x }, `${x} cm`)));
    size.value = cur;
  };
  fillSizes();
  const distance = h('input', { type: 'number', inputmode: 'decimal', min: 1, max: 150, value: ss.distance });
  const distList = h('datalist', { id: 'dists' }, [18, 25, 30, 40, 50, 60, 70, 90].map((d) => h('option', { value: d })));
  distance.setAttribute('list', 'dists');
  const weather = select(WEATHER, ss.weather);
  const wind = select(WIND, ss.wind);

  const syncTriple = () => {
    const triple = face.value !== 'full';
    if (triple) perEnd.value = 3;
    perEnd.disabled = triple || locked;
  };
  face.addEventListener('change', () => {
    fillSizes();
    syncTriple();
    if (face.value !== 'full' && Number(distance.value) > 30) distance.value = 18;
    onChange();
  });
  if (locked) [face, size].forEach((x) => (x.disabled = true));
  syncTriple();
  syncBowType();
  syncTune();
  syncDia();
  size.addEventListener('change', syncBowType);

  const collect = () => {
    const set = store.find('arrowsets', setSel.value);
    Object.assign(ss, {
      name: name.value.trim(),
      date: date.value || todayISO(),
      bowId: bowSel.value === '__new' ? '' : bowSel.value,
      arrowSetId: setSel.value === '__new' ? '' : setSel.value,
      numbered: numbered.checked,
      perEnd: face.value !== 'full' ? 3 : Number(perEnd.value),
      face: face.value,
      size: Number(size.value),
      distance: num(distance.value, ss.distance),
      weather: weather.value,
      wind: wind.value,
      arrowCount: set ? set.count : Number(perEnd.value),
      diameter: set ? set.diameter : ss.diameter || 5.5,
    });
  };
  // editing an existing session saves as you go
  const onChange = () => {
    if (!existing) return;
    collect();
    save(ss);
  };
  [name, date, numbered, perEnd, size, distance, weather, wind].forEach((el) => el.addEventListener('change', onChange));
  name.addEventListener('input', onChange);

  root.append(
    ss.fromLast ? h('p', { class: 'muted small', style: 'margin:0 2px 10px' }, 'Set up like your last session – just change what is different today.') : '',
    h('div', { class: 'card' },
      field('Session name', name),
      field('Date', date),
      field('Bow', bowSel),
      bowTypeField,
      innerHint,
      tuneBtn,
      field('Arrows', setSel),
      newSetCard,
      diaField,
      h('label', { class: 'row tight', style: 'gap:12px;margin:4px 0 14px;font-size:15px' }, numbered, h('span', { style: 'flex:1;min-width:0' }, 'Shoot numbered arrows (plot each arrow number)')),
      h('div', { class: 'grid2' }, field('Target face', face), field('Face size', size)),
      h('div', { class: 'grid2' }, field('Arrows per end', perEnd, face.value !== 'full' ? 'Triple face: 1 arrow per spot' : null), field('Distance (m)', distance)),
      distList,
      h('div', { class: 'grid2' }, field('Weather', weather), field('Wind', wind)),
      locked ? h('p', { class: 'muted small' }, 'Face type and size are locked because arrows have been scored.') : null,
    ),
    existing
      ? h('a', { class: 'btn primary block', href: `#/score/${ss.id}` }, 'Back to scoring')
      : h('button', { class: 'btn primary block', onclick: () => {
          collect();
          delete ss.fromLast;
          delete ss.tuneEdited;
          draft = null;
          if (!ss.name) ss.name = `${ss.distance} m · ${fmtDate(ss.date)}`;
          const saved = save(ss);
          ctx.navigate(`score/${saved.id}`, { replace: true });
        } }, 'Start scoring'),
  );
}

function renderScoring(root, ctx, ss) {
  ctx.setTitle(ss.name || 'Scoring');
  ctx.setBack('score');
  if (ss.current == null || ss.current >= ss.ends.length) ss.current = ss.ends.length - 1;

  const info = h('div', { class: 'row', style: 'margin-bottom:8px' });
  const target = createTarget({
    kind: ss.face, size: ss.size, interactive: true, diameter: shaftDiameter(ss),
    onPlace: (key, x, y) => place(key, x, y),
    onRemove: (key) => { cur().splice(cur().findIndex((a) => a.k === key), 1); commit(); },
  });
  const tray = h('div', { class: 'arrow-chips', style: 'justify-content:center;margin:6px 0 4px' });
  const trayHint = h('p', { class: 'muted small center', style: 'margin:0 0 8px' });
  const endBox = h('div', { class: 'card', style: 'padding:10px 14px' });
  const nav = h('div', { class: 'btn-row' });
  const actions = h('div', { class: 'btn-row' });
  const photoRow = h('div', { style: 'margin-top:10px' });

  root.append(info, target.el, tray, trayHint, endBox, nav, actions, photoRow);

  const cur = () => ss.ends[ss.current];
  const keyLabel = (a) => (a.n != null ? String(a.n) : '');

  function place(key, x, y) {
    const end = cur();
    const existing = end.find((a) => a.k === key);
    if (ss.face !== 'full') {
      const spot = nearestSpot(lay(ss), x, y).index;
      const clash = end.find((a) => a.k !== key && nearestSpot(lay(ss), a.x, a.y).index === spot);
      if (clash) {
        toast(`One arrow per spot – ${lay(ss).labels[spot].toLowerCase()} spot already has an arrow`);
        return draw();
      }
    }
    if (existing) Object.assign(existing, { x, y });
    else {
      if (end.length >= ss.perEnd) {
        toast(`This end already has ${ss.perEnd} arrows`);
        return draw();
      }
      const n = key.startsWith('n') ? Number(key.slice(1)) : null;
      end.push({ k: key, n, x, y });
    }
    commit();
  }

  function commit() {
    save(ss);
    draw();
  }

  function draw() {
    const end = cur();
    const scored = endScores(ss, end);
    target.setArrows(scored.map((a) => ({ key: a.k, label: keyLabel(a), x: a.x, y: a.y })));

    // tray: arrows not yet placed in this end
    let free = [];
    if (ss.numbered) {
      const used = new Set(end.map((a) => a.n));
      const total = ss.arrowCount || ss.perEnd;
      for (let n = 1; n <= total; n++) if (!used.has(n)) free.push({ key: 'n' + n, label: String(n) });
    } else {
      const used = new Set(end.map((a) => a.k));
      for (let i = 0; i < ss.perEnd; i++) if (!used.has('s' + i)) free.push({ key: 's' + i, label: '' });
    }
    const full = end.length >= ss.perEnd;
    tray.replaceChildren(
      ...(full ? [] : free).map((f) => {
        const c = h('span', { class: 'chip', style: `background:transparent;color:${ringColor()};border:3px solid ${ringColor()};min-width:44px;height:44px;border-radius:50%;touch-action:none;cursor:grab;font-weight:800` }, f.label || '➶');
        c.addEventListener('touchstart', (e) => target.dragFromTray(f.key, f.label, e), { passive: false });
        c.addEventListener('mousedown', (e) => target.dragFromTray(f.key, f.label, e));
        return c;
      }),
    );
    trayHint.textContent = full
      ? 'End complete. Drag an arrow to move it, or off the face to remove it.'
      : end.length
        ? `${ss.perEnd - end.length} arrow(s) left. Drag them onto the face.`
        : 'Drag your arrows onto the face. Pinch to zoom.';

    const sum = endSum(ss, end);
    const total = sessionTotal(ss);
    const runTotal = ss.ends.slice(0, ss.current + 1).reduce((t, e) => t + endSum(ss, e), 0);
    info.replaceChildren(
      h('div', { class: 'small muted' }, `${ss.distance} m · ${faceText(ss)}`),
      h('div', { class: 'small', style: 'text-align:right;font-weight:600' }, `End ${ss.current + 1} of ${ss.ends.length}`),
    );
    endBox.replaceChildren(
      h('div', { class: 'row' },
        h('div', { class: 'arrow-chips' }, sortDesc(scored).map((a) => chip(a.s.label)), ...Array.from({ length: Math.max(0, ss.perEnd - end.length) }, () => chip('·', 'ghost'))),
      ),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('div', {}, h('span', { class: 'muted small' }, 'End '), h('b', { style: 'font-size:20px' }, sum)),
        h('div', { style: 'text-align:center' }, h('span', { class: 'muted small' }, 'After this end '), h('b', { style: 'font-size:20px' }, runTotal)),
        h('div', { style: 'text-align:right' }, h('span', { class: 'muted small' }, 'Total '), h('b', { style: 'font-size:20px;color:var(--accent)' }, total)),
      ),
    );

    const last = ss.current === ss.ends.length - 1;
    nav.replaceChildren(
      h('button', { class: 'btn', disabled: ss.current === 0, onclick: () => { ss.current--; target.resetZoom(); commit(); } }, '‹ Prev'),
      last
        ? h('button', { class: 'btn primary', disabled: ss.ends.length >= MAX_ENDS, onclick: () => {
            if (!cur().length) return toast('Score this end first');
            ss.ends.push([]);
            ss.current = ss.ends.length - 1;
            target.resetZoom();
            commit();
          } }, ss.ends.length >= MAX_ENDS ? 'Max 200 ends' : '+ New end')
        : h('button', { class: 'btn', onclick: () => { ss.current++; target.resetZoom(); commit(); } }, 'Next ›'),
    );
    photoRow.replaceChildren(
      h('a', { class: 'btn block', href: `#/autoscore/${ss.id}` }, '📷 Score next end from photos ', h('span', { class: 'beta' }, 'BETA')),
    );
    actions.replaceChildren(
      h('button', { class: 'btn danger', onclick: () => {
        if (!confirmDelete(`end ${ss.current + 1}`)) return;
        ss.ends.splice(ss.current, 1);
        if (!ss.ends.length) ss.ends = [[]];
        ss.current = Math.min(ss.current, ss.ends.length - 1);
        commit();
      } }, 'Delete end'),
      h('a', { class: 'btn ghost', href: `#/score/${ss.id}/setup` }, 'Details'),
      h('button', { class: 'btn primary', onclick: () => {
        ss.done = true;
        save(ss);
        ctx.navigate(`score/${ss.id}/summary`);
      } }, 'Done'),
    );
  }
  draw();
  return () => target.destroy();
}

function offsetText(p) {
  if (!p) return '';
  const hz = Math.abs(p.x) < 0.05 ? 'centred' : `${fmt(Math.abs(p.x), 1)} cm ${p.x > 0 ? 'right' : 'left'}`;
  const vt = Math.abs(p.y) < 0.05 ? 'centred' : `${fmt(Math.abs(p.y), 1)} cm ${p.y > 0 ? 'low' : 'high'}`;
  return `Average impact: ${hz}, ${vt}`;
}

function renderSummary(root, ctx, ss) {
  ctx.setTitle(ss.name || 'Summary');
  ctx.setBack('score');
  const L = lay(ss);
  const ends = ss.ends.filter((e) => e.length);
  const all = ends.flatMap((e) => endScores(ss, e));
  const total = all.reduce((t, a) => t + a.s.value, 0);
  const targets = [];

  const bow = store.find('bows', ss.bowId);
  const set = store.find('arrowsets', ss.arrowSetId);

  // --- header stats ---
  root.append(
    h('p', { class: 'muted small', style: 'margin:0 0 10px' },
      [fmtDate(ss.date), `${ss.distance} m`, faceText(ss), bow?.name, set?.name, ss.weather, ss.wind && `wind ${ss.wind.toLowerCase()}`].filter(Boolean).join(' · ')),
    bow && tuneText(ss.tune, bow.type || 'recurve')
      ? h('p', { class: 'small', style: 'margin:-4px 0 10px' }, h('span', { class: 'muted' }, 'Bow settings: '), tuneText(ss.tune, bow.type || 'recurve'))
      : '',
    h('div', { class: 'stats' },
      stat(total, 'Total'),
      stat(all.length ? fmt(total / all.length, 2) : '–', 'Avg / arrow'),
      stat(all.filter((a) => a.s.label === 'X').length, 'X'),
      stat(all.filter((a) => a.s.value === 10).length, '10 + X'),
      stat(all.filter((a) => a.s.label === 'M').length, 'Misses'),
    ),
  );

  // --- score table ---
  let acc = 0;
  root.append(
    h('div', { class: 'section-title' }, 'Score table'),
    ends.length
      ? h('div', { class: 'card', style: 'padding:6px 12px' },
          h('div', { class: 'end-row', style: 'font-size:12px;color:var(--muted);text-transform:uppercase' }, h('span', {}, 'End'), h('span', {}, 'Arrows'), h('span', { style: 'text-align:right' }, 'Sum'), h('span', { style: 'text-align:right' }, 'Total')),
          ends.map((e, i) => {
            const sc = sortDesc(endScores(ss, e));
            const sum = sc.reduce((t, a) => t + a.s.value, 0);
            acc += sum;
            return h('div', { class: 'end-row' }, h('span', { class: 'n' }, i + 1), h('span', { class: 'chips' }, sc.map((a) => chip(a.s.label))), h('span', { class: 't' }, sum), h('span', { class: 'rt' }, acc));
          }))
      : h('div', { class: 'empty card' }, 'No arrows scored yet.'),
  );

  const addFace = (title, kind, pts, sub) => {
    const t = createTarget({ kind, size: ss.size, interactive: false, maxHeight: kind === 'full' || kind === 'spot' ? '70vh' : '60vh' });
    targets.push(t);
    t.setArrows(pts.map((p, i) => ({ key: i, x: p.x, y: p.y, small: true, fill: '#111', stroke: '#fff' })));
    const avg = pts.length ? { x: mean(pts.map((p) => p.x)), y: mean(pts.map((p) => p.y)) } : null;
    if (avg) t.setAverages([avg]);
    root.append(h('div', { class: 'card' }, h('h3', {}, title), t.el,
      h('p', { class: 'small', style: 'margin:6px 0 0' }, sub || ''),
      h('p', { class: 'small muted', style: 'margin:2px 0 0' }, offsetText(avg))));
  };
  const avgScore = (list) => (list.length ? fmt(list.reduce((t, a) => t + a.s.value, 0) / list.length, 2) : '–');

  if (all.length) {
    if (ss.face === 'full') {
      root.append(h('div', { class: 'section-title' }, 'All arrows'));
      addFace('All arrows', 'full', all, `${all.length} arrows · avg ${avgScore(all)} per arrow. Green dot = average impact.`);
    } else {
      // triple faces: map every arrow onto one spot, relative to the spot it hit
      const rel = all.map((a) => {
        const sp = L.spots[a.s.spot];
        return { ...a, x: a.x - sp.x, y: a.y - sp.y };
      });
      root.append(h('div', { class: 'section-title' }, 'All arrows (on one spot)'));
      addFace('All arrows', 'spot', rel, `${all.length} arrows · avg ${avgScore(all)} per arrow. Green dot = average impact.`);
      root.append(h('div', { class: 'section-title' }, 'By spot position'));
      L.labels.forEach((label, i) => {
        const list = rel.filter((a) => a.s.spot === i);
        addFace(`${label} spot`, 'spot', list, `${list.length} ${list.length === 1 ? 'arrow' : 'arrows'} · avg ${avgScore(list)} per arrow`);
      });
    }

    if (ss.numbered) {
      root.append(h('div', { class: 'section-title' }, 'By arrow number'));
      const nums = [...new Set(all.map((a) => a.n).filter((n) => n != null))].sort((a, b) => a - b);
      nums.forEach((n) => {
        let list = all.filter((a) => a.n === n);
        let kind = 'full';
        if (ss.face !== 'full') {
          kind = 'spot';
          list = list.map((a) => ({ ...a, x: a.x - L.spots[a.s.spot].x, y: a.y - L.spots[a.s.spot].y }));
        }
        addFace(`Arrow ${n}`, kind, list, `${list.length} ${list.length === 1 ? 'shot' : 'shots'} · avg ${avgScore(list)} per arrow`);
      });
    }
  }

  root.append(
    h('div', { class: 'btn-row', style: 'margin-top:8px' },
      h('button', { class: 'btn', onclick: () => { ss.done = false; save(ss); ctx.navigate(`score/${ss.id}`); } }, 'Edit scores'),
      h('a', { class: 'btn', href: `#/score/${ss.id}/setup` }, 'Details'),
    ),
    h('button', { class: 'btn danger block', style: 'margin-top:10px', onclick: () => {
      if (confirmDelete(`the session “${ss.name}”`)) { store.remove(COL, ss.id); ctx.navigate('score', { replace: true }); }
    } }, 'Delete session'),
  );
  return () => targets.forEach((t) => t.destroy());
}

const stat = (v, l) => h('div', { class: 'stat' }, h('b', {}, v), h('span', {}, l));

export default {
  id: 'score',
  title: 'Score Logger',
  short: 'Plot impacts on the target and score every end.',
  icon,
  render(root, [sub, view], ctx) {
    if (!sub) return renderList(root, ctx);
    if (sub === 'new') {
      if (view === 'bow') {
        ctx.setTitle('Bow settings');
        if (!draft) { ctx.navigate('score/new', { replace: true }); return; }
        return renderTune(root, draft, () => {}, '#/score/new');
      }
      ctx.setTitle('New session');
      return renderSetup(root, ctx, null);
    }
    const ss = getSession(sub);
    if (!ss) {
      root.append(h('div', { class: 'empty' }, 'Session not found.'));
      return;
    }
    if (view === 'setup') {
      ctx.setTitle('Session details');
      ctx.setBack(`score/${ss.id}${ss.done ? '/summary' : ''}`);
      return renderSetup(root, ctx, ss);
    }
    if (view === 'bow') {
      ctx.setTitle('Bow settings');
      ctx.setBack(`score/${ss.id}/setup`);
      return renderTune(root, ss, () => { delete ss.tuneEdited; save(ss); }, `#/score/${ss.id}/setup`);
    }
    if (view === 'summary') return renderSummary(root, ctx, ss);
    return renderScoring(root, ctx, ss);
  },
};
