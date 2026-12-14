// Vision engine for Auto Scoring (beta).
// 1) Find the target face in a photo from the coloured rings and work out the perspective
//    (two concentric ring ellipses give an exact mapping of the face plane).
// 2) Find arrows as pixels that do not match the expected ring colour, and take the end of
//    each arrow that lies on the face as the impact point.
// 3) Combine the impacts found in several photos (front, left, right, above, below).
// Everything runs on the phone; no server.

import { layout } from './target.js';

const MAX_SIDE = 1800; // processing resolution (long side, px)

// ---------------- image loading ----------------
export async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Could not read the photo'));
      i.src = url;
    });
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k);
    const h = Math.round(img.naturalHeight * k);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h); // browsers apply EXIF orientation when drawing
    return { canvas: c, data: g.getImageData(0, 0, w, h), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------------- colour classes ----------------
// y gold, r red, b blue, k black, w white, g grey/unclear, o other colour (vanes, nocks…)
const Y = 1, R = 2, B = 3, K = 4, W = 5, G = 6, O = 7;

function classify(data) {
  const { width: w, height: h, data: px } = data;
  const cls = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < cls.length; i++, j += 4) {
    const r = px[j] / 255, g = px[j + 1] / 255, b = px[j + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const v = max, d = max - min, s = max ? d / max : 0;
    if (s > 0.38 && v > 0.2) {
      let hue;
      if (max === r) hue = 60 * (((g - b) / d) % 6);
      else if (max === g) hue = 60 * ((b - r) / d + 2);
      else hue = 60 * ((r - g) / d + 4);
      if (hue < 0) hue += 360;
      if (hue >= 38 && hue <= 72) cls[i] = Y;
      else if (hue <= 18 || hue >= 330) cls[i] = R;
      else if (hue >= 175 && hue <= 240) cls[i] = B;
      else cls[i] = O;
    } else if (v < 0.3) cls[i] = K;
    else if (v > 0.62 && s < 0.25) cls[i] = W;
    else cls[i] = G;
  }
  return cls;
}

// ---------------- small linear algebra ----------------
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}
const mul3 = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const T3 = (A) => [0, 1, 2].map((i) => [A[0][i], A[1][i], A[2][i]]);
const mv3 = (A, v) => A.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
function inv3(m) {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, Bv = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * Bv + c * C;
  if (Math.abs(det) < 1e-18) return null;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [Bv / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];

// ---------------- conic (ellipse) fitting ----------------
function fitConicOnce(pts) {
  let mx = 0, my = 0;
  for (const [x, y] of pts) { mx += x; my += y; }
  mx /= pts.length; my /= pts.length;
  let s = 0;
  for (const [x, y] of pts) s += (x - mx) ** 2 + (y - my) ** 2;
  s = Math.sqrt(s / pts.length) || 1;
  // A(x²−y²) + Bxy + Dx + Ey + F = −y²   (normalised so that a + c = 1)
  const N = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
  const rhs = [0, 0, 0, 0, 0];
  for (const [X, Yv] of pts) {
    const x = (X - mx) / s, y = (Yv - my) / s;
    const row = [x * x - y * y, x * y, x, y, 1];
    for (let i = 0; i < 5; i++) {
      rhs[i] += row[i] * -y * y;
      for (let j = 0; j < 5; j++) N[i][j] += row[i] * row[j];
    }
  }
  const sol = solveLinear(N, rhs);
  if (!sol) return null;
  const [A, Bc, D, E, F] = sol;
  const Q = [[A, Bc / 2, D / 2], [Bc / 2, 1 - A, E / 2], [D / 2, E / 2, F]];
  const T = [[1 / s, 0, -mx / s], [0, 1 / s, -my / s], [0, 0, 1]];
  return mul3(T3(T), mul3(Q, T));
}
function conicDist(C, x, y) {
  const p = [x, y, 1];
  const Cp = mv3(C, p);
  const alg = p[0] * Cp[0] + p[1] * Cp[1] + Cp[2];
  const gn = 2 * Math.hypot(Cp[0], Cp[1]) || 1e-9;
  return Math.abs(alg) / gn; // Sampson-style distance in px
}
const isEllipse = (C) => C[0][1] ** 2 - C[0][0] * C[1][1] < 0;

export function fitEllipse(pts) {
  if (pts.length < 12) return null;
  let cur = pts;
  let C = null;
  for (let it = 0; it < 4; it++) {
    C = fitConicOnce(cur);
    if (!C || !isEllipse(C)) return null;
    const d = cur.map(([x, y]) => conicDist(C, x, y));
    const sorted = [...d].sort((a, b) => a - b);
    const lim = Math.max(1.5 / MAX_SIDE, sorted[Math.floor(sorted.length * 0.5)] * 3);
    const next = cur.filter((_, i) => d[i] <= lim);
    if (next.length === cur.length || next.length < 12) break;
    cur = next;
  }
  return C;
}
function ellipseCenter(C) {
  const c = solveLinear([[C[0][0], C[0][1]], [C[0][1], C[1][1]]], [-C[0][2], -C[1][2]]);
  return c ? { x: c[0], y: c[1] } : null;
}

// ---------------- perspective from two concentric ring ellipses ----------------
// C1 = image of circle with radius r1 (cm), C2 = image of a concentric circle (any radius).
function realCubicRoots(a, b, c, d) {
  // a x³ + b x² + c x + d = 0
  b /= a; c /= a; d /= a;
  const q = (3 * c - b * b) / 9, r = (9 * b * c - 27 * d - 2 * b * b * b) / 54;
  const disc = q * q * q + r * r;
  const off = -b / 3;
  if (disc > 0) {
    const s1 = Math.cbrt(r + Math.sqrt(disc)), s2 = Math.cbrt(r - Math.sqrt(disc));
    return [off + s1 + s2];
  }
  const th = Math.acos(Math.max(-1, Math.min(1, r / Math.sqrt(-q * q * q || 1e-30))));
  const m = 2 * Math.sqrt(-q);
  return [off + m * Math.cos(th / 3), off + m * Math.cos((th + 2 * Math.PI) / 3), off + m * Math.cos((th + 4 * Math.PI) / 3)];
}

export function planeMapping(C1, C2, r1cm) {
  const C2i = inv3(C2);
  if (!C2i) return null;
  const M = mul3(C2i, C1);
  const tr = M[0][0] + M[1][1] + M[2][2];
  const minors = M[0][0] * M[1][1] - M[0][1] * M[1][0] + M[0][0] * M[2][2] - M[0][2] * M[2][0] + M[1][1] * M[2][2] - M[1][2] * M[2][1];
  const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const roots = realCubicRoots(1, -tr, minors, -det);
  let lam = roots[0];
  if (roots.length === 3) {
    let best = -1;
    for (const r of roots) {
      const sep = Math.min(...roots.filter((x) => x !== r).map((x) => Math.abs(x - r)));
      if (sep > best) { best = sep; lam = r; }
    }
  }
  const rows = [0, 1, 2].map((i) => M[i].map((v, j) => v - (i === j ? lam : 0)));
  const cands = [cross(rows[0], rows[1]), cross(rows[0], rows[2]), cross(rows[1], rows[2])];
  const v = cands.reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a));
  if (Math.abs(v[2]) < 1e-12) return null;
  const cx = v[0] / v[2], cy = v[1] / v[2];
  const l = mv3(C1, [cx, cy, 1]); // polar of the centre = image of the line at infinity
  const w = l[0] * cx + l[1] * cy + l[2];
  if (Math.abs(w) < 1e-12) return null;
  return buildMap(C1, cx, cy, l[0] / w, l[1] / w, r1cm);
}

