// Auto Scoring engine v2 (beta) – built and tested on real indoor photos.
//
//  1) find the target face and 2) its rings  → registerFace() in vision.js (perspective of the face)
//  3) flatten each photo to a straight-on view of the face (fixed px per cm) and find the arrow
//     shafts there: a shaft is a pair of long, parallel edges about one shaft-width apart, with
//     wood/carbon between them that differs from the paper on both sides. Old holes and printed
//     grid or ring lines do not pass these tests. Each shaft is found in its own direction – arrows
//     are not parallel when the camera is close.
//  4) the end of the shaft that is in the paper is the end nearer the point below the camera
//     (the nock end is always nearer the camera). From there we walk along the shaft until it
//     really ends, so a shaft that fades against a ring of similar colour is still followed.
//  5) combine the left, middle and right photos: an arrow seen in two or three photos is reliable;
//     the side photos set the precise position.

import { layout } from './target.js';
import { loadPhoto, registerFace } from './vision.js';

const F35 = 26; // typical phone main camera, 35 mm equivalent focal length

// ---------------- loading: registration copy + full-resolution crop ----------------
export async function loadForScoring(file) {
  const photo = await loadPhoto(file); // ≤1800 px copy for finding the face
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Could not read the photo'));
      i.src = url;
    });
    photo.original = img;
    photo.ow = img.naturalWidth;
    photo.oh = img.naturalHeight;
  } finally {
    URL.revokeObjectURL(url);
  }
  return photo;
}

// ---------------- 3a) flatten the face ----------------
/** Straight-on view of the whole face layout at `PX` pixels per cm. */
export function rectify(photo, reg, faceKind, faceSize) {
  const L = layout(faceKind, faceSize);
  const B = L.bounds;
  const PX = Math.max(6, Math.min(20, 1000 / Math.max(B.w, B.h)));
  const W = Math.round(B.w * PX), H = Math.round(B.h * PX);
  const sp0 = reg.spots[0];
  const s0 = L.spots[0];
  // where the face is in the full-resolution photo
  const scale = photo.ow / photo.w;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [u, v] of [[B.x, B.y], [B.x + B.w, B.y], [B.x, B.y + B.h], [B.x + B.w, B.y + B.h], [B.x + B.w / 2, B.y], [B.x + B.w / 2, B.y + B.h], [B.x, B.y + B.h / 2], [B.x + B.w, B.y + B.h / 2]]) {
    const p = sp0.fromCm(u - s0.x, v - s0.y);
    x0 = Math.min(x0, p.x * scale); y0 = Math.min(y0, p.y * scale);
    x1 = Math.max(x1, p.x * scale); y1 = Math.max(y1, p.y * scale);
  }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(photo.ow, Math.ceil(x1)); y1 = Math.min(photo.oh, Math.ceil(y1));
  // crop at (close to) full resolution, at most ~2800 px across
  const k = Math.min(1, 2800 / Math.max(x1 - x0, y1 - y0, 1));
  const cw = Math.max(1, Math.round((x1 - x0) * k)), ch = Math.max(1, Math.round((y1 - y0) * k));
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(photo.original, x0, y0, x1 - x0, y1 - y0, 0, 0, cw, ch);
  const src = g.getImageData(0, 0, cw, ch).data;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const p = sp0.fromCm(B.x + (i + 0.5) / PX - s0.x, B.y + (j + 0.5) / PX - s0.y);
      const sx = (p.x * scale - x0) * k - 0.5, sy = (p.y * scale - y0) * k - 0.5;
      const o = 4 * (j * W + i);
      if (!(sx >= 0 && sy >= 0 && sx < cw - 1 && sy < ch - 1)) { out[o + 3] = 0; continue; }
      const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy;
      const a = 4 * (iy * cw + ix), b = a + 4, c = a + 4 * cw, d = c + 4;
      for (let ch2 = 0; ch2 < 3; ch2++) {
        out[o + ch2] = (src[a + ch2] * (1 - fx) + src[b + ch2] * fx) * (1 - fy) + (src[c + ch2] * (1 - fx) + src[d + ch2] * fx) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, W, H, PX, B, L };
}

