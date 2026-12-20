import { h, num, fmt, field, select } from '../ui.js';
import { store } from '../store.js';

const KEY = 'focCalc';
// Recommended ranges (AMO/ATA standard formula), from Easton's charts
const RANGES = [
  ['target', 'Target (WA / Olympic style)', 11, 16],
  ['3d', '3D / field', 6, 12],
  ['hunting', 'Hunting', 10, 15],
];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h15"/><path d="M18 9l3 3-3 3"/><path d="M3 12l2-3M3 12l2 3"/><path d="M13 16l-2 4h4z"/></svg>`;

// Figure: where to measure L and B
const FIGURE = `
<svg viewBox="0 0 360 170" width="100%" role="img" aria-label="Arrow with measurements: L from the nock throat to the end of the shaft, B from the nock throat to the balance point">
  <defs>
    <marker id="foc-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1L9 5L0 9z" fill="currentColor"/></marker>
  </defs>
  <g fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.9">
    <line x1="22" y1="22" x2="22" y2="72" stroke-dasharray="3 3"/>
    <line x1="302" y1="22" x2="302" y2="72" stroke-dasharray="3 3"/>
    <line x1="24" y1="30" x2="300" y2="30" marker-start="url(#foc-ar)" marker-end="url(#foc-ar)"/>
    <line x1="162" y1="56" x2="162" y2="96" stroke-dasharray="2 3" opacity="0.6"/>
    <line x1="22" y1="127" x2="22" y2="140" stroke-dasharray="3 3"/>
    <line x1="203" y1="104" x2="203" y2="140" stroke-dasharray="3 3"/>
    <line x1="24" y1="132" x2="201" y2="132" marker-start="url(#foc-ar)" marker-end="url(#foc-ar)"/>
  </g>
  <text x="162" y="24" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">L = arrow length</text>
  <text x="162" y="52" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.75">L/2</text>
  <text x="112" y="152" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">B = balance point</text>
  <!-- shaft -->
  <rect x="29" y="78" width="273" height="6" rx="1" fill="#2b2f36" stroke="#8a929c" stroke-width="0.8"/>
  <!-- vanes: tall end towards the nock, sloping down towards the point -->
  <path d="M40 78 L42 63 Q58 64 86 78 Z" fill="#3d8fe0"/>
  <path d="M40 84 L42 99 Q58 98 86 84 Z" fill="#3d8fe0"/>
  <!-- nock: body on the shaft end with two ears and the string slot; the throat is the bottom of the slot -->
  <path d="M31 76.5 H19 Q12 76.5 11 79.2 H22 V82.8 H11 Q12 85.5 19 85.5 H31 Z" fill="#f2c230" stroke="#b8901c" stroke-width="0.6"/>
  <circle cx="22" cy="81" r="2" fill="#e5483f"/>
  <!-- target point (bullet shape) -->
  <path d="M302 78 H316 Q331 78 338 81 Q331 84 316 84 H302 Z" fill="#c9d1d9" stroke="#8a929c" stroke-width="0.8"/>
  <line x1="316" y1="78" x2="316" y2="84" stroke="#8a929c" stroke-width="0.6"/>
  <!-- balance point -->
  <path d="M203 85 L195 104 H211 Z" fill="#3fb874"/>
  <text x="22" y="102" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">nock</text>
  <text x="22" y="113" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">throat</text>
  <text x="302" y="102" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">end of</text>
  <text x="302" y="113" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">shaft</text>
  <text x="326" y="70" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">point</text>
  <text x="62" y="58" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">vanes</text>
</svg>`;

