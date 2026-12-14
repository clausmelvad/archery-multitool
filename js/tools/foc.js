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
    <!-- L dimension -->
    <line x1="30" y1="22" x2="30" y2="70" stroke-dasharray="3 3"/>
    <line x1="302" y1="22" x2="302" y2="70" stroke-dasharray="3 3"/>
    <line x1="32" y1="30" x2="300" y2="30" marker-start="url(#foc-ar)" marker-end="url(#foc-ar)"/>
    <!-- L/2 -->
    <line x1="166" y1="56" x2="166" y2="96" stroke-dasharray="2 3" opacity="0.6"/>
    <!-- B dimension -->
    <line x1="30" y1="96" x2="30" y2="140" stroke-dasharray="3 3"/>
    <line x1="203" y1="104" x2="203" y2="140" stroke-dasharray="3 3"/>
    <line x1="32" y1="132" x2="201" y2="132" marker-start="url(#foc-ar)" marker-end="url(#foc-ar)"/>
  </g>
  <text x="166" y="24" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">L = arrow length</text>
  <text x="166" y="52" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.75">L/2</text>
  <text x="116" y="152" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">B = balance point</text>
  <!-- shaft -->
  <rect x="30" y="78" width="272" height="6" rx="2" fill="#2b2f36" stroke="#8a929c" stroke-width="0.8"/>
  <!-- nock with throat -->
  <path d="M30 76 h-14 l-6 -4 v18 l6 -4 h14 z" fill="#f2c230"/>
  <path d="M10 76.5 L30 81 L10 85.5" fill="none" stroke="#14181d" stroke-width="1.5"/>
  <circle cx="30" cy="81" r="2.4" fill="#e5483f"/>
  <!-- vanes -->
  <path d="M44 78 q14 -14 40 -10 l0 10 z" fill="#3d8fe0"/>
  <path d="M44 84 q14 14 40 10 l0 -10 z" fill="#3d8fe0"/>
  <!-- insert + point (not part of L) -->
  <rect x="302" y="78.5" width="18" height="5" fill="#9aa7b4"/>
  <path d="M320 77 L340 81 L320 85 z" fill="#c9d1d9"/>
  <!-- balance fulcrum -->
  <path d="M203 85 L195 104 H211 Z" fill="#3fb874"/>
  <!-- labels on the arrow -->
  <text x="22" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">nock</text>
  <text x="22" y="119" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">throat</text>
  <text x="311" y="102" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">end of</text>
  <text x="311" y="113" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">shaft</text>
  <text x="330" y="70" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">point</text>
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