// ---------------- foot point of the camera on the face plane ----------------
function solve8(A, b) {
  const n = 8;
  const M = A.map((r, i) => [...r, b[i]]);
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
  return M.map((r, i) => r[n] / r[i]);
}
/** Camera position projected onto the face plane, in rectified pixels. */
export function footPoint(photo, reg, rect) {
  const { B, PX, L } = rect;
  const sp0 = reg.spots[0], s0 = L.spots[0];
  const scale = photo.ow / photo.w;
  // homography: rectified px -> full-res photo px, from 9 correspondences (least squares)
  const A = [], bb = [];
  for (const fu of [0.15, 0.5, 0.85]) for (const fv of [0.15, 0.5, 0.85]) {
    const u = B.w * fu * PX, v = B.h * fv * PX;
    const p = sp0.fromCm(B.x + u / PX - s0.x, B.y + v / PX - s0.y);
    const x = p.x * scale, y = p.y * scale;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); bb.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); bb.push(y);
  }
  const N = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const r = new Array(8).fill(0);
  for (let k = 0; k < A.length; k++) for (let i = 0; i < 8; i++) {
    r[i] += A[k][i] * bb[k];
    for (let j = 0; j < 8; j++) N[i][j] += A[k][i] * A[k][j];
  }
  const h = solve8(N, r);
  if (!h) return { x: rect.W / 2, y: -1e5 };
  const Hm = [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
  const w = photo.ow, hh = photo.oh;
  const f = (F35 / 36) * Math.max(w, hh);
  const Ki = [[1 / f, 0, -w / 2 / f], [0, 1 / f, -hh / 2 / f], [0, 0, 1]];
  const M = Ki.map((row) => [0, 1, 2].map((j) => row[0] * Hm[0][j] + row[1] * Hm[1][j] + row[2] * Hm[2][j]));
  const c1 = [M[0][0], M[1][0], M[2][0]], c2 = [M[0][1], M[1][1], M[2][1]], c3 = [M[0][2], M[1][2], M[2][2]];
  const lam = (Math.hypot(...c1) + Math.hypot(...c2)) / 2;
  const r1 = c1.map((x) => x / lam), r2 = c2.map((x) => x / lam), t = c3.map((x) => x / lam);
  const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  // camera centre C = -Rᵀ t, with R = [r1 r2 r3] as columns
  const Cx = -(r1[0] * t[0] + r1[1] * t[1] + r1[2] * t[2]);
  const Cy = -(r2[0] * t[0] + r2[1] * t[1] + r2[2] * t[2]);
  void r3;
  return { x: Cx, y: Cy };
}