export default {
  id: 'foc',
  title: 'FOC Calculator',
  short: 'Front of centre: how far forward your arrow balances.',
  icon,
  render(root) {
    const cfg = { unit: 'in', L: 29, B: 18.5, use: 'target', ...store.get(KEY, {}) };
    const unit = select([['in', 'inches'], ['cm', 'cm']], cfg.unit);
    const use = select(RANGES.map(([v, t]) => [v, t]), cfg.use);
    const Lin = h('input', { type: 'number', inputmode: 'decimal', step: '0.05', min: 0, value: cfg.L });
    const Bin = h('input', { type: 'number', inputmode: 'decimal', step: '0.05', min: 0, value: cfg.B });
    const out = h('div', { class: 'result' });
    const lab = (t) => `${t} (${unit.value === 'in' ? 'inches' : 'cm'})`;
    const Lf = field(lab('L – arrow length'), Lin, 'From the nock throat (where the string sits) to the end of the shaft. Do not include the point.');
    const Bf = field(lab('B – balance point'), Bin, 'Complete arrow with point, nock and vanes. Balance it on an edge and measure from the nock throat.');

    const calc = () => {
      Object.assign(cfg, { unit: unit.value, L: num(Lin.value), B: num(Bin.value), use: use.value });
      store.set(KEY, cfg);
      Lf.firstChild.textContent = lab('L – arrow length');
      Bf.firstChild.textContent = lab('B – balance point');
      const [, useLabel, lo, hi] = RANGES.find((r) => r[0] === cfg.use);
      if (!cfg.L || cfg.B == null) {
        out.replaceChildren(h('div', { class: 'lbl' }, 'Enter L and B.'));
        return;
      }
      if (cfg.B > cfg.L) {
        out.replaceChildren(h('div', { class: 'lbl' }, 'The balance point should be shorter than the arrow length – check the measurements.'));
        return;
      }
      const foc = ((cfg.B - cfg.L / 2) / cfg.L) * 100;
      let verdict, color;
      if (foc < 0) { verdict = 'Negative FOC – the arrow is tail-heavy and will be unstable. Use a heavier point.'; color = 'var(--red)'; }
      else if (foc < lo) { verdict = `Below the ${lo}–${hi} % recommended for ${useLabel}. A heavier point (or lighter nock/vanes) raises FOC.`; color = 'var(--accent)'; }
      else if (foc > hi) { verdict = `Above the ${lo}–${hi} % recommended for ${useLabel}. A lighter point lowers FOC – note that more point weight also makes the arrow act weaker in spine.`; color = 'var(--accent)'; }
      else { verdict = `Within the ${lo}–${hi} % recommended for ${useLabel}.`; color = 'var(--green)'; }
      out.style.borderLeftColor = color;
      out.replaceChildren(
        h('div', { class: 'lbl' }, 'FOC'),
        h('div', { class: 'val' }, `${fmt(foc, 1)} %`),
        h('div', { style: 'font-weight:600;margin-top:2px' }, verdict),
        h('div', { class: 'lbl', style: 'margin-top:8px' }, `FOC = (B − L/2) / L × 100 = (${cfg.B} − ${fmt(cfg.L / 2, 2)}) / ${cfg.L} × 100`),
      );
    };
    [Lin, Bin].forEach((x) => x.addEventListener('input', calc));
    [unit, use].forEach((x) => x.addEventListener('change', calc));

    root.append(
      h('div', { class: 'card' }, h('h3', {}, 'Where to measure'), h('div', { html: FIGURE, style: 'color:var(--text)' })),
      h('div', { class: 'card' },
        h('div', { class: 'grid2' }, field('Unit', unit), field('Used for', use)),
        Lf, Bf),
      out,
      h('div', { class: 'card', style: 'margin-top:14px' },
        h('h3', {}, 'Recommended FOC'),
        h('table', { class: 'tbl' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Use'), h('th', {}, 'FOC'))),
          h('tbody', {}, RANGES.map(([, t, lo, hi]) => h('tr', {}, h('td', {}, t), h('td', {}, `${lo}–${hi} %`))))),
        h('p', { class: 'muted small', style: 'margin:8px 0 0' }, 'Ranges from Easton’s charts, using this standard (AMO/ATA) formula. Measure the complete, finished arrow – changing nock, vanes, wraps or point changes the FOC.')),
    );
    calc();
  },
};