/** Affine fallback (no perspective) from one ring ellipse – fine for small spots. */
export function affineMapping(C, rcm) {
  const c = ellipseCenter(C);
  return c ? buildMap(C, c.x, c.y, 0, 0, rcm) : null;
}

function buildMap(C1, cx, cy, k0, k1, r1cm) {
  // conic in translated, projectively rectified coordinates
  const Tt = [[1, 0, cx], [0, 1, cy], [0, 0, 1]];
  const Ct = mul3(T3(Tt), mul3(C1, Tt));
  const Hinv = [[1, 0, 0], [0, 1, 0], [-k0, -k1, 1]];
  const Cr = mul3(T3(Hinv), mul3(Ct, Hinv));
  let f = -Cr[2][2];
  let a = Cr[0][0] / f, b = Cr[0][1] / f, c = Cr[1][1] / f;
  if (a < 0 && c < 0) { a = -a; b = -b; c = -c; }
  // S = r1 · sqrt([[a,b],[b,c]])
  const tr2 = a + c, dt = Math.sqrt(Math.max(0, (a - c) ** 2 / 4 + b * b));
  const e1 = tr2 / 2 + dt, e2 = tr2 / 2 - dt;
  if (e1 <= 0 || e2 <= 0) return null;
  let ux = b, uy = e1 - a;
  if (Math.hypot(ux, uy) < 1e-12) { ux = 1; uy = 0; }
  const n = Math.hypot(ux, uy);
  ux /= n; uy /= n;
  const s1 = Math.sqrt(e1) * r1cm, s2 = Math.sqrt(e2) * r1cm;
  // S = U diag(s1,s2) Uᵀ with U = [[ux,-uy],[uy,ux]]
  const S = [
    [s1 * ux * ux + s2 * uy * uy, (s1 - s2) * ux * uy],
    [(s1 - s2) * ux * uy, s1 * uy * uy + s2 * ux * ux],
  ];
  const sdet = S[0][0] * S[1][1] - S[0][1] * S[1][0];
  const Si = [[S[1][1] / sdet, -S[0][1] / sdet], [-S[1][0] / sdet, S[0][0] / sdet]];

  const raw = (px, py) => {
    const x = px - cx, y = py - cy;
    const den = 1 + k0 * x + k1 * y;
    const X = x / den, Yv = y / den;
    return [S[0][0] * X + S[0][1] * Yv, S[1][0] * X + S[1][1] * Yv];
  };
  // fix rotation: the phone is held upright, so "up" in the photo is "up" on the face
  const up = raw(cx, cy - 1e-3);
  const theta = Math.atan2(-1, 0) - Math.atan2(up[1], up[0]);
  const ct = Math.cos(theta), st = Math.sin(theta);

  const toCm = (px, py) => {
    const [x, y] = raw(px, py);
    return { x: ct * x - st * y, y: st * x + ct * y };
  };
  const fromCm = (u, vv) => {
    const x = ct * u + st * vv, y = -st * u + ct * vv;
    const X = Si[0][0] * x + Si[0][1] * y, Yv = Si[1][0] * x + Si[1][1] * y;
    const kk = k0 * X + k1 * Yv;
    const den = 1 - kk;
    return { x: X / den + cx, y: Yv / den + cy };
  };
  return { toCm, fromCm, center: { x: cx, y: cy } };
}

