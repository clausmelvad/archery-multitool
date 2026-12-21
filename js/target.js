// WA target faces as SVG, with drag-and-drop arrows, pinch zoom and a magnifier loupe.
// All coordinates are in centimetres, origin at the centre of the face layout, y pointing down.

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  kids.flat().forEach((c) => c && el.append(c));
  return el;
};

// ---------------- geometry ----------------
export const FACE_TYPES = {
  full: 'Full face',
  vertical: 'Vertical triple face',
  triangle: 'Triangular triple face (Vegas)',
};
export const FACE_SIZES = { full: [122, 80, 60, 40], vertical: [40, 60], triangle: [40, 60] };

/**
 * Layout of a face: spots with centre, outer radius and lowest scoring ring.
 * kind: 'full' | 'vertical' | 'triangle' | 'spot' (one spot of a triple face)
 */
export function layout(kind, size) {
  const ringW = size / 20;
  if (kind === 'full') {
    const R = size / 2;
    return { kind, size, ringW, minRing: 1, spots: [{ x: 0, y: 0, R }], labels: ['Face'], bounds: box(-R, -R, R, R, R * 0.12) };
  }
  const R = ringW * 5; // triple spots show rings 6–10
  if (kind === 'spot') {
    return { kind, size, ringW, minRing: 6, spots: [{ x: 0, y: 0, R }], labels: ['Spot'], bounds: box(-R, -R, R, R, R * 0.18) };
  }
  const d = 2 * R + ringW; // centre-to-centre distance
  if (kind === 'vertical') {
    const spots = [-d, 0, d].map((y) => ({ x: 0, y, R }));
    return { kind, size, ringW, minRing: 6, spots, labels: ['Top', 'Middle', 'Bottom'], bounds: box(-R, -d - R, R, d + R, R * 0.35), paper: true };
  }
  if (kind === 'triangle') {
    const hgt = (d * Math.sqrt(3)) / 2;
    const spots = [
      { x: 0, y: -hgt / 2, R },
      { x: -d / 2, y: hgt / 2, R },
      { x: d / 2, y: hgt / 2, R },
    ];
    return { kind, size, ringW, minRing: 6, spots, labels: ['Top', 'Bottom left', 'Bottom right'], bounds: box(-d / 2 - R, -hgt / 2 - R, d / 2 + R, hgt / 2 + R, R * 0.3), paper: true };
  }
  throw new Error('Unknown face ' + kind);
}
function box(x1, y1, x2, y2, m) {
  return { x: x1 - m, y: y1 - m, w: x2 - x1 + 2 * m, h: y2 - y1 + 2 * m };
}

export function nearestSpot(lay, x, y) {
  let best = 0;
  let bd = Infinity;
  lay.spots.forEach((p, i) => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < bd) { bd = d; best = i; }
  });
  return { index: best, dist: bd };
}

/**
 * Score an impact. diameterMm = arrow shaft diameter (line cutters score the higher ring).
 * innerTen: compound indoor – only the inner 10 (the X ring) scores 10; the rest of the 10 ring scores 9.
 */
export function scoreAt(lay, x, y, diameterMm = 5.5, innerTen = false) {
  const { index, dist } = nearestSpot(lay, x, y);
  const r = Math.max(0, dist - diameterMm / 20); // mm → cm radius
  const ring = 10 - Math.floor(r / lay.ringW);
  if (ring < lay.minRing) return { spot: index, value: 0, label: 'M' };
  if (r < lay.ringW / 2) return { spot: index, value: 10, label: 'X' };
  if (innerTen && ring === 10) return { spot: index, value: 9, label: '9' };
  return { spot: index, value: ring, label: String(ring) };
}

/** Compound bows shooting indoors (40/60 cm faces) only count the inner 10. */
export function usesInnerTen(bowType, faceSize) {
  return bowType === 'compound' && faceSize <= 60;
}

/**
 * Vegas faces were drawn upside down before v1.2 (two spots on top). Move saved arrows to the
 * matching spot of the corrected layout (one spot on top). Returns true if the session changed.
 */
