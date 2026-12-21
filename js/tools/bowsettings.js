// Bow settings saved with each scoring session (sight, stabilizers, barebow weights),
// so sessions can be compared later to find what works best.
import { h, num, field } from '../ui.js';
import { store } from '../store.js';

const SIGHT = [
  ['sightUD', 'Up / down', 'Elevation – the sight mark'],
  ['sightLR', 'Left / right', 'Windage'],
  ['sightIO', 'In / out', 'Extension – how far the sight bar is out'],
];
const STAB = [
  ['stabAngle', 'Rear angle (°)', 'Angle of the rear rods (V-bar)'],
  ['frontWeight', 'Front weight (g)', 'Weight on the long rod'],
  ['rearWeight', 'Rear weight (g)', 'Total weight on the rear rods'],
];
const BB_PLACES = ['Bottom of riser', 'Top of riser', 'Top and bottom', 'Inside the riser', 'Low on the riser face'];

/** Which groups of settings a bow type has. */
export function tuneGroups(type) {
  if (type === 'compound' || type === 'recurve' || !type) return ['sight', 'stab'];
  if (type === 'barebow') return ['weight'];
  return [];
}

const has = (v) => v !== undefined && v !== null && v !== '';

/** Short one-line summary, e.g. "Sight 5.2 / 1.5 / 3 · Rear 35° · Front 180 g · Rear 240 g". */
export function tuneText(tune, type) {
  if (!tune) return '';
  const g = tuneGroups(type);
  const parts = [];
  if (g.includes('sight') && SIGHT.some(([k]) => has(tune[k]))) {
    parts.push(`Sight ${SIGHT.map(([k]) => (has(tune[k]) ? tune[k] : '–')).join(' / ')}`);
  }
  if (g.includes('stab')) {
    if (has(tune.stabAngle)) parts.push(`Angle ${tune.stabAngle}°`);
    if (has(tune.frontWeight)) parts.push(`Front ${tune.frontWeight} g`);
    if (has(tune.rearWeight)) parts.push(`Rear ${tune.rearWeight} g`);
  }
  if (g.includes('weight') && (has(tune.bbWeight) || has(tune.bbPlace))) {
    parts.push([has(tune.bbWeight) ? `Weight ${tune.bbWeight} g` : 'Weight', tune.bbPlace ? tune.bbPlace.toLowerCase() : ''].filter(Boolean).join(', '));
  }
  if (tune.notes) parts.push(tune.notes);
  return parts.join(' · ');
}

/** Settings used the last time this bow was shot (newest session first). */
export function tuneFromLast(bowId, exceptId) {
  if (!bowId) return {};
  const prev = store.list('scoreSessions')
    .filter((s) => s.bowId === bowId && s.id !== exceptId && s.tune && Object.keys(s.tune).length)
    .sort((a, b) => (b.created || '').localeCompare(a.created || ''))[0];
  return prev ? JSON.parse(JSON.stringify(prev.tune)) : {};
}

/**
 * The bow settings page. `ss` is the session (or the unsaved draft of a new one);
 * onSave() is called after every change.
 */
export function renderTune(root, ss, onSave, backHref) {
  const bow = ss.bowId ? store.find('bows', ss.bowId) : null;
  if (!bow) {
    root.append(h('div', { class: 'empty card' }, 'Select a bow for the session first.'), h('a', { class: 'btn primary block', href: backHref }, 'Back'));
    return;
  }
  const type = bow.type || 'recurve';
  ss.tune = ss.tune || {};
  const groups = tuneGroups(type);
  const inputs = [];

  const numIn = (key) => {
    const el = h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: has(ss.tune[key]) ? ss.tune[key] : '' });
    el.addEventListener('input', () => {
      const v = num(el.value);
      if (v == null) delete ss.tune[key];
      else ss.tune[key] = v;
      changed();
    });
    inputs.push([key, el]);
    return el;
  };
  const changed = () => {
    ss.tuneEdited = true;
    summary.textContent = tuneText(ss.tune, type) || 'Nothing entered yet.';
    onSave();
  };
  const summary = h('p', { class: 'small', style: 'margin:0' }, tuneText(ss.tune, type) || 'Nothing entered yet.');

  const cards = [];
  if (groups.includes('sight')) {
    cards.push(h('div', { class: 'card' }, h('h3', {}, 'Sight'),
      SIGHT.map(([k, l, hint]) => field(l, numIn(k), hint))));
  }
  if (groups.includes('stab')) {
    cards.push(h('div', { class: 'card' }, h('h3', {}, 'Stabilizers'),
      STAB.map(([k, l, hint]) => field(l, numIn(k), hint))));
  }
  if (groups.includes('weight')) {
    const place = h('input', { type: 'text', value: ss.tune.bbPlace || '', placeholder: 'e.g. Bottom of riser' });
    place.setAttribute('list', 'bbplaces');
    place.addEventListener('input', () => {
      const v = place.value.trim();
      if (v) ss.tune.bbPlace = v;
      else delete ss.tune.bbPlace;
      changed();
    });
    inputs.push(['bbPlace', place]);
    cards.push(h('div', { class: 'card' }, h('h3', {}, 'Weights'),
      field('Weight (g)', numIn('bbWeight'), 'Total weight added to the bow'),
      field('Placement', place, 'Where the weight sits'),
      h('datalist', { id: 'bbplaces' }, BB_PLACES.map((p) => h('option', { value: p })))));
  }
  if (!groups.length) {
    cards.push(h('p', { class: 'muted small' }, `A ${type} has no sight or stabilizer settings – use the notes for anything you want to remember.`));
  }
  const notes = h('textarea', { rows: 2, placeholder: 'Optional: anything else, e.g. clicker position, tiller, brace height' });
  notes.value = ss.tune.notes || '';
  notes.addEventListener('input', () => {
    const v = notes.value.trim();
    if (v) ss.tune.notes = v;
    else delete ss.tune.notes;
    changed();
  });
  inputs.push(['notes', notes]);
  cards.push(h('div', { class: 'card' }, field('Notes', notes)));

  const fill = (t) => {
    ss.tune = t;
    for (const [k, el] of inputs) el.value = has(t[k]) ? t[k] : '';
    changed();
  };

  root.append(
    h('p', { class: 'muted small', style: 'margin:0 2px 10px' },
      `${bow.name} · ${type[0].toUpperCase() + type.slice(1)}. Saved with this session. Your next session with this bow starts with these values.`),
    h('div', { class: 'card', style: 'padding:10px 14px' }, summary),
    ...cards,
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', onclick: () => fill(tuneFromLast(ss.bowId, ss.id)) }, 'Use last session’s values'),
      h('button', { type: 'button', class: 'btn', onclick: () => fill({}) }, 'Clear')),
    h('a', { class: 'btn primary block', style: 'margin-top:10px', href: backHref }, 'Done'),
  );
}