// ---------------- face registration ----------------
// Connected components on a boolean mask (4-connected), returns list of {count, x0,y0,x1,y1, sx, sy}
function components(mask, w, h, minCount = 1) {
  const lab = new Int32Array(w * h);
  const out = [];
  const stack = [];
  let id = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || lab[i]) continue;
    id++;
    const c = { id, count: 0, x0: w, y0: h, x1: 0, y1: 0, sx: 0, sy: 0, pix: [] };
    stack.push(i);
    lab[i] = id;
    while (stack.length) {
      const p = stack.pop();
      const x = p % w, y = (p - x) / w;
      c.count++; c.sx += x; c.sy += y; c.pix.push(p);
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      const nb = [p - 1, p + 1, p - w, p + w];
      if (x === 0) nb[0] = -1;
      if (x === w - 1) nb[1] = -1;
      for (const q of nb) if (q >= 0 && q < mask.length && mask[q] && !lab[q]) { lab[q] = id; stack.push(q); }
    }
    if (c.count >= minCount) out.push(c);
    else c.pix = null;
  }
  return { comps: out, lab };
}

function boundaryPoints(cls, w, h, a, b, box) {
  // points on the edge between a pixel of class a and a pixel of class b (within 2 px),
  // placed halfway between them for sub-pixel accuracy
  const pts = [];
  const x0 = Math.max(2, box.x0), x1 = Math.min(w - 3, box.x1);
  const y0 = Math.max(2, box.y0), y1 = Math.min(h - 3, box.y1);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (cls[i] !== a) continue;
      for (const [dx, dy] of dirs) {
        const j1 = i + dx + dy * w, j2 = i + 2 * dx + 2 * dy * w;
        if (cls[j1] === b) { pts.push([x + 0.5 + dx * 0.5, y + 0.5 + dy * 0.5]); break; }
        if (cls[j2] === b && cls[j1] !== a) { pts.push([x + 0.5 + dx, y + 0.5 + dy]); break; }
      }
    }
  }
  return pts;
}

/**
 * Find the face (or the 3 spots of a triple face) in a photo.
 * Returns { ok, spots:[{index, toCm, fromCm, center, pxPerCm}], error }
 * toCm gives coordinates in the layout of target.js (cm, origin at layout centre, y down).
 */