// ---------------- colour helpers ----------------
function toLab(data, W, H) {
  // 8-bit Lab as in OpenCV: L*2.55, a+128, b+128
  const out = new Float32Array(W * H * 3);
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; lin[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
  const fxyz = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  for (let p = 0, o = 0; p < W * H; p++, o += 4) {
    const r = lin[data[o]], g = lin[data[o + 1]], b = lin[data[o + 2]];
    const X = (0.412453 * r + 0.35758 * g + 0.180423 * b) / 0.950456;
    const Y = 0.212671 * r + 0.71516 * g + 0.072169 * b;
    const Z = (0.019334 * r + 0.119193 * g + 0.950227 * b) / 1.088754;
    const fx = fxyz(X), fy = fxyz(Y), fz = fxyz(Z);
    const Lv = Y > 0.008856 ? 116 * fy - 16 : 903.3 * Y;
    out[3 * p] = Lv * 2.55;
    out[3 * p + 1] = 500 * (fx - fy) + 128;
    out[3 * p + 2] = 200 * (fy - fz) + 128;
  }
  return out;
}

// ---------------- 3b) line segments (compact LSD-style region growing) ----------------
function lineSegments(rect, minLenCm) {
  const { data, W: W0, H: H0, PX: PX0 } = rect;
  // as in LSD: Gaussian blur (σ 0.75) and scale to 80 % – removes paper texture and noise
  const g0 = new Float32Array(W0 * H0);
  for (let p = 0, o = 0; p < W0 * H0; p++, o += 4) g0[p] = data[o + 3] ? 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2] : 0;
  const kern = [0, 0.0152, 0.2188, 0.5322, 0.2188, 0.0152, 0]; // σ = 0.6/0.8 = 0.75 px (LSD default)
  const tmp = new Float32Array(W0 * H0);
  for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) {
    let t = 0;
    for (let k = -3; k <= 3; k++) t += kern[k + 3] * g0[y * W0 + Math.min(W0 - 1, Math.max(0, x + k))];
    tmp[y * W0 + x] = t;
  }
  const blur0 = new Float32Array(W0 * H0);
  for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) {
    let t = 0;
    for (let k = -3; k <= 3; k++) t += kern[k + 3] * tmp[Math.min(H0 - 1, Math.max(0, y + k)) * W0 + x];
    blur0[y * W0 + x] = t;
  }
  const SC = 0.8;
  const W = Math.floor(W0 * SC), H = Math.floor(H0 * SC), PX = PX0 * SC;
  const bl = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.min(W0 - 1.001, x / SC), sy = Math.min(H0 - 1.001, y / SC);
    const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, p = iy * W0 + ix;
    bl[y * W + x] = (blur0[p] * (1 - fx) + blur0[p + 1] * fx) * (1 - fy) + (blur0[p + W0] * (1 - fx) + blur0[p + W0 + 1] * fx) * fy;
  }
  // 2×2 gradient (as in LSD)
  const mag = new Float32Array(W * H), ang = new Float32Array(W * H);
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const p = y * W + x;
    const A = bl[p], Bv = bl[p + 1], C = bl[p + W], D = bl[p + W + 1];
    const gx = (Bv + D - A - C) / 2, gy = (C + D - A - Bv) / 2;
    const m = Math.hypot(gx, gy);
    mag[p] = m;
    ang[p] = Math.atan2(gx, -gy); // level-line angle
  }
  const thr = 5.2;
  const tau = (22.5 * Math.PI) / 180;
  // pixels by decreasing gradient (bucket sort)
  const NBk = 1024;
  let maxM = 0;
  for (let p = 0; p < W * H; p++) if (mag[p] > maxM) maxM = mag[p];
  const buckets = Array.from({ length: NBk }, () => []);
  for (let p = 0; p < W * H; p++) if (mag[p] > thr) buckets[Math.min(NBk - 1, Math.floor((mag[p] / maxM) * NBk))].push(p);
  const used = new Uint8Array(W * H);
  const segs = [];
  const minLen = minLenCm * PX;
  const angDiff = (a, b) => { let d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
  const region = [];
  for (let bk = NBk - 1; bk >= 0; bk--) {
    for (const seed of buckets[bk]) {
      if (used[seed]) continue;
      region.length = 0;
      region.push(seed);
      used[seed] = 1;
      let th = ang[seed], sc = Math.cos(th), ss = Math.sin(th);
      for (let q = 0; q < region.length; q++) {
        const p = region[q];
        const x = p % W, y = (p - x) / W;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W - 1 || yy >= H - 1) continue;
          const n = yy * W + xx;
          if (used[n] || mag[n] <= thr) continue;
          if (angDiff(ang[n], th) > tau) continue;
          used[n] = 1;
          region.push(n);
          sc += Math.cos(ang[n]); ss += Math.sin(ang[n]);
          th = Math.atan2(ss, sc);
        }
      }
      if (region.length < minLen * 0.6) continue;
      // rectangle: weighted centre and principal direction
      let sw = 0, mx = 0, my = 0;
      for (const p of region) { const x = p % W, y = (p - x) / W, w = mag[p]; sw += w; mx += x * w; my += y * w; }
      mx /= sw; my /= sw;
      let sxx = 0, syy = 0, sxy = 0;
      for (const p of region) { const x = p % W - mx, y = (p - (p % W)) / W - my, w = mag[p]; sxx += x * x * w; syy += y * y * w; sxy += x * y * w; }
      const dir = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      const ux = Math.cos(dir), uy = Math.sin(dir);
      let lo = Infinity, hi = -Infinity, wlo = Infinity, whi = -Infinity;
      for (const p of region) {
        const x = p % W - mx, y = (p - (p % W)) / W - my;
        const t = x * ux + y * uy, s = -x * uy + y * ux;
        if (t < lo) lo = t; if (t > hi) hi = t; if (s < wlo) wlo = s; if (s > whi) whi = s;
      }
      const len = hi - lo, wid = Math.max(1, whi - wlo);
      if (len < minLen || wid > Math.max(7, 0.45 * PX)) continue;
      if (region.length / (len * wid) < 0.3) continue;
      segs.push({ x1: (mx + ux * lo) / SC, y1: (my + uy * lo) / SC, x2: (mx + ux * hi) / SC, y2: (my + uy * hi) / SC, len: len / SC });
    }
  }
  return segs;
}

