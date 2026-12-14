import { h, num, fmt, field, select } from '../ui.js';
import { store } from '../store.js';

const KEY = 'sightCalc';
const AXCEL_FACTOR = 1.38;
const DIRS = [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right']];
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>`;

export default {
  id: 'sight',
  title: 'Sight Calculator',
  short: 'How far to move the sight to move your group.',
  icon,
  render(root) {
    const cfg = { D: 0.85, L: 70, R: 50, sight: 'other', dir: 'up', ...store.get(KEY, {}) };
    const numIn = (k, step) => h('input', { type: 'number', inputmode: 'decimal', step, min: 0, value: cfg[k] ?? '' });
    const D = numIn('D', 0.01);
    const L = numIn('L', 1);
    const R = numIn('R', 1);
    const sight = select([['other', 'Other sight'], ['axcel', `Axcel sight (× ${AXCEL_FACTOR})`]], cfg.sight);
    const dir = select(DIRS, cfg.dir);

    const out = h('div', { class: 'result' });
    const calc = () => {
      Object.assign(cfg, { D: num(D.value), L: num(L.value), R: num(R.value), sight: sight.value, dir: dir.value });
      store.set(KEY, cfg);
      if (!cfg.D || !cfg.L || cfg.R == null) {
        out.replaceChildren(h('div', { class: 'lbl' }, 'Fill in D, L and R.'));
        return;
      }
      const base = (cfg.R * cfg.D) / cfg.L;
      const S = cfg.sight === 'axcel' ? base * AXCEL_FACTOR : base;
      const sightDir = OPPOSITE[cfg.dir];
      out.replaceChildren(
        h('div', { class: 'lbl' }, 'S – move the sight'),
        h('div', { class: 'val' }, `${fmt(S, 2)} mm`),
        h('div', { style: 'font-weight:600;margin-top:2px' }, `Move the sight pin ${sightDir} to move the group ${cfg.dir}.`),
        h('div', { class: 'lbl', style: 'margin-top:8px' },
          `S = R × D / L = ${fmt(cfg.R, 0)} × ${cfg.D} / ${cfg.L} = ${fmt(base, 2)} mm` + (cfg.sight === 'axcel' ? ` × ${AXCEL_FACTOR} = ${fmt(S, 2)} mm` : '')),
      );
    };
    [D, L, R].forEach((el) => el.addEventListener('input', calc));
    [sight, dir].forEach((el) => el.addEventListener('change', calc));

    root.append(
      h('div', { class: 'card' },
        field('D – distance eye to sight (m)', D, 'Eye to sight pin, e.g. 0.85 m'),
        field('L – distance to target (m)', L),
        h('div', { class: 'grid2' },
          field('R – group must move (mm)', R),
          field('Group must move', dir)),
        field('Sight', sight),
      ),
      out,
      h('p', { class: 'muted small', style: 'margin-top:14px' }, 'Rule of thumb: the sight pin follows the arrows. If the group is low, the sight moves down; if it is left, the sight moves left.'),
    );
    calc();
  },
};