export function migrateVegas(ss) {
  if (ss.face !== 'triangle' || ss.layoutVersion >= 2) return false;
  const L = layout('triangle', ss.size);
  const R5 = L.ringW * 5;
  const d = 2 * R5 + L.ringW;
  const hgt = (d * Math.sqrt(3)) / 2;
  const old = [{ x: -d / 2, y: -hgt / 2 }, { x: d / 2, y: -hgt / 2 }, { x: 0, y: hgt / 2 }];
  const map = [1, 2, 0]; // old top-left → bottom-left, old top-right → bottom-right, old bottom → top
  for (const end of ss.ends || []) {
    for (const a of end) {
      let bi = 0, bd = Infinity;
      old.forEach((p, i) => { const dd = Math.hypot(a.x - p.x, a.y - p.y); if (dd < bd) { bd = dd; bi = i; } });
      const to = L.spots[map[bi]];
      a.x = Math.round((a.x - old[bi].x + to.x) * 100) / 100;
      a.y = Math.round((a.y - old[bi].y + to.y) * 100) / 100;
    }
  }
  ss.layoutVersion = 2;
  return true;
}

// ---------------- drawing ----------------
// Colour of the arrow ring when placing arrows (Settings → Arrow ring colour)
export const RING_COLORS = [
  ['#ff00ff', 'Magenta'], ['#9d2bff', 'Purple'], ['#00e5ff', 'Cyan'], ['#39ff14', 'Lime'],
  ['#ff8c00', 'Orange'], ['#ffffff', 'White'], ['#000000', 'Black'],
];
export const DEFAULT_RING = '#ff00ff';
export function ringColor() {
  try {
    const v = JSON.parse(localStorage.getItem('amt:ringColor'));
    return /^#[0-9a-f]{6}$/i.test(v || '') ? v : DEFAULT_RING;
  } catch {
    return DEFAULT_RING;
  }
}
const ZONE = (k) => (k <= 2 ? '#ffffff' : k <= 4 ? '#1e1e1e' : k <= 6 ? '#27a3dd' : k <= 8 ? '#e5352c' : '#ffe14a');

function drawSpot(g, cx, cy, ringW, minRing) {
  for (let k = minRing; k <= 10; k++) {
    const r = (11 - k) * ringW;
    const lineCol = k === 3 || k === 4 ? '#d8d8d8' : '#222';
    g.append(s('circle', { cx, cy, r, fill: ZONE(k), stroke: lineCol, 'stroke-width': ringW * 0.035 }));
  }
  g.append(s('circle', { cx, cy, r: ringW / 2, fill: 'none', stroke: '#222', 'stroke-width': ringW * 0.025 }));
  const c = ringW * 0.12;
  g.append(s('path', { d: `M${cx - c} ${cy}h${2 * c}M${cx} ${cy - c}v${2 * c}`, stroke: '#222', 'stroke-width': ringW * 0.02 }));
}

let instance = 0;

/**
 * Create a target view.
 * opts: { kind, size, interactive, maxHeight, onPlace(key, x, y), onRemove(key) }
 */