export function registerFace(photo, faceKind, faceSize) {
  const { w, h } = photo;
  const cls = classify(photo.data);
  const L = layout(faceKind, faceSize);
  const ringW = L.ringW;
  const nSpots = L.spots.length;

  // gold blobs, ranked by how much red surrounds them
  const goldMask = new Uint8Array(w * h);
  for (let i = 0; i < cls.length; i++) goldMask[i] = cls[i] === Y ? 1 : 0;
  for (let pass = 0; pass < 2; pass++) {
    const src = goldMask.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!src[i] && (src[i - 1] || src[i + 1] || src[i - w] || src[i + w])) goldMask[i] = 1;
    }
  }
  const minBlob = Math.max(30, (w * h) / 20000);
  const { comps } = components(goldMask, w, h, minBlob);
  if (!comps.length) return { ok: false, error: 'No gold ring found. Make sure the whole face is in the photo and well lit.' };
  for (const c of comps) {
    const pad = Math.round(Math.max(c.x1 - c.x0, c.y1 - c.y0) * 0.6);
    const box = { x0: c.x0 - pad, y0: c.y0 - pad, x1: c.x1 + pad, y1: c.y1 + pad };
    c.redScore = boundaryPoints(cls, w, h, Y, R, box).length;
    c.box = box;
  }
  comps.sort((a, b) => b.redScore - a.redScore);
  const best = comps[0].redScore;
  const blobs = comps.filter((c) => c.redScore > best * 0.3).slice(0, nSpots);
  if (blobs.length < nSpots) return { ok: false, error: `Found ${blobs.length} of ${nSpots} spots. Get all spots in the photo.` };

  const spots = [];
  for (const blob of blobs) {
    const gw = Math.max(blob.x1 - blob.x0, blob.y1 - blob.y0);
    const cxg = (blob.x0 + blob.x1) / 2, cyg = (blob.y0 + blob.y1) / 2;
    const box1 = { x0: Math.round(cxg - gw * 0.9), y0: Math.round(cyg - gw * 0.9), x1: Math.round(cxg + gw * 0.9), y1: Math.round(cyg + gw * 0.9) };
    const box2 = { x0: Math.round(cxg - gw * 1.6), y0: Math.round(cyg - gw * 1.6), x1: Math.round(cxg + gw * 1.6), y1: Math.round(cyg + gw * 1.6) };
    // keep only edge points that belong to this spot (round search area, nearest gold blob)
    const own = (pts, maxR) => pts.filter(([x, y]) => {
      const d = Math.hypot(x - cxg, y - cyg);
      if (d > maxR) return false;
      return blobs.every((o) => o === blob || Math.hypot(x - (o.x0 + o.x1) / 2, y - (o.y0 + o.y1) / 2) > d);
    });
    const p1 = own(boundaryPoints(cls, w, h, Y, R, box1), gw * 0.85);
    const p2 = own(boundaryPoints(cls, w, h, R, B, box2), gw * 1.45);
    // work in normalised coordinates for numerical stability
    const ox = w / 2, oy = h / 2, sc = Math.max(w, h) / 2;
    const nrm = (pts) => pts.map(([x, y]) => [(x - ox) / sc, (y - oy) / sc]);
    const C1 = fitEllipse(nrm(p1));
    const C2 = fitEllipse(nrm(p2));
    if (!C1 || !C2) return { ok: false, error: 'Could not trace the rings. Try a sharper photo with the face filling more of the frame.' };
    // exact perspective from both rings; fall back to an affine fit of one ring
    const medR = (m, pts, step = 5) => {
      const r = pts.filter((_, i) => i % step === 0).map(([x, y]) => { const q = m.toCm(x, y); return Math.hypot(q.x, q.y); }).sort((a, b) => a - b);
      return r[r.length >> 1];
    };
    let nmap = planeMapping(C1, C2, 2 * ringW);
    const n2 = nrm(p2), n1 = nrm(p1);
    if (!nmap || !(Math.abs(medR(nmap, n2) / (4 * ringW) - 1) < 0.1)) {
      nmap = affineMapping(C2, 4 * ringW);
      if (!nmap || !(Math.abs(medR(nmap, n1) / (2 * ringW) - 1) < 0.2)) nmap = null;
    }
    if (!nmap) return { ok: false, error: 'Could not work out the camera angle. Try a straighter angle, closer to the face.' };
    const map = {
      toCm: (x, y) => nmap.toCm((x - ox) / sc, (y - oy) / sc),
      fromCm: (u, v) => { const q = nmap.fromCm(u, v); return { x: q.x * sc + ox, y: q.y * sc + oy }; },
      center: { x: nmap.center.x * sc + ox, y: nmap.center.y * sc + oy },
    };
    // sanity check: the red/blue edge must map to ~4 ring widths
    const chk = p2.filter((_, i) => i % 7 === 0).map(([x, y]) => { const q = map.toCm(x, y); return Math.hypot(q.x, q.y); });
    chk.sort((a, b) => a - b);
    const med = chk[chk.length >> 1];
    if (!(med > 3.5 * ringW && med < 4.5 * ringW)) return { ok: false, error: 'The rings did not line up. Try again with less glare and the face filling the frame.' };
    const e = map.fromCm(ringW, 0), o = map.fromCm(0, 0);
    spots.push({ ...map, pxPerCm: Math.hypot(e.x - o.x, e.y - o.y) / ringW });
  }

  // identify which spot is which (top/middle/bottom or top/bottom-left/bottom-right)
  if (nSpots === 3) {
    if (faceKind === 'vertical') spots.sort((a, b) => a.center.y - b.center.y);
    else {
      // Vegas: one spot on top, two at the bottom (left, right)
      spots.sort((a, b) => a.center.y - b.center.y);
      const bottom = spots.slice(1).sort((a, b) => a.center.x - b.center.x);
      spots.splice(1, 2, ...bottom);
    }
  }
  spots.forEach((s, i) => (s.index = i));
  return { ok: true, spots, cls, layout: L };
}

