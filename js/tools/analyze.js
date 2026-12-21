// Analyze: development over time, average impact, end-to-end fatigue and drift,
// triple-face spot differences, before/after comparison and bow settings vs score.
import { h, fmt, mean, fmtDate, seg, select } from '../ui.js';
import { store } from '../store.js';
import { createTarget } from '../target.js';
import { scoredEnds, avgPerArrow, arrowCount, faceText, bowTypeOf } from './score.js';
import { tuneText } from './bowsettings.js';

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V4M4 20h16"/><path d="M7 15l4-5 3 3 5-6"/></svg>`;

const COLOR_A = '#ff8c00';
const COLOR_B = '#00c8ff';

// kept while the app is open, so going into a session and back keeps your choices
const state = { filter: 'all', sel: null, tab: 'progress', win: 5, A: null, B: null };

// ---------- data ----------
const comboKey = (ss) => `${ss.distance}|${ss.face}|${ss.size}`;
const comboText = (ss) => `${ss.distance} m · ${faceText(ss)}`;

function loadSessions() {
  return store.list('scoreSessions')
    .filter((ss) => Array.isArray(ss.ends) && arrowCount(ss) > 0)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.created || '').localeCompare(b.created || ''))
    .map((ss) => {
      const ends = scoredEnds(ss);
      const arrows = ends.flat();
      return { ss, ends, arrows, avg: avgPerArrow(ss), triple: ss.face !== 'full' };
    });
}

const se = (xs) => {
  if (xs.length < 2) return Infinity;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((t, x) => t + (x - m) ** 2, 0) / (xs.length - 1) / xs.length);
};
const centre = (pts) => ({ x: mean(pts.map((p) => p.nx)), y: mean(pts.map((p) => p.ny)) });
/** Group size: average distance of the arrows from their own centre, in ring widths. */
const groupSize = (pts) => {
  if (pts.length < 2) return null;
  const c = centre(pts);
  return mean(pts.map((p) => Math.hypot(p.nx - c.x, p.ny - c.y)));
};
const pct = (n, d) => (d ? `${fmt((100 * n) / d, 0)} %` : '–');
const rings = (v) => `${fmt(Math.abs(v), 2)} ${Math.abs(v) >= 0.995 && Math.abs(v) < 1.005 ? 'ring' : 'rings'}`;
function offsetWords(c) {
  if (!c) return '–';
  const hz = Math.abs(c.x) < 0.05 ? 'centred left–right' : `${rings(c.x)} ${c.x > 0 ? 'right' : 'left'}`;
  const vt = Math.abs(c.y) < 0.05 ? 'centred up–down' : `${rings(c.y)} ${c.y > 0 ? 'low' : 'high'}`;
  return `${hz}, ${vt}`;
}
const avgOf = (arrows) => (arrows.length ? mean(arrows.map((a) => a.s.value)) : null);

// ---------- small SVG line chart ----------
const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
};
/**
 * series: [{ values: (number|null)[], color, line?: bool, dots?: bool, dotColors?: string[], name }]
 * xLabels: labels under the x axis for some indexes: { [i]: text }
 */