export function createTarget(opts) {
  const id = 'tf' + ++instance;
  const lay = layout(opts.kind, opts.size);
  const B = lay.bounds;
  const shaftMm = () => opts.diameter || 5.5; // arrow shaft diameter in mm

  const svg = s('svg', { viewBox: `${B.x} ${B.y} ${B.w} ${B.h}`, preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Target face' });
  svg.style.cssText = `width:100%;height:auto;aspect-ratio:${B.w}/${B.h};max-height:${opts.maxHeight || '62vh'};display:block`;

  const face = s('g', { id: id + '-face' });
  if (lay.paper) face.append(s('rect', { x: B.x + B.w * 0.03, y: B.y + B.h * 0.015, width: B.w * 0.94, height: B.h * 0.97, rx: lay.ringW * 0.4, fill: '#f6f5ef' }));
  else face.append(s('circle', { cx: 0, cy: 0, r: lay.spots[0].R + lay.ringW * 0.6, fill: '#e9e6dc', opacity: 0.18 }));
  lay.spots.forEach((p) => drawSpot(face, p.x, p.y, lay.ringW, lay.minRing));
  const arrowsG = s('g', { id: id + '-arrows' });
  const avgG = s('g', { id: id + '-avg' });
  svg.append(face, arrowsG, avgG);

  const wrap = document.createElement('div');
  wrap.className = 'target-wrap';
  wrap.style.touchAction = opts.interactive ? 'none' : 'pan-y';

  // loupe (magnifier shown while dragging)
  const loupe = document.createElement('div');
  loupe.className = 'loupe';
  const lsvg = s('svg', { width: 110, height: 110 });
  const luse1 = s('use', { href: `#${id}-face` });
  const luse2 = s('use', { href: `#${id}-arrows` });
  const cross = s('path', { stroke: '#00e5ff', 'stroke-width': 0.1, fill: 'none' });
  lsvg.append(luse1, luse2, cross);
  loupe.append(lsvg);

  wrap.append(svg, loupe);

  // ---------------- view / zoom ----------------
  let z = 1;
  let cx = B.x + B.w / 2;
  let cy = B.y + B.h / 2;
  function setView(nz, ncx, ncy) {
    z = Math.min(10, Math.max(1, nz));
    const vw = B.w / z;
    const vh = B.h / z;
    cx = Math.min(B.x + B.w - vw / 2, Math.max(B.x + vw / 2, ncx));
    cy = Math.min(B.y + B.h - vh / 2, Math.max(B.y + vh / 2, ncy));
    svg.setAttribute('viewBox', `${cx - vw / 2} ${cy - vh / 2} ${vw} ${vh}`);
    wrap.style.touchAction = opts.interactive || z > 1.01 ? 'none' : 'pan-y';
    redraw(); // marker outlines and labels keep the same size on screen at every zoom
  }
  // content box of the svg (letterboxed by preserveAspectRatio)
  function metrics() {
    const r = svg.getBoundingClientRect();
    const sc = Math.min(r.width / B.w, r.height / B.h); // px per cm at zoom 1
    return { r, sc, left: r.left + (r.width - B.w * sc) / 2, top: r.top + (r.height - B.h * sc) / 2 };
  }
  function toSvg(clientX, clientY) {
    const m = metrics();
    const vw = B.w / z;
    const vh = B.h / z;
    return { x: cx - vw / 2 + (clientX - m.left) / (m.sc * z), y: cy - vh / 2 + (clientY - m.top) / (m.sc * z) };
  }
  function zoomAround(newZ, clientX, clientY, anchor) {
    const m = metrics();
    const p = anchor || toSvg(clientX, clientY);
    const nz = Math.min(10, Math.max(1, newZ));
    const vw = B.w / nz;
    const vh = B.h / nz;
    const vx = p.x - (clientX - m.left) / (m.sc * nz);
    const vy = p.y - (clientY - m.top) / (m.sc * nz);
    setView(nz, vx + vw / 2, vy + vh / 2);
  }
  const insideWrap = (x, y) => {
    const r = svg.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  // ---------------- arrows ----------------
  // The ring is the real shaft diameter (in cm on the face). Line widths, ticks and labels are
  // sized in screen pixels, so they look the same at every zoom level.
  let items = [];
  let avgs = [];
  let g; // gesture state (set below)
  const markers = new Map();
  const pxPerCm = () => {
    const k = metrics().sc * z;
    return k > 0 ? k : 360 / B.w; // not on screen yet: assume a phone-width face
  };
  function markerEl(it) {
    const px = (n) => n / pxPerCm(); // screen pixels → cm
    const g = s('g', { 'data-key': it.key, class: 'arrow-marker' });
    if (it.small) {
      // summary views: small solid dots
      const r = px(3.5);
      g.append(s('circle', { r, fill: it.fill || '#111', stroke: it.stroke || '#fff', 'stroke-width': px(1.2), opacity: it.dim ? 0.55 : 1 }));
    } else {
      // placing arrows: purple ring = the arrow shaft at true size, centre see-through
      const r = (it.diameter || shaftMm()) / 20; // mm diameter → cm radius
      const col = it.stroke || ringColor();
      if (opts.interactive) g.append(s('circle', { r: Math.max(r, px(24)), fill: 'transparent' })); // easy to grab
      g.append(s('circle', { r, fill: 'none', stroke: col, 'stroke-width': px(1), opacity: it.dim ? 0.55 : 1 }));
      if (it.label) {
        const o = r + px(8);
        const t = s('text', { x: o, y: -o, 'font-size': px(14), 'font-weight': 800, fill: col, stroke: '#fff', 'stroke-width': px(3), 'paint-order': 'stroke', 'font-family': '-apple-system, sans-serif', 'pointer-events': 'none' });
        t.textContent = it.label;
        g.append(t);
      }
    }
    g.setAttribute('transform', `translate(${it.x} ${it.y})`);
    return g;
  }
  function setArrows(list) {
    items = list;
    arrowsG.replaceChildren();
    markers.clear();
    for (const it of list) {
      const el = markerEl(it);
      markers.set(it.key, el);
      arrowsG.append(el);
    }
  }
  function setAverages(list) {
    avgs = list;
    avgG.replaceChildren();
    const k = pxPerCm();
    for (const a of list) {
      const r = 5 / k;
      avgG.append(
        s('circle', { cx: a.x, cy: a.y, r: r * 2.2, fill: 'none', stroke: a.color || '#39ff14', 'stroke-width': 1.5 / k, opacity: 0.7 }),
        s('circle', { cx: a.x, cy: a.y, r, fill: a.color || '#39ff14', stroke: '#000', 'stroke-width': 1.2 / k }),
      );
    }
  }
  // Never rebuild markers during a gesture: replacing an element under a finger makes the
  // browser drop that finger's touch events. Resize them when the gesture ends instead.
  let pendingRedraw = false;
  function redraw() {
    if (g && g.mode) { pendingRedraw = true; return; }
    pendingRedraw = false;
    if (items.length) setArrows(items);
    if (avgs.length) setAverages(avgs);
  }
  const afterGesture = () => { if (!g.mode && pendingRedraw) redraw(); };
  // re-size markers once the face is on screen and whenever it changes size
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => redraw()).observe(svg);

  // ---------------- gestures ----------------
  // mode: null | 'drag' | 'pinch' | 'pan'
  g = { mode: null };

  function showLoupe(p, clientX) {
    const m = metrics();
    const vw = 110 / (m.sc * Math.max(z, 1) * 3);
    lsvg.setAttribute('viewBox', `${p.x - vw / 2} ${p.y - vw / 2} ${vw} ${vw}`);
    cross.setAttribute('stroke-width', vw / 110);
    cross.setAttribute('d', `M${p.x - vw / 2} ${p.y}H${p.x + vw / 2}M${p.x} ${p.y - vw / 2}V${p.y + vw / 2}`);
    loupe.style.display = 'block';
    const leftSide = clientX > m.r.left + m.r.width / 2;
    loupe.style.left = leftSide ? '8px' : '';
    loupe.style.right = leftSide ? '' : '8px';
    loupe.style.top = '8px';
  }
  const hideLoupe = () => (loupe.style.display = 'none');

  function beginDrag(key, label, clientX, clientY, fromTray) {
    let el = markers.get(key);
    if (!el) {
      el = markerEl({ key, label, x: 0, y: 0 });
      arrowsG.append(el);
      markers.set(key, el);
    }
    el.setAttribute('opacity', '0.9');
    g = { mode: 'drag', key, fromTray, el, last: { x: clientX, y: clientY } };
    moveDrag(clientX, clientY);
  }
  function moveDrag(clientX, clientY) {
    g.last = { x: clientX, y: clientY };
    const inside = insideWrap(clientX, clientY);
    const p = toSvg(clientX, clientY);
    g.el.style.display = inside ? '' : 'none';
    g.el.setAttribute('transform', `translate(${p.x} ${p.y})`);
    if (inside) showLoupe(p, clientX);
    else hideLoupe();
  }
  function endDrag(cancelled) {
    const { key, fromTray, last } = g;
    g = { mode: null };
    hideLoupe();
    if (cancelled) {
      // put the arrow back without rebuilding the DOM (a finger may still be on it)
      const el = markers.get(key);
      const it = items.find((i) => i.key === key);
      if (el && it) {
        el.setAttribute('transform', `translate(${it.x} ${it.y})`);
        el.removeAttribute('opacity');
        el.style.display = '';
      } else if (el) {
        el.remove();
        markers.delete(key);
      }
      return;
    }
    if (insideWrap(last.x, last.y)) {
      const p = toSvg(last.x, last.y);
      opts.onPlace?.(key, round2(p.x), round2(p.y));
    } else if (!fromTray) {
      opts.onRemove?.(key);
    } else {
      setArrows(items);
    }
  }

  // ----- touch -----
  const dist = (t1, t2) => Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
  const mid = (t1, t2) => ({ x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 });

  function startPinch(t1, t2) {
    const m = mid(t1, t2);
    g = { mode: 'pinch', d0: dist(t1, t2), z0: z, anchor: toSvg(m.x, m.y) };
  }

  wrap.addEventListener('touchstart', (e) => {
    if (e.touches.length >= 2) {
      e.preventDefault();
      if (g.mode === 'drag') endDrag(true);
      startPinch(e.touches[0], e.touches[1]);
      return;
    }
    const t = e.touches[0];
    const mk = opts.interactive && e.target.closest?.('.arrow-marker');
    if (mk) {
      e.preventDefault();
      const key = mk.getAttribute('data-key');
      const it = items.find((i) => String(i.key) === key);
      beginDrag(it ? it.key : key, it?.label, t.clientX, t.clientY, false);
    } else if (z > 1.01) {
      e.preventDefault();
      g = { mode: 'pan', x: t.clientX, y: t.clientY, cx, cy };
    }
  }, { passive: false });

  const onTouchMove = (e) => {
    if (!g.mode) return;
    e.preventDefault();
    if (g.mode === 'pinch' && e.touches.length >= 2) {
      const [t1, t2] = e.touches;
      const m = mid(t1, t2);
      zoomAround(g.z0 * (dist(t1, t2) / g.d0), m.x, m.y, g.anchor);
    } else if (g.mode === 'pan') {
      const t = e.touches[0];
      const m = metrics();
      setView(z, g.cx - (t.clientX - g.x) / (m.sc * z), g.cy - (t.clientY - g.y) / (m.sc * z));
    } else if (g.mode === 'drag') {
      const t = e.touches[0];
      moveDrag(t.clientX, t.clientY);
    }
  };
  const onTouchEnd = (e) => {
    if (!g.mode) return;
    if (g.mode === 'drag') endDrag(e.type === 'touchcancel');
    else if (g.mode === 'pinch' && e.touches.length === 1 && z > 1.01) {
      const t = e.touches[0];
      g = { mode: 'pan', x: t.clientX, y: t.clientY, cx, cy };
    } else if (e.touches.length === 0) g = { mode: null };
    afterGesture();
  };
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', onTouchEnd);
  window.addEventListener('touchcancel', onTouchEnd);
  // stop Safari's own page pinch-zoom while pinching a face
  const stopGesture = (e) => e.preventDefault();
  wrap.addEventListener('gesturestart', stopGesture);
  wrap.addEventListener('gesturechange', stopGesture);

  // ----- mouse (desktop) -----
  wrap.addEventListener('mousedown', (e) => {
    const mk = opts.interactive && e.target.closest?.('.arrow-marker');
    if (mk) {
      e.preventDefault();
      const key = mk.getAttribute('data-key');
      const it = items.find((i) => String(i.key) === key);
      beginDrag(it ? it.key : key, it?.label, e.clientX, e.clientY, false);
    } else if (z > 1.01) {
      e.preventDefault();
      g = { mode: 'pan', x: e.clientX, y: e.clientY, cx, cy, mouse: true };
    }
  });
  const onMouseMove = (e) => {
    if (g.mode === 'drag') moveDrag(e.clientX, e.clientY);
    else if (g.mode === 'pan' && g.mouse) {
      const m = metrics();
      setView(z, g.cx - (e.clientX - g.x) / (m.sc * z), g.cy - (e.clientY - g.y) / (m.sc * z));
    }
  };
  const onMouseUp = () => {
    if (g.mode === 'drag') endDrag(false);
    else if (g.mode === 'pan') g = { mode: null };
    afterGesture();
  };
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  wrap.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey && !opts.interactive && z <= 1.01 && e.deltaY > 0) return;
    e.preventDefault();
    zoomAround(z * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
  }, { passive: false });

  /** Start dragging a new arrow from the tray (call from the chip's touchstart / mousedown). */
  function dragFromTray(key, label, e) {
    e.preventDefault();
    const p = e.touches ? e.touches[0] : e;
    beginDrag(key, label, p.clientX, p.clientY, true);
  }

  function destroy() {
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchEnd);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
  }

  return { el: wrap, layout: lay, setArrows, setAverages, dragFromTray, destroy, resetZoom: () => setView(1, B.x + B.w / 2, B.y + B.h / 2) };
}

const round2 = (n) => Math.round(n * 100) / 100;