// ---------------- arrow detection ----------------
const ZONE_CLASS = (ring) => (ring >= 9 ? Y : ring >= 7 ? R : ring >= 5 ? B : ring >= 3 ? K : W);
function allowed(expected, c) {
  if (c === expected) return true;
  if (expected === K) return c === G;
  if (expected === W) return c === G;
  return false;
}

// Homography (cm → image) from 4+ correspondences (DLT with h33 = 1, least squares)
function homographyFrom(pairs) {
  const A = [], bb = [];
  for (const [u, v, x, y] of pairs) {
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); bb.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); bb.push(y);
  }
  const N = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const r = new Array(8).fill(0);
  for (let k = 0; k < A.length; k++) for (let i = 0; i < 8; i++) {
    r[i] += A[k][i] * bb[k];
    for (let j = 0; j < 8; j++) N[i][j] += A[k][i] * A[k][j];
  }
  const h = solveLinear(N, r);
  return h ? [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]] : null;
}

/** Image point the arrow shafts converge to (vanishing point of the face normal). */
function shaftVanishingPoint(spot, w, h, R) {
  const pairs = [];
  for (let a = 0; a < 8; a++) {
    const u = Math.cos((a / 8) * 2 * Math.PI) * R, v = Math.sin((a / 8) * 2 * Math.PI) * R;
    const p = spot.fromCm(u, v);
    pairs.push([u, v, p.x, p.y]);
  }
  const p0 = spot.fromCm(0, 0);
  pairs.push([0, 0, p0.x, p0.y]);
  const H = homographyFrom(pairs);
  if (!H) return null;
  const f = 0.75 * Math.max(w, h); // typical phone main camera (≈26 mm equivalent)
  const Ki = [[1 / f, 0, -w / 2 / f], [0, 1 / f, -h / 2 / f], [0, 0, 1]];
  const M = mul3(Ki, H);
  const r1 = [M[0][0], M[1][0], M[2][0]], r2 = [M[0][1], M[1][1], M[2][1]];
  const n1 = Math.hypot(...r1), n2 = Math.hypot(...r2);
  const nrm = cross(r1.map((x) => x / n1), r2.map((x) => x / n2));
  const Vh = [f * nrm[0] + (w / 2) * nrm[2], f * nrm[1] + (h / 2) * nrm[2], nrm[2]];
  if (Math.abs(Vh[2]) < 1e-9) return { x: Vh[0] * 1e6, y: Vh[1] * 1e6 };
  return { x: Vh[0] / Vh[2], y: Vh[1] / Vh[2] };
}

/**
 * Find arrow impacts in one photo.
 * Returns candidates [{x, y (cm, layout coords), weight, img:{x,y}, spot}]
 */