// ---------------- 3c) join collinear pieces into lines ----------------
function mergeLines(segs, PX) {
  const items = segs.map((s) => ({ a: ((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) % Math.PI) + Math.PI) % Math.PI, ...s })).sort((p, q) => q.len - p.len);
  const used = new Uint8Array(items.length);
  const out = [];
  const angtol = (3 * Math.PI) / 180, offtol = 4 * (PX / 20) + 1, gaptol = 2.5 * PX;
  for (let i = 0; i < items.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = items[i];
    const ux = Math.cos(s.a), uy = Math.sin(s.a), ox = s.x1, oy = s.y1;
    const t1 = (s.x1 - ox) * ux + (s.y1 - oy) * uy, t2 = (s.x2 - ox) * ux + (s.y2 - oy) * uy;
    let lo = Math.min(t1, t2), hi = Math.max(t1, t2);
    let changed = true;
    while (changed) {
      changed = false;
      for (let j = 0; j < items.length; j++) {
        if (used[j]) continue;
        const t = items[j];
        let da = Math.abs(t.a - s.a); da = Math.min(da, Math.PI - da);
        if (da > angtol) continue;
        const d1 = Math.abs(-(t.x1 - ox) * uy + (t.y1 - oy) * ux), d2 = Math.abs(-(t.x2 - ox) * uy + (t.y2 - oy) * ux);
        if (Math.max(d1, d2) > offtol) continue;
        const a1 = (t.x1 - ox) * ux + (t.y1 - oy) * uy, b1 = (t.x2 - ox) * ux + (t.y2 - oy) * uy;
        const mn = Math.min(a1, b1), mxv = Math.max(a1, b1);
        if (mn > hi + gaptol || mxv < lo - gaptol) continue;
        lo = Math.min(lo, mn); hi = Math.max(hi, mxv); used[j] = 1; changed = true;
      }
    }
    out.push({ a: s.a, ux, uy, ox, oy, lo, hi, len: hi - lo });
  }
  return out;
}

// ---------------- 3d) shafts = pairs of parallel lines one shaft-width apart ----------------
function pairShafts(lines, PX, diaCm) {
  const Wd = diaCm * PX;
  const longl = lines.filter((l) => l.len >= 3 * PX);
  const shafts = [];
  for (let i = 0; i < longl.length; i++) for (let j = i + 1; j < longl.length; j++) {
    const A = longl[i], Bl = longl[j];
    let da = Math.abs(A.a - Bl.a); da = Math.min(da, Math.PI - da);
    if (da > (6 * Math.PI) / 180) continue;
    const bmx = Bl.ox + (Bl.ux * (Bl.lo + Bl.hi)) / 2, bmy = Bl.oy + (Bl.uy * (Bl.lo + Bl.hi)) / 2;
    const sep = Math.abs(-(bmx - A.ox) * A.uy + (bmy - A.oy) * A.ux);
    if (!(0.55 * Wd <= sep && sep <= 2.2 * Wd)) continue;
    const t1 = (Bl.ox + Bl.ux * Bl.lo - A.ox) * A.ux + (Bl.oy + Bl.uy * Bl.lo - A.oy) * A.uy;
    const t2 = (Bl.ox + Bl.ux * Bl.hi - A.ox) * A.ux + (Bl.oy + Bl.uy * Bl.hi - A.oy) * A.uy;
    const lo = Math.max(A.lo, Math.min(t1, t2)), hi = Math.min(A.hi, Math.max(t1, t2));
    if (hi - lo < 0.5 * Math.min(A.len, Bl.len)) continue;
    const lo2 = Math.min(A.lo, Math.min(t1, t2)), hi2 = Math.max(A.hi, Math.max(t1, t2));
    const nx = -A.uy, ny = A.ux;
    const side = (bmx - A.ox) * nx + (bmy - A.oy) * ny;
    const cx0 = A.ox + (nx * side) / 2, cy0 = A.oy + (ny * side) / 2;
    shafts.push({ p1: { x: cx0 + A.ux * lo2, y: cy0 + A.uy * lo2 }, p2: { x: cx0 + A.ux * hi2, y: cy0 + A.uy * hi2 }, len: hi2 - lo2, sep, score: hi - lo });
  }
  shafts.sort((p, q) => q.score - p.score);
  const keep = [];
  for (const s of shafts) {
    const mx = (s.p1.x + s.p2.x) / 2, my = (s.p1.y + s.p2.y) / 2;
    const dup = keep.some((k) => {
      const L = Math.hypot(k.p2.x - k.p1.x, k.p2.y - k.p1.y) || 1;
      const d = Math.abs((k.p2.x - k.p1.x) * (k.p1.y - my) - (k.p1.x - mx) * (k.p2.y - k.p1.y)) / L;
      let ang = Math.abs((Math.atan2(k.p2.y - k.p1.y, k.p2.x - k.p1.x) - Math.atan2(s.p2.y - s.p1.y, s.p2.x - s.p1.x)) % Math.PI);
      ang = Math.min(ang, Math.PI - ang);
      return d < 1.2 * Wd && ang < (8 * Math.PI) / 180;
    });
    if (!dup) keep.push(s);
  }
  return keep;
}