function lineChart({ series, n, xLabels = {}, yFmt = (v) => fmt(v, 1), height = 190, zero = false, yTitle }) {
  const W = 340, H = height, L = 36, R = 8, T = yTitle ? 22 : 12, B = 26;
  const vals = series.flatMap((s) => s.values).filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return h('p', { class: 'muted small' }, 'Not enough data yet.');
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (hi - lo < 1e-9) { lo -= 0.5; hi += 0.5; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const X = (i) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const Y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  // grid + y labels
  const step = niceStep((hi - lo) / 4);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    svg.append(sv('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: Math.abs(v) < 1e-9 && zero ? 'axis' : 'grid' }));
    svg.append(sv('text', { x: L - 5, y: Y(v) + 3.5, 'text-anchor': 'end', class: 'lbl' }, yFmt(v)));
  }
  if (yTitle) svg.append(sv('text', { x: 2, y: 9, class: 'lbl' }, yTitle));
  for (const [i, t] of Object.entries(xLabels)) svg.append(sv('text', { x: X(Number(i)), y: H - 8, 'text-anchor': Number(i) === 0 && n > 1 ? 'start' : Number(i) === n - 1 && n > 1 ? 'end' : 'middle', class: 'lbl' }, t));
  for (const s of series) {
    if (s.line !== false) {
      let d = '';
      s.values.forEach((v, i) => {
        if (v == null || !Number.isFinite(v)) return;
        d += `${d && s.values[i - 1] != null ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`;
      });
      svg.append(sv('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    }
    if (s.dots) {
      s.values.forEach((v, i) => {
        if (v == null || !Number.isFinite(v)) return;
        svg.append(sv('circle', { cx: X(i), cy: Y(v), r: s.r || 3, fill: (s.dotColors && s.dotColors[i]) || s.color }));
      });
    }
  }
  const legend = series.filter((s) => s.name);
  return h('div', {}, svg, legend.length
    ? h('div', { class: 'legend' }, legend.map((s) => h('span', {}, h('i', { style: `background:${s.color}` }), s.name)))
    : '');
}
function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}

// ---------- page ----------
function render(root, rest, ctx) {
  const all = loadSessions();
  if (!all.length) {
    root.append(h('div', { class: 'empty card' }, 'No scored sessions yet. Score a few sessions in the Score Logger, then come back here.'),
      h('a', { class: 'btn primary block', href: '#/score' }, 'Open Score Logger'));
    return;
  }

  // filter by distance + face, so like is compared with like
  const combos = new Map();
  for (const d of all) {
    const k = comboKey(d.ss);
    combos.set(k, { text: comboText(d.ss), n: (combos.get(k)?.n || 0) + 1 });
  }
  if (state.filter !== 'all' && !combos.has(state.filter)) state.filter = 'all';
  const filterSel = select([['all', `All sessions (${all.length})`], ...[...combos].map(([k, c]) => [k, `${c.text} (${c.n})`])], state.filter);

  const selBox = h('details', { class: 'card sel-box' });
  const tabsBox = h('div');
  const body = h('div');
  const targets = [];
  const cleanTargets = () => { targets.splice(0).forEach((t) => t.destroy()); };

  const filtered = () => (state.filter === 'all' ? all : all.filter((d) => comboKey(d.ss) === state.filter));
  const defaultSel = () => new Set(filtered().slice(-10).map((d) => d.ss.id));
  const selected = () => filtered().filter((d) => state.sel.has(d.ss.id));

  filterSel.addEventListener('change', () => {
    state.filter = filterSel.value;
    state.sel = defaultSel();
    state.A = state.B = null;
    drawSel();
    drawBody();
  });
  if (!state.sel) state.sel = defaultSel();
  // drop ids of deleted sessions; if nothing of the filter is selected, use the default
  if (!selected().length) state.sel = defaultSel();

  function drawSel() {
    const list = filtered();
    const sel = selected();
    const summary = h('summary', {}, h('strong', {}, `${sel.length} of ${list.length} sessions selected`), h('span', { class: 'small muted' }, ' · tap to change'));
    const setSel = (ids) => { state.sel = new Set(ids); drawSel(); drawBody(); selBox.open = true; };
    selBox.replaceChildren(summary,
      h('div', { class: 'btn-row', style: 'margin:10px 0 6px' },
        h('button', { type: 'button', class: 'btn small', onclick: () => setSel(list.slice(-5).map((d) => d.ss.id)) }, 'Last 5'),
        h('button', { type: 'button', class: 'btn small', onclick: () => setSel(list.slice(-10).map((d) => d.ss.id)) }, 'Last 10'),
        h('button', { type: 'button', class: 'btn small', onclick: () => setSel(list.map((d) => d.ss.id)) }, 'All'),
        h('button', { type: 'button', class: 'btn small', onclick: () => setSel([]) }, 'None')),
      h('div', { class: 'sel-list' }, [...list].reverse().map((d) => {
        const cb = h('input', { type: 'checkbox', checked: state.sel.has(d.ss.id) });
        cb.addEventListener('change', () => {
          if (cb.checked) state.sel.add(d.ss.id);
          else state.sel.delete(d.ss.id);
          summary.firstChild.textContent = `${selected().length} of ${list.length} sessions selected`;
          drawBody();
        });
        return h('label', { class: 'sel-row' }, cb,
          h('span', { class: 'main' }, h('b', {}, d.ss.name || 'Session'), h('small', {}, `${fmtDate(d.ss.date)} · ${comboText(d.ss)}`)),
          h('span', { class: 'num' }, fmt(d.avg, 2)));
      })));
  }

  const TABS = [['progress', 'Progress'], ['impact', 'Impact'], ['ends', 'Ends'], ['triple', 'Triple face'], ['compare', 'Compare'], ['bow', 'Bow settings']];
  const tabs = seg(TABS, state.tab, (v) => { state.tab = v; drawBody(); });
  tabs.classList.add('wrap', 'tabs6');
  tabsBox.append(tabs);

  function drawBody() {
    cleanTargets();
    body.replaceChildren();
    const sel = selected();
    const fn = { progress, impact, ends, triple, compare, bow }[state.tab];
    if (!sel.length && state.tab !== 'progress' && state.tab !== 'compare') {
      body.append(h('div', { class: 'empty card' }, 'Select at least one session above.'));
      return;
    }
    fn(body, sel);
  }

  const face = (pts, avgs, opts = {}) => {
    const kind = opts.kind || 'full';
    const t = createTarget({ kind, size: 20, interactive: false, maxHeight: opts.maxHeight || '60vh' }); // size 20 → 1 cm = 1 ring width
    targets.push(t);
    t.setArrows(pts.map((p, i) => ({ key: i, x: p.nx, y: p.ny, small: true, fill: p.fill || '#111', stroke: p.stroke || '#fff', dim: p.dim })));
    t.setAverages(avgs);
    return t.el;
  };
  const faceKind = (list) => (list.length && list.every((d) => d.triple) ? 'spot' : 'full');

  // ---------- Progress ----------
  function progress(box, sel) {
    const list = filtered();
    const arrows = sel.flatMap((d) => d.arrows);
    const winSeg = seg([[3, '3'], [5, '5'], [10, '10']], state.win, (v) => { state.win = v; drawBody(); });
    const vals = list.map((d) => d.avg);
    const run = vals.map((_, i) => (i + 1 >= Math.min(state.win, vals.length) ? mean(vals.slice(Math.max(0, i - state.win + 1), i + 1)) : null));
    const labels = {};
    if (list.length) { labels[0] = fmtDate(list[0].ss.date); if (list.length > 1) labels[list.length - 1] = fmtDate(list.at(-1).ss.date); }
    const mixed = state.filter === 'all' && combos.size > 1;
    box.append(
      arrows.length ? h('div', { class: 'stats' },
        stat(sel.length, 'Sessions'),
        stat(arrows.length, 'Arrows'),
        stat(fmt(avgOf(arrows), 2), 'Avg / arrow'),
        stat(pct(arrows.filter((a) => a.s.value === 10).length, arrows.length), '10 + X'),
        stat(pct(arrows.filter((a) => a.s.label === 'M').length, arrows.length), 'Misses')) : '',
      h('div', { class: 'section-title' }, 'Development over time'),
      h('div', { class: 'card' },
        lineChart({
          n: list.length, xLabels: labels, yFmt: (v) => fmt(v, 1), yTitle: 'per arrow',
          series: [
            { values: vals, color: '#7c8792', line: false, dots: true, r: 3.2, dotColors: list.map((d) => (state.sel.has(d.ss.id) ? 'var(--accent)' : '#7c8792')), name: 'Session average' },
            { values: run, color: COLOR_B, name: `Running average (${state.win} sessions)` },
          ],
        }),
        h('div', { class: 'row tight', style: 'gap:8px;align-items:center;margin-top:8px' }, h('span', { class: 'small muted' }, 'Running average over'), h('div', { style: 'flex:1' }, winSeg)),
        h('p', { class: 'small muted', style: 'margin:4px 0 0' }, `All ${list.length} saved sessions${state.filter === 'all' ? '' : ' with this distance and face'}, oldest to newest. Gold dots are the selected sessions.`),
        mixed ? h('p', { class: 'small', style: 'margin:6px 0 0' }, '⚠️ Different distances and faces give very different scores. Choose one in the filter at the top for a fair trend.') : ''),
      trendText(vals),
    );
  }
  function trendText(vals) {
    if (vals.length < 6) return h('p', { class: 'small muted' }, 'Shoot at least 6 sessions to see a trend.');
    const k = Math.min(5, Math.floor(vals.length / 2));
    const first = mean(vals.slice(0, k)), last = mean(vals.slice(-k));
    const d = last - first;
    const msg = Math.abs(d) < 0.1
      ? `Stable: your last ${k} sessions average ${fmt(last, 2)} per arrow, about the same as your first ${k}.`
      : d > 0
        ? `Improving: your last ${k} sessions average ${fmt(last, 2)} per arrow – ${fmt(d, 2)} more than your first ${k}.`
        : `Your last ${k} sessions average ${fmt(last, 2)} per arrow – ${fmt(-d, 2)} less than your first ${k}.`;
    return h('div', { class: 'card verdict' }, msg);
  }

  // ---------- Impact ----------
  function impact(box, sel) {
    const arrows = sel.flatMap((d) => d.arrows);
    const c = centre(arrows);
    const sessAvgs = sel.map((d) => centre(d.arrows));
    const sx = Math.sqrt(mean(arrows.map((a) => (a.nx - c.x) ** 2)));
    const sy = Math.sqrt(mean(arrows.map((a) => (a.ny - c.y) ** 2)));
    // cm on the most used face
    const sizes = new Map();
    sel.forEach((d) => sizes.set(d.ss.size, (sizes.get(d.ss.size) || 0) + d.arrows.length));
    const mainSize = [...sizes].sort((a, b) => b[1] - a[1])[0][0];
    const cm = (v) => fmt(Math.abs(v) * (mainSize / 20), 1);
    const shape = sx > sy * 1.3 ? 'wider than it is tall – left/right is your weak direction' : sy > sx * 1.3 ? 'taller than it is wide – up/down is your weak direction' : 'round – left/right and up/down are about equal';
    box.append(
      h('div', { class: 'card' },
        h('h3', {}, `All ${arrows.length} arrows of ${sel.length} ${sel.length === 1 ? 'session' : 'sessions'}`),
        face([
          ...arrows.map((a) => ({ nx: a.nx, ny: a.ny, fill: '#111', stroke: '#fff', dim: arrows.length > 150 })),
          ...sessAvgs.map((p) => ({ nx: p.x, ny: p.y, fill: COLOR_A, stroke: '#000' })),
        ], [{ x: c.x, y: c.y }], { kind: faceKind(sel) }),
        h('p', { class: 'small muted', style: 'margin:6px 0 0' }, `Green = average of all arrows. Orange = each session's average.${faceKind(sel) === 'spot' ? ' Triple faces: every arrow is shown on one spot.' : ''}`)),
      h('div', { class: 'card' },
        h('div', { class: 'kv' }, h('span', {}, 'Average impact'), h('b', {}, offsetWords(c))),
        h('div', { class: 'kv' }, h('span', {}, `On a ${mainSize} cm face`), h('b', {}, `${cm(c.x)} cm ${c.x >= 0 ? 'right' : 'left'}, ${cm(c.y)} cm ${c.y >= 0 ? 'low' : 'high'}`)),
        h('div', { class: 'kv' }, h('span', {}, 'Group size'), h('b', {}, `${rings(groupSize(arrows) || 0)} average from centre`)),
        h('div', { class: 'kv' }, h('span', {}, 'Spread left–right / up–down'), h('b', {}, `${fmt(sx, 2)} / ${fmt(sy, 2)} rings`)),
        h('p', { class: 'small', style: 'margin:8px 0 0' }, `Your group is ${shape}.`),
        Math.hypot(c.x, c.y) > 0.5 && arrows.length >= 30
          ? h('p', { class: 'small', style: 'margin:6px 0 0' }, `💡 The average impact is ${rings(Math.hypot(c.x, c.y))} off centre over many arrows – consider moving the sight ${c.y > 0.3 ? 'down' : c.y < -0.3 ? 'up' : ''}${Math.abs(c.y) > 0.3 && Math.abs(c.x) > 0.3 ? ' and ' : ''}${c.x > 0.3 ? 'right' : c.x < -0.3 ? 'left' : ''} (follow the arrow).`)
          : ''),
      h('p', { class: 'small muted' }, '1 ring = the width of one scoring ring, so different face sizes can be combined.'),
    );
  }

  // ---------- Ends ----------
  function ends(box, sel) {
    const maxEnds = Math.max(...sel.map((d) => d.ends.length));
    const byEnd = Array.from({ length: maxEnds }, (_, i) => sel.map((d) => d.ends[i]).filter(Boolean));
    // score per end number
    const scoreBy = byEnd.map((es) => (es.length ? avgOf(es.flat()) : null));
    const nBy = byEnd.map((es) => es.length);
    // drift: end centre relative to the session's own centre
    const sc = new Map(sel.map((d) => [d.ss.id, centre(d.arrows)]));
    const rel = (d, e) => { const c = centre(e), s0 = sc.get(d.ss.id); return { x: c.x - s0.x, y: c.y - s0.y }; };
    const driftBy = Array.from({ length: maxEnds }, (_, i) => {
      const r = sel.filter((d) => d.ends[i]).map((d) => rel(d, d.ends[i]));
      return r.length ? { x: mean(r.map((p) => p.x)), y: mean(r.map((p) => p.y)) } : null;
    });
    // spread per end: distance of the arrows from the session's centre
    const spreadBy = Array.from({ length: maxEnds }, (_, i) => {
      const ds = sel.filter((d) => d.ends[i]).flatMap((d) => d.ends[i].map((a) => Math.hypot(a.nx - sc.get(d.ss.id).x, a.ny - sc.get(d.ss.id).y)));
      return ds.length ? mean(ds) : null;
    });
    const labels = {};
    for (let i = 0; i < maxEnds; i++) if (i === 0 || i === maxEnds - 1 || (maxEnds > 8 && (i + 1) % 5 === 0) || maxEnds <= 8) labels[i] = String(i + 1);

    // first third vs last third of each session (paired), sessions with ≥ 3 ends
    const usable = sel.filter((d) => d.ends.length >= 3);
    const thirds = (d) => {
      const k = Math.max(1, Math.floor(d.ends.length / 3));
      return { first: d.ends.slice(0, k).flat(), last: d.ends.slice(-k).flat() };
    };
    const dScore = usable.map((d) => { const t = thirds(d); return avgOf(t.last) - avgOf(t.first); });
    const dX = usable.map((d) => { const t = thirds(d); return centre(t.last).x - centre(t.first).x; });
    const dY = usable.map((d) => { const t = thirds(d); return centre(t.last).y - centre(t.first).y; });
    const dSpread = usable.map((d) => {
      const t = thirds(d), c = sc.get(d.ss.id);
      const sp = (xs) => mean(xs.map((a) => Math.hypot(a.nx - c.x, a.ny - c.y)));
      return sp(t.last) - sp(t.first);
    });
    const real = (xs, min) => xs.length >= 3 && Math.abs(mean(xs)) > Math.max(min, 2 * se(xs));

    const tips = [];
    if (usable.length < 3) tips.push('Select at least 3 sessions with 3 or more ends each to get a verdict.');
    else {
      const ms = mean(dScore);
      if (real(dScore, 0.15) && ms < 0) tips.push(`🏋️ Your score drops towards the end: the last third of your sessions averages ${fmt(-ms, 2)} less per arrow than the first third. That is a typical sign of fatigue – strength and endurance training (for example the SPT Interval Timer) should help.`);
      else if (real(dScore, 0.15) && ms > 0) tips.push(`🔥 You score ${fmt(ms, 2)} more per arrow in the last third than the first. Consider a longer warm-up so you start at your best.`);
      else tips.push(`✅ No clear drop in score from the first to the last third of your sessions (${ms >= 0 ? '+' : '−'}${fmt(Math.abs(ms), 2)} per arrow) – your stamina looks fine for this session length.`);
      if (real(dSpread, 0.1) && mean(dSpread) > 0) tips.push(`🏋️ Your groups get ${fmt(mean(dSpread), 2)} rings wider in the last third – another sign of tiring.`);
      const moves = [];
      if (real(dY, 0.15)) moves.push(`${rings(mean(dY))} ${mean(dY) > 0 ? 'down' : 'up'}`);
      if (real(dX, 0.15)) moves.push(`${rings(mean(dX))} ${mean(dX) > 0 ? 'right' : 'left'}`);
      if (moves.length) {
        tips.push(`↘️ Your groups move ${moves.join(' and ')} from the first to the last third of a session.${mean(dY) > 0.15 && real(dY, 0.15) ? ' Arrows dropping late in a session often come from a tired bow arm or a shorter draw – another reason for strength training.' : ''}`);
      } else tips.push('✅ No clear movement of your groups up/down or left/right during a session.');
    }

    box.append(
      h('div', { class: 'card verdict' }, tips.map((t) => h('p', {}, t))),
      h('div', { class: 'section-title' }, 'Score per end'),
      h('div', { class: 'card' },
        lineChart({ n: maxEnds, xLabels: labels, yTitle: 'per arrow', series: [{ values: scoreBy, color: 'var(--accent)', dots: true }] }),
        h('p', { class: 'small muted', style: 'margin:4px 0 0' }, `Average per arrow for each end number across ${sel.length} sessions. Later ends may come from fewer sessions (end ${maxEnds}: ${nBy[maxEnds - 1]}).`)),
      h('div', { class: 'section-title' }, 'Group movement per end'),
      h('div', { class: 'card' },
        lineChart({
          n: maxEnds, xLabels: labels, zero: true, yFmt: (v) => fmt(v, 1), yTitle: 'rings',
          series: [
            { values: driftBy.map((p) => p && p.y), color: '#e5483f', dots: true, name: 'Up (−) / down (+)' },
            { values: driftBy.map((p) => p && p.x), color: '#3d8fe0', dots: true, name: 'Left (−) / right (+)' },
          ],
        }),
        h('p', { class: 'small muted', style: 'margin:4px 0 0' }, 'Where each end lands compared with the whole session. A line that climbs or falls means the group moves during the session.')),
      h('div', { class: 'section-title' }, 'Group size per end'),
      h('div', { class: 'card' },
        lineChart({ n: maxEnds, xLabels: labels, yFmt: (v) => fmt(v, 1), yTitle: 'rings', series: [{ values: spreadBy, color: '#9d2bff', dots: true }] }),
        h('p', { class: 'small muted', style: 'margin:4px 0 0' }, 'Average distance of the arrows from the session centre. Rising = the group opens up as you tire.')),
    );
  }

  // ---------- Triple face ----------
  function triple(box, sel) {
    const tri = sel.filter((d) => d.triple);
    if (!tri.length) {
      box.append(h('div', { class: 'empty card' }, 'None of the selected sessions were shot on a triple face.'));
      return;
    }
    for (const kind of ['vertical', 'triangle']) {
      const list = tri.filter((d) => d.ss.face === kind);
      if (!list.length) continue;
      const labels = kind === 'vertical' ? ['Top', 'Middle', 'Bottom'] : ['Top', 'Bottom left', 'Bottom right'];
      const arrows = list.flatMap((d) => d.arrows);
      const spots = labels.map((label, i) => {
        const pts = arrows.filter((a) => a.spot === i);
        return { label, pts, c: pts.length ? centre(pts) : null, size: groupSize(pts), avg: avgOf(pts) };
      });
      const valid = spots.filter((s) => s.pts.length >= 2);
      const tips = [];
      if (valid.length === 3) {
        const min = Math.min(...valid.map((s) => s.size)), max = Math.max(...valid.map((s) => s.size));
        const big = valid.find((s) => s.size === max), small = valid.find((s) => s.size === min);
        if (max > min * 1.2 && valid.every((s) => s.pts.length >= 15)) tips.push(`The ${big.label.toLowerCase()} spot groups ${fmt((max / min - 1) * 100, 0)} % larger than the ${small.label.toLowerCase()} spot. Pay extra attention to your form on that spot.`);
        else tips.push('✅ Your group size is about the same on all three spots.');
        const mc = { x: mean(valid.map((s) => s.c.x)), y: mean(valid.map((s) => s.c.y)) };
        let worst = null;
        for (const s of valid) {
          const d = { x: s.c.x - mc.x, y: s.c.y - mc.y };
          const dist = Math.hypot(d.x, d.y);
          const noise = (s.size || 1) / Math.sqrt(s.pts.length);
          if (dist > 0.4 && dist > 2 * noise && (!worst || dist > worst.dist)) worst = { s, d, dist };
        }
        if (worst) {
          const dir = [Math.abs(worst.d.y) > 0.2 ? (worst.d.y > 0 ? 'lower' : 'higher') : '', Math.abs(worst.d.x) > 0.2 ? (worst.d.x > 0 ? 'more to the right' : 'more to the left') : ''].filter(Boolean).join(' and ');
          tips.push(`↘️ On the ${worst.s.label.toLowerCase()} spot your group sits ${rings(worst.dist)} ${dir} than on the others. Often a sign of the body or head position changing when you aim at that spot.`);
        } else tips.push('✅ The group centre is in the same place on all three spots.');
        if (valid.some((s) => s.pts.length < 15)) tips.push('More arrows per spot will make this more reliable (15+ per spot).');
      } else tips.push('Not enough arrows on every spot yet.');

      box.append(
        h('div', { class: 'section-title' }, `${kind === 'vertical' ? 'Vertical' : 'Vegas'} triple face · ${list.length} ${list.length === 1 ? 'session' : 'sessions'}`),
        h('div', { class: 'card verdict' }, tips.map((t) => h('p', {}, t))),
        h('div', { class: 'spot-grid' }, spots.map((s) => h('div', { class: 'card' },
          h('h3', {}, s.label),
          face(s.pts, s.c ? [{ x: s.c.x, y: s.c.y }] : [], { kind: 'spot', maxHeight: '40vh' }),
          h('div', { class: 'small', style: 'margin-top:6px' },
            h('div', {}, `${s.pts.length} arrows · avg ${fmt(s.avg, 2)}`),
            h('div', {}, `Group ${s.size != null ? rings(s.size) : '–'}`),
            h('div', { class: 'muted' }, s.c ? offsetWords(s.c) : '–'))))),
      );
    }
  }

  // ---------- Compare ----------
  function compare(box) {
    const list = filtered();
    const ids = list.map((d) => d.ss.id);
    if (!state.A || !state.B || ![...state.A, ...state.B].every((id) => ids.includes(id))) {
      state.B = new Set(list.slice(-5).map((d) => d.ss.id));
      state.A = new Set(list.slice(-10, -5).map((d) => d.ss.id));
    }
    const split = h('input', { type: 'date' });
    const result = h('div');
    const rows = h('div', { class: 'sel-list' });
    const drawRows = () => {
      rows.replaceChildren(...[...list].reverse().map((d) => {
        const id = d.ss.id;
        const cur = state.A.has(id) ? 'A' : state.B.has(id) ? 'B' : '';
        const btn = (g) => h('button', { type: 'button', class: `ab ${g.toLowerCase()} ${cur === g ? 'on' : ''}`, onclick: () => {
          state.A.delete(id); state.B.delete(id);
          if (cur !== g) state[g].add(id);
          drawRows(); drawResult();
        } }, g);
        return h('div', { class: 'sel-row' }, btn('A'), btn('B'),
          h('span', { class: 'main' }, h('b', {}, d.ss.name || 'Session'), h('small', {}, `${fmtDate(d.ss.date)} · ${comboText(d.ss)}`)),
          h('span', { class: 'num' }, fmt(d.avg, 2)));
      }));
    };
    split.addEventListener('change', () => {
      if (!split.value) return;
      state.A = new Set(list.filter((d) => d.ss.date < split.value).map((d) => d.ss.id));
      state.B = new Set(list.filter((d) => d.ss.date >= split.value).map((d) => d.ss.id));
      drawRows(); drawResult();
    });

    const drawResult = () => {
      cleanTargets();
      const A = list.filter((d) => state.A.has(d.ss.id)), B = list.filter((d) => state.B.has(d.ss.id));
      if (!A.length || !B.length) {
        result.replaceChildren(h('div', { class: 'empty card' }, 'Put at least one session in group A and one in group B.'));
        return;
      }
      const g = (L) => {
        const ar = L.flatMap((d) => d.arrows);
        return { L, ar, avg: avgOf(ar), ten: ar.filter((a) => a.s.value === 10).length / ar.length, miss: ar.filter((a) => a.s.label === 'M').length / ar.length,
          size: mean(L.map((d) => groupSize(d.arrows)).filter((v) => v != null)), c: centre(ar) };
      };
      const a = g(A), b = g(B);
      // significance: session averages if both groups have ≥ 3 sessions, otherwise single arrows
      const useSess = A.length >= 3 && B.length >= 3;
      const xa = useSess ? A.map((d) => d.avg) : a.ar.map((x) => x.s.value);
      const xb = useSess ? B.map((d) => d.avg) : b.ar.map((x) => x.s.value);
      const diff = b.avg - a.avg;
      const noise = Math.sqrt(se(xa) ** 2 + se(xb) ** 2);
      const sure = Number.isFinite(noise) && Math.abs(diff) > 2 * noise;
      let verdict;
      if (Math.abs(diff) < 0.05) verdict = `➖ No difference in score: both groups average ${fmt(b.avg, 2)} per arrow.`;
      else if (sure) verdict = diff > 0 ? `✅ B is better: ${fmt(diff, 2)} more per arrow (${fmt(a.avg, 2)} → ${fmt(b.avg, 2)}). That is larger than normal session-to-session variation, so the change looks like a real improvement.` : `❌ B is worse: ${fmt(-diff, 2)} less per arrow (${fmt(a.avg, 2)} → ${fmt(b.avg, 2)}). That is larger than normal variation.`;
      else verdict = `🤔 B is ${fmt(Math.abs(diff), 2)} ${diff > 0 ? 'better' : 'worse'} per arrow (${fmt(a.avg, 2)} → ${fmt(b.avg, 2)}), but that is within normal variation. Shoot more sessions to be sure.`;
      const sizeTxt = a.size && b.size ? (Math.abs(b.size / a.size - 1) < 0.05 ? 'Group size is about the same.' : `Groups are ${fmt(Math.abs(b.size / a.size - 1) * 100, 0)} % ${b.size < a.size ? 'tighter' : 'wider'} in B.`) : '';
      const kind = faceKind([...A, ...B]);
      const row = (label, va, vb, better) => h('tr', {}, h('td', {}, label), h('td', {}, va), h('td', {}, vb), h('td', { class: better == null ? '' : better ? 'good' : 'bad' }, better == null ? '' : better ? '▲' : '▼'));
      result.replaceChildren(
        h('div', { class: 'card verdict' }, h('p', {}, verdict), sizeTxt ? h('p', {}, sizeTxt) : ''),
        h('div', { class: 'card', style: 'padding:6px 12px' }, h('table', { class: 'cmp' },
          h('tr', {}, h('th', {}, ''), h('th', { style: `color:${COLOR_A}` }, 'A'), h('th', { style: `color:${COLOR_B}` }, 'B'), h('th', {}, '')),
          row('Sessions', A.length, B.length, null),
          row('Arrows', a.ar.length, b.ar.length, null),
          row('Avg / arrow', fmt(a.avg, 2), fmt(b.avg, 2), Math.abs(diff) < 0.05 ? null : diff > 0),
          row('10 + X', pct(a.ten, 1), pct(b.ten, 1), Math.abs(b.ten - a.ten) < 0.01 ? null : b.ten > a.ten),
          row('Misses', pct(a.miss, 1), pct(b.miss, 1), Math.abs(b.miss - a.miss) < 0.005 ? null : b.miss < a.miss),
          row('Group size', `${fmt(a.size, 2)}`, `${fmt(b.size, 2)}`, !a.size || !b.size || Math.abs(b.size / a.size - 1) < 0.05 ? null : b.size < a.size),
          row('Off centre', fmt(Math.hypot(a.c.x, a.c.y), 2), fmt(Math.hypot(b.c.x, b.c.y), 2), null))),
        h('div', { class: 'card' },
          face([
            ...a.ar.map((p) => ({ nx: p.nx, ny: p.ny, fill: COLOR_A, stroke: '#000' })),
            ...b.ar.map((p) => ({ nx: p.nx, ny: p.ny, fill: COLOR_B, stroke: '#000' })),
          ], [{ x: a.c.x, y: a.c.y, color: COLOR_A }, { x: b.c.x, y: b.c.y, color: COLOR_B }], { kind }),
          h('p', { class: 'small muted', style: 'margin:6px 0 0' }, `Orange = A, blue = B; the big dots are each group's average impact. Group size and off centre are in rings.`)),
      );
    };

    box.append(
      h('p', { class: 'small muted', style: 'margin:0 2px 10px' }, 'Did a change in technique or equipment help? Put the sessions before the change in A and the sessions after it in B.'),
      h('div', { class: 'card' }, field2('Split by date: the change was made on', split), h('p', { class: 'small muted', style: 'margin:0' }, 'Or tap A / B on each session below.')),
      result,
      h('div', { class: 'section-title' }, 'Sessions'),
      h('div', { class: 'card', style: 'padding:6px 10px' }, rows),
    );
    drawRows();
    drawResult();
  }

  // ---------- Bow settings ----------
  function bow(box, sel) {
    const withTune = sel.filter((d) => tuneText(d.ss.tune, bowTypeOf(d.ss)));
    if (!withTune.length) {
      box.append(h('div', { class: 'empty card' }, 'None of the selected sessions have bow settings saved. Add them with “Bow settings” when you set up a session – the next session starts with the same values, so you only change what you changed on the bow.'));
      return;
    }
    // sessions with identical settings (same bow) are grouped
    const groups = new Map();
    for (const d of withTune) {
      const bowName = store.find('bows', d.ss.bowId)?.name || 'Bow';
      const key = `${d.ss.bowId}|${tuneText(d.ss.tune, bowTypeOf(d.ss))}`;
      if (!groups.has(key)) groups.set(key, { bowName, text: tuneText(d.ss.tune, bowTypeOf(d.ss)), list: [] });
      groups.get(key).list.push(d);
    }
    const rows = [...groups.values()].map((g) => {
      const ar = g.list.flatMap((d) => d.arrows);
      return { ...g, n: ar.length, avg: avgOf(ar), size: mean(g.list.map((d) => groupSize(d.arrows)).filter((v) => v != null)), c: centre(ar) };
    }).sort((x, y) => y.avg - x.avg);
    const mixed = state.filter === 'all' && new Set(withTune.map((d) => comboKey(d.ss))).size > 1;
    const bestSize = Math.min(...rows.map((r) => r.size ?? Infinity));
    box.append(
      h('p', { class: 'small muted', style: 'margin:0 2px 10px' }, `${rows.length} different ${rows.length === 1 ? 'setup' : 'setups'} in ${withTune.length} sessions, best score first. Group size in rings – smaller is tighter.`),
      mixed ? h('p', { class: 'small', style: 'margin:0 2px 10px' }, '⚠️ These sessions mix distances and faces. Choose one in the filter at the top to compare settings fairly.') : '',
      ...rows.map((r, i) => h('div', { class: 'card tune-row' },
        h('div', { class: 'row', style: 'align-items:flex-start;gap:10px' },
          h('div', { style: 'flex:1;min-width:0' },
            h('strong', {}, `${i === 0 && rows.length > 1 ? '★ ' : ''}${r.bowName}`),
            h('div', { class: 'small', style: 'margin-top:2px' }, r.text)),
          h('div', { class: 'side', style: 'text-align:right' }, h('b', { style: 'font-size:20px' }, fmt(r.avg, 2)), h('div', { class: 'small muted' }, 'per arrow'))),
        h('div', { class: 'small muted', style: 'margin-top:6px' },
          `${r.list.length} ${r.list.length === 1 ? 'session' : 'sessions'} · ${r.n} arrows · group ${fmt(r.size, 2)}${r.size === bestSize && rows.length > 1 ? ' (tightest)' : ''} · ${offsetWords(r.c)}`),
        h('div', { class: 'small muted' }, r.list.map((d) => fmtDate(d.ss.date)).join(', ')))),
      rows.some((r) => r.list.length < 2) && rows.length > 1 ? h('p', { class: 'small muted' }, 'Settings shot in only one session can be luck – try them again before you decide.') : '',
    );
  }

  root.append(
    h('label', { class: 'field' }, h('span', {}, 'Distance and face'), filterSel),
    selBox,
    tabsBox,
    body,
  );
  drawSel();
  drawBody();
  return () => cleanTargets();
}

const field2 = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const stat = (v, l) => h('div', { class: 'stat' }, h('b', {}, v), h('span', {}, l));

export default {
  id: 'analyze',
  title: 'Analyze',
  short: 'Progress, impact, fatigue and before/after from your scored sessions.',
  icon,
  render,
};