export function detectArrows(photo, reg, view) {
  const { w, h } = photo;
  const { cls, spots, layout: L } = reg;
  const ringW = L.ringW;
  const faceR = L.spots[0].R;
  const tol = 0.16 * ringW;
  const pxPerCm = spots[0].pxPerCm;
  const ringPx = ringW * pxPerCm;

  // region: around each face/spot, wide enough for the shafts and vanes that stick out
  let bx0 = w, by0 = h, bx1 = 0, by1 = 0;
  for (const sp of spots) for (let a = 0; a < 32; a++) {
    const p = sp.fromCm(Math.cos((a / 32) * 2 * Math.PI) * faceR * 1.9, Math.sin((a / 32) * 2 * Math.PI) * faceR * 1.9);
    bx0 = Math.min(bx0, p.x); by0 = Math.min(by0, p.y); bx1 = Math.max(bx1, p.x); by1 = Math.max(by1, p.y);
  }
  bx0 = Math.max(1, Math.floor(bx0)); by0 = Math.max(1, Math.floor(by0));
  bx1 = Math.min(w - 2, Math.ceil(bx1)); by1 = Math.min(h - 2, Math.ceil(by1));

  const nearestSpot = (x, y) => {
    if (spots.length === 1) return 0;
    let si = 0, bd = Infinity;
    spots.forEach((sp, k) => { const d = Math.hypot(x - sp.center.x, y - sp.center.y) / sp.pxPerCm; if (d < bd) { bd = d; si = k; } });
    return si;
  };

  // anomaly pixels: colour does not match the ring they lie in (or dark/colourful outside the face)
  const anomaly = new Uint8Array(w * h); // 1 = inside face, 2 = outside face
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const i = y * w + x;
      const c = cls[i];
      const si = nearestSpot(x, y);
      const q = spots[si].toCm(x + 0.5, y + 0.5);
      const r = Math.hypot(q.x, q.y);
      if (r > faceR - tol) {
        if (r < faceR * 1.9 && (c === O || c === K)) anomaly[i] = 2;
        continue;
      }
      const ringPos = r / ringW;
      const frac = ringPos - Math.round(ringPos);
      if (Math.abs(frac) * ringW < tol && Math.round(ringPos) > 0) continue; // ring line
      if (Math.abs(r - ringW * 0.5) < tol || r < 0.12 * ringW) continue; // X ring line, centre cross
      const ring = 10 - Math.floor(r / ringW);
      if (!allowed(ZONE_CLASS(ring), c)) anomaly[i] = 1;
    }
  }

  // vanishing point of the shafts (all arrows are roughly perpendicular to the face)
  let V = shaftVanishingPoint(spots[0], w, h, faceR);
  const faceC = spots[0].center;
  if (!V || !Number.isFinite(V.x)) {
    const far = 3 * Math.max(w, h);
    V = { front: { x: w / 2, y: h / 2 }, left: { x: faceC.x - far, y: faceC.y }, right: { x: faceC.x + far, y: faceC.y }, above: { x: faceC.x, y: faceC.y - far }, below: { x: faceC.x, y: faceC.y + far } }[view] || { x: w / 2, y: h / 2 };
  }

  // ---- Hough transform over anomaly pixels: find the shafts as straight lines ----
  const pts = [];
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) if (anomaly[y * w + x]) pts.push(x, y);
  const nPts = pts.length / 2;
  const NT = 180;
  const cosT = new Float32Array(NT), sinT = new Float32Array(NT);
  for (let t = 0; t < NT; t++) { cosT[t] = Math.cos((t * Math.PI) / NT); sinT[t] = Math.sin((t * Math.PI) / NT); }
  const rhoStep = 1.5;
  const rhoMax = Math.hypot(w, h);
  const NR = Math.ceil((2 * rhoMax) / rhoStep) + 1;
  const acc = new Int32Array(NT * NR);
  const alive = new Uint8Array(nPts).fill(1);
  const vote = (k, d) => {
    const x = pts[2 * k], y = pts[2 * k + 1];
    for (let t = 0; t < NT; t++) acc[t * NR + Math.round((x * cosT[t] + y * sinT[t] + rhoMax) / rhoStep)] += d;
  };
  if (nPts < 250000) for (let k = 0; k < nPts; k++) vote(k, 1);

  const minLen = Math.max(14, 0.9 * ringPx);
  const lineTol = Math.max(2, 0.35 * pxPerCm);
  const clearTol = Math.max(lineTol, 1.8 * pxPerCm); // also clear the vanes
  // shafts vanish against the black ring of a full face; triple spots have no black ring
  const maxGap = (spots.length > 1 ? 0.6 : 2.3) * ringPx;
  const cands = [];
  const maxLines = 40;
  for (let iter = 0; iter < maxLines && nPts < 250000; iter++) {
    let best = 0, bi = -1;
    for (let i = 0; i < acc.length; i++) if (acc[i] > best) { best = acc[i]; bi = i; }
    if (best < minLen) break;
    const t = Math.floor(bi / NR);
    const rho = (bi % NR) * rhoStep - rhoMax;
    const c = cosT[t], sN = sinT[t];
    // pixels on the line, ordered along it
    const on = [];
    for (let k = 0; k < nPts; k++) {
      if (!alive[k]) continue;
      const x = pts[2 * k], y = pts[2 * k + 1];
      if (Math.abs(x * c + y * sN - rho) <= lineTol) on.push({ k, s: -x * sN + y * c });
    }
    on.sort((a, b2) => a.s - b2.s);
    // split into pieces (small gaps), then follow the shaft from its longest piece
    // towards the vanishing point across gaps up to maxGap (the black ring hides black shafts)
    const pieces = [];
    let start = 0;
    const smallGap = Math.max(3, 0.6 * ringPx);
    for (let i = 1; i <= on.length; i++) {
      if (i === on.length || on[i].s - on[i - 1].s > smallGap) { pieces.push(on.slice(start, i)); start = i; }
    }
    const kill = (list) => list.forEach(({ k }) => { if (alive[k]) { alive[k] = 0; vote(k, -1); } });
    if (!pieces.length) continue;
    let mi = 0;
    pieces.forEach((pc, i) => { if (pc.length > pieces[mi].length) mi = i; });
    // which direction along the line is towards V?
    const sV = -V.x * sN + V.y * c;
    const sMain = (pieces[mi][0].s + pieces[mi][pieces[mi].length - 1].s) / 2;
    const step = sV < sMain ? -1 : 1;
    const minPiece = Math.max(3, 0.25 * ringPx);
    let lo = mi, hi = mi;
    const ok = (a2, b2) => b2 >= 0 && b2 < pieces.length && pieces[b2].length >= minPiece &&
      Math.abs((step < 0 ? pieces[a2][0].s - pieces[b2][pieces[b2].length - 1].s : pieces[b2][0].s - pieces[a2][pieces[a2].length - 1].s)) <= maxGap;
    if (step < 0) { while (ok(lo, lo - 1)) lo--; } else { while (ok(hi, hi + 1)) hi++; }
    const run = pieces.slice(lo, hi + 1).flat();
    const sA = run[0].s, sB = run[run.length - 1].s;
    const P = (sv) => ({ x: -sN * sv + c * rho, y: c * sv + sN * rho });
    const A = P(sA), Bp = P(sB);
    const mid = P((sA + sB) / 2);
    // the line must point at the vanishing point of the shafts
    const dx = Bp.x - A.x, dy = Bp.y - A.y;
    const vx = V.x - mid.x, vy = V.y - mid.y;
    const cosAng = Math.abs(dx * vx + dy * vy) / (Math.hypot(dx, dy) * Math.hypot(vx, vy) || 1);
    const pointsAtV = Math.hypot(vx, vy) < 0.4 * ringPx || cosAng > Math.cos((16 * Math.PI) / 180);
    // impact = end of the shaft nearest the vanishing point
    const aNear = Math.hypot(A.x - V.x, A.y - V.y) < Math.hypot(Bp.x - V.x, Bp.y - V.y);
    const endPts = aNear ? run.slice(0, 3) : run.slice(-3);
    const ex = endPts.reduce((tt, o) => tt + pts[2 * o.k], 0) / endPts.length + 0.5;
    const ey = endPts.reduce((tt, o) => tt + pts[2 * o.k + 1], 0) / endPts.length + 0.5;
    const si = nearestSpot(ex, ey);
    const q = spots[si].toCm(ex, ey);
    const insideFace = Math.hypot(q.x, q.y) < faceR + 0.3 * ringW;
    // clear the shaft and its vanes from the vote
    const wide = [];
    for (let k = 0; k < nPts; k++) {
      if (!alive[k]) continue;
      const x = pts[2 * k], y = pts[2 * k + 1];
      const sv = -x * sN + y * c;
      if (sv < sA - clearTol || sv > sB + 6 * clearTol) {
        if (!(sv > sA - 6 * clearTol && sv < sB + clearTol)) continue;
      }
      if (Math.abs(x * c + y * sN - rho) <= clearTol) wide.push({ k });
    }
    kill(run);
    if (pointsAtV) kill(wide);
    if (!pointsAtV || !insideFace) continue;
    const sp = L.spots[si];
    cands.push({ x: q.x + sp.x, y: q.y + sp.y, weight: run.length, img: { x: ex, y: ey }, spot: si, kind: 'line' });
  }

  // ---- arrows seen almost end-on (front photo, near the centre): blobs ----
  const rest = new Uint8Array(w * h);
  for (let k = 0; k < nPts; k++) {
    if (!alive[k]) continue;
    const i = pts[2 * k + 1] * w + pts[2 * k];
    if (anomaly[i] === 1) rest[i] = 1;
  }
  const minArea = Math.max(12, (0.5 * ringPx) ** 2);
  const { comps } = components(rest, w, h, minArea);
  for (const cpt of comps) {
    const list = cpt.pix.map((p) => { const x = p % w, y = (p - x) / w; return { x, y, d: Math.hypot(x - V.x, y - V.y) }; });
    list.sort((a2, b2) => a2.d - b2.d);
    const n = Math.max(3, Math.round(list.length * 0.03));
    let ex = 0, ey = 0;
    for (let k = 0; k < n; k++) { ex += list[k].x; ey += list[k].y; }
    ex = ex / n + 0.5; ey = ey / n + 0.5;
    const si = nearestSpot(ex, ey);
    const q = spots[si].toCm(ex, ey);
    const sp = L.spots[si];
    cands.push({ x: q.x + sp.x, y: q.y + sp.y, weight: cpt.count * 0.5, img: { x: ex, y: ey }, spot: si, kind: 'blob' });
  }
  return cands;
}