// ---------------- 4) shaft checks and the end in the paper ----------------
function labAt(lab, W, H, x, y) {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= W || yi >= H) return null;
  const o = 3 * (yi * W + xi);
  return [lab[o], lab[o + 1], lab[o + 2]];
}
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

function interiorContrast(lab, W, H, s, Wd) {
  const L = Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y) || 1;
  const ux = (s.p2.x - s.p1.x) / L, uy = (s.p2.y - s.p1.y) / L, nx = -uy, ny = ux;
  const off = Math.max(1.4 * Wd, 0.8 * s.sep + 0.5 * Wd);
  const ds = [];
  for (let t = 0; t < L; t += 3) {
    const x = s.p1.x + ux * t, y = s.p1.y + uy * t;
    const c = labAt(lab, W, H, x, y), a = labAt(lab, W, H, x + nx * off, y + ny * off), b = labAt(lab, W, H, x - nx * off, y - ny * off);
    if (!c || !a || !b) continue;
    ds.push(Math.min(dist3(c, a), dist3(c, b)));
  }
  return median(ds);
}

function walkToEnd(lab, W, H, s, F, PX, Wd) {
  const d1 = Math.hypot(s.p1.x - F.x, s.p1.y - F.y), d2 = Math.hypot(s.p2.x - F.x, s.p2.y - F.y);
  const e = d1 < d2 ? s.p1 : s.p2, far = d1 < d2 ? s.p2 : s.p1;
  const L = Math.hypot(far.x - e.x, far.y - e.y) || 1;
  const ux = (far.x - e.x) / L, uy = (far.y - e.y) / L, nx = -uy, ny = ux;
  const cols = [];
  for (let t = 0.5 * Wd; t < 3 * PX; t += 2) { const c = labAt(lab, W, H, e.x + ux * t, e.y + uy * t); if (c) cols.push(c); }
  if (!cols.length) return { e, far };
  const shaft = [0, 1, 2].map((k) => median(cols.map((c) => c[k])));
  let best = 0, misses = 0;
  for (let t = -1; t > -8 * PX; t -= 1) {
    const x = e.x + ux * t, y = e.y + uy * t;
    const c = labAt(lab, W, H, x, y), a = labAt(lab, W, H, x + nx * 1.4 * Wd, y + ny * 1.4 * Wd), b = labAt(lab, W, H, x - nx * 1.4 * Wd, y - ny * 1.4 * Wd);
    if (!c || !a || !b) break;
    const side = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    if (dist3(c, shaft) < 22 && dist3(c, side) > 14) { best = t; misses = 0; }
    else if (++misses > 0.35 * PX) break;
  }
  return { e: { x: e.x + ux * best, y: e.y + uy * best }, far };
}

/**
 * Find arrow impacts in one photo.
 * Returns { rect, F, impacts:[{x, y (cm, layout coords), len (cm), img:{x,y}, far:{x,y}}] }
 */