/**
 * Combine candidates from several photos into at most `maxArrows` impacts.
 * perPhoto: array of candidate arrays.
 */
export function fuse(perPhoto, layoutObj, maxArrows) {
  const triple = layoutObj.spots.length > 1;
  const tolCm = triple ? 0.7 * layoutObj.ringW : Math.max(0.6, 0.45 * layoutObj.ringW);
  const all = [];
  perPhoto.forEach((list, pi) => list.forEach((c) => all.push({ ...c, photo: pi })));
  all.sort((a, b) => (b.kind === 'line') - (a.kind === 'line') || b.weight - a.weight);
  const clusters = [];
  for (const c of all) {
    const hit = clusters.find((k) => (!triple || k.spot === c.spot) && Math.hypot(k.x - c.x, k.y - c.y) < tolCm);
    if (hit) {
      hit.items.push(c);
      // average the shaft-based impacts; end-on blobs only count if nothing better
      const use = hit.items.some((i) => i.kind === 'line') ? hit.items.filter((i) => i.kind === 'line') : hit.items;
      const tw = use.reduce((t, i) => t + i.weight, 0);
      hit.x = use.reduce((t, i) => t + i.x * i.weight, 0) / tw;
      hit.y = use.reduce((t, i) => t + i.y * i.weight, 0) / tw;
      hit.photos.add(c.photo);
      hit.weight += c.weight;
    } else clusters.push({ x: c.x, y: c.y, weight: c.weight, items: [c], photos: new Set([c.photo]), spot: c.spot });
  }
  const rank = (a, b) => b.photos.size - a.photos.size || b.weight - a.weight;
  clusters.sort(rank);
  let picked;
  if (triple) {
    // a triple face has one arrow per spot
    picked = layoutObj.spots.map((_, si) => clusters.find((k) => k.spot === si)).filter(Boolean);
  } else picked = clusters.slice(0, maxArrows);
  return picked.slice(0, maxArrows).map((k) => ({
    x: Math.round(k.x * 100) / 100,
    y: Math.round(k.y * 100) / 100,
    seenIn: k.photos.size,
    confident: k.photos.size >= Math.min(2, perPhoto.length),
  }));
}

/** Draw the photo with the detected rings and impacts, for the user to check. */
export function drawOverlay(canvas, photo, reg, cands) {
  canvas.width = photo.w;
  canvas.height = photo.h;
  const g = canvas.getContext('2d');
  g.drawImage(photo.canvas, 0, 0);
  if (!reg?.ok) return;
  const L = reg.layout;
  g.lineWidth = Math.max(2, photo.w / 400);
  for (const s of reg.spots) {
    for (let k = L.minRing; k <= 10; k += L.minRing === 1 ? 2 : 1) {
      const r = (11 - k) * L.ringW;
      g.beginPath();
      for (let a = 0; a <= 64; a++) {
        const p = s.fromCm(Math.cos((a / 64) * 2 * Math.PI) * r, Math.sin((a / 64) * 2 * Math.PI) * r);
        if (a) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
      }
      g.strokeStyle = 'rgba(0,229,255,0.85)';
      g.stroke();
    }
  }
  for (const c of cands || []) {
    g.beginPath();
    g.arc(c.img.x, c.img.y, Math.max(6, photo.w / 90), 0, 2 * Math.PI);
    g.fillStyle = '#39ff14';
    g.strokeStyle = '#000';
    g.fill();
    g.stroke();
  }
}