export function findImpacts(photo, reg, faceKind, faceSize, diaMm = 7) {
  const rect = rectify(photo, reg, faceKind, faceSize);
  const F = footPoint(photo, reg, rect);
  const { W, H, PX, B, L } = rect;
  const dia = diaMm / 10;
  const Wd = dia * PX;
  const segs = lineSegments(rect, 1.2);
  const lines = mergeLines(segs, PX);
  let shafts = pairShafts(lines, PX, dia).filter((s) => s.len >= 8 * PX && s.sep <= 2.3 * Wd);
  const lab = toLab(rect.data, W, H);
  shafts = shafts.filter((s) => interiorContrast(lab, W, H, s, Wd) > 16);
  const faceR = L.spots[0].R;
  const impacts = [];
  for (const s of shafts) {
    const { e, far } = walkToEnd(lab, W, H, s, F, PX, Wd);
    const x = B.x + e.x / PX, y = B.y + e.y / PX;
    // must end on (or right next to) a face/spot
    const near = Math.min(...L.spots.map((sp) => Math.hypot(x - sp.x, y - sp.y)));
    if (near > faceR + 1) continue;
    impacts.push({ x, y, len: s.len / PX, img: e, far });
  }
  return { rect, F, impacts };
}

/**
 * 5) Combine the photos. views: { left?, middle?, right?: impacts[] }.
 * Side photos count double for the position. Returns up to n arrows with `seenIn` (number of photos).
 */
export function combineViews(views, faceLayout, n) {
  const weight = { left: 2, right: 2, middle: 1 };
  const ring = faceLayout.ringW;
  const cands = [];
  for (const [k, list] of Object.entries(views)) for (const a of list) cands.push({ ...a, view: k, w: weight[k] || 1 });
  cands.sort((p, q) => q.len - p.len);
  const clusters = [];
  for (const c of cands) {
    let best = null;
    for (const cl of clusters) {
      if (cl.views.has(c.view)) continue;
      const d = Math.hypot(cl.x - c.x, cl.y - c.y);
      if (d <= ring && (!best || d < best.d)) best = { d, cl };
    }
    if (best) {
      const cl = best.cl;
      cl.items.push(c); cl.views.add(c.view);
      const ws = cl.items.reduce((t, i) => t + i.w, 0);
      cl.x = cl.items.reduce((t, i) => t + i.x * i.w, 0) / ws;
      cl.y = cl.items.reduce((t, i) => t + i.y * i.w, 0) / ws;
      cl.len = Math.max(cl.len, c.len);
    } else clusters.push({ x: c.x, y: c.y, items: [c], views: new Set([c.view]), len: c.len });
  }
  const sideN = (cl) => (cl.views.has('left') ? 1 : 0) + (cl.views.has('right') ? 1 : 0);
  clusters.sort((p, q) => q.views.size - p.views.size || sideN(q) - sideN(p) || q.len - p.len);
  let picked = clusters;
  if (faceLayout.spots.length > 1) {
    // triple faces: one arrow per spot
    const bySpot = new Map();
    for (const cl of clusters) {
      let si = 0, bd = Infinity;
      faceLayout.spots.forEach((sp, i) => { const d = Math.hypot(cl.x - sp.x, cl.y - sp.y); if (d < bd) { bd = d; si = i; } });
      if (!bySpot.has(si)) bySpot.set(si, cl);
    }
    picked = [...bySpot.values()];
  }
  return picked.slice(0, n).map((cl) => ({ x: Math.round(cl.x * 100) / 100, y: Math.round(cl.y * 100) / 100, seenIn: cl.views.size }));
}

export { registerFace };

/** Draw the flattened face with the shafts and impacts (for checking in the app). */
export function drawResult(canvas, res) {
  const { rect, impacts } = res;
  canvas.width = rect.W; canvas.height = rect.H;
  const g = canvas.getContext('2d');
  g.putImageData(new ImageData(rect.data, rect.W, rect.H), 0, 0);
  g.lineWidth = Math.max(2, rect.W / 300);
  for (const a of impacts) {
    g.strokeStyle = 'rgba(192,38,255,0.9)';
    g.beginPath(); g.moveTo(a.img.x, a.img.y); g.lineTo(a.far.x, a.far.y); g.stroke();
    g.fillStyle = '#39ff14'; g.strokeStyle = '#000';
    g.beginPath(); g.arc(a.img.x, a.img.y, Math.max(6, rect.W / 90), 0, 2 * Math.PI); g.fill(); g.stroke();
  }
}
