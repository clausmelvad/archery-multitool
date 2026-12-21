import { h, toast, fmtDate } from '../ui.js';
import { store } from '../store.js';
import { createTarget, layout, scoreAt, usesInnerTen, migrateVegas, ringColor } from '../target.js';
import { shaftDiameter } from './score.js';
import { loadForScoring, registerFace, findImpacts, combineViews, drawResult as drawFlat } from '../vision2.js';

const COL = 'scoreSessions';
const MAX_ENDS = 200;

const VIEWS = [
  ['left', 'Left', 'Stand about 1 m to the left of the face and aim at its centre.'],
  ['middle', 'Middle', 'Straight in front of the face, about 1 m away.'],
  ['right', 'Right', 'Stand about 1 m to the right and aim at the centre.'],
];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.6"/><circle cx="12" cy="12.5" r="1" fill="currentColor"/></svg>`;

const betaBanner = () =>
  h('div', { class: 'card beta-card' },
    h('div', { class: 'row tight', style: 'gap:8px;margin-bottom:6px' }, h('span', { class: 'beta' }, 'BETA'), h('strong', {}, 'Automatic scoring from photos')),
    h('p', { class: 'small', style: 'margin:0' },
      'The app suggests where your arrows hit from photos of the target. It can miss arrows or misplace them, especially in poor light, so always check and adjust the arrows before saving.'));

function renderPick(root) {
  const sessions = store.list(COL);
  const open = sessions.filter((s) => !s.done);
  const list = open.length ? open : sessions;
  root.append(
    betaBanner(),
    h('div', { class: 'section-title' }, 'Score into which session?'),
    list.length
      ? h('ul', { class: 'list' }, list.map((ss) =>
          h('li', {}, h('a', { href: `#/autoscore/${ss.id}` },
            h('div', { class: 'main' }, h('strong', {}, ss.name || 'Session'), h('small', {}, [fmtDate(ss.date), `${ss.distance} m`, `${ss.size} cm ${ss.face === 'full' ? 'face' : 'triple'}`].join(' · '))),
            h('span', { class: 'chev' }, '›')))))
      : h('div', { class: 'empty card' }, 'No sessions yet.'),
    h('a', { class: 'btn block', style: 'margin-top:12px', href: '#/score/new' }, '+ New session in Score Logger'),
    h('p', { class: 'muted small' }, 'Tip: start the session in Score Logger, then come here for each end, or tap “Photo (beta)” while scoring.'),
  );
}

function renderCapture(root, ctx, ss) {
  ctx.setTitle('Auto Scoring');
  const L = layout(ss.face, ss.size);
  const inner = usesInnerTen(store.find('bows', ss.bowId)?.type, ss.size);
  const perEnd = ss.face === 'full' ? ss.perEnd : 3;
  const results = {}; // view -> { photo, reg, cands, error }
  let arrows = []; // [{key, x, y, seen}]
  let edited = false;

  const lastEmpty = ss.ends.length && !ss.ends[ss.ends.length - 1].length;
  const endNo = lastEmpty ? ss.ends.length : ss.ends.length + 1;

  // ---------- photo slots ----------
  const slots = h('div', { class: 'photo-grid' });
  const slotEls = {};
  for (const [view, label, hint] of VIEWS) {
    const input = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    const canvas = h('canvas', { class: 'photo-canvas', hidden: true });
    const status = h('div', { class: 'small muted' }, hint);
    const btn = h('button', { class: 'btn small primary', onclick: () => input.click() }, 'Take photo');
    const remove = h('button', { class: 'btn small ghost', hidden: true, onclick: () => { delete results[view]; canvas.hidden = true; remove.hidden = true; btn.textContent = 'Take photo'; status.className = 'small muted'; status.textContent = hint; recompute(); } }, 'Remove');
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      status.className = 'small';
      status.textContent = 'Analysing…';
      btn.disabled = true;
      await new Promise((r) => setTimeout(r, 30));
      try {
        const photo = await loadForScoring(file);
        const reg = registerFace(photo, ss.face, ss.size);
        let cands = [];
        if (reg.ok) {
          const res = findImpacts(photo, reg, ss.face, ss.size, shaftDiameter(ss));
          cands = res.impacts;
          drawFlat(canvas, res); // the face seen straight on, with the shafts found
        } else {
          canvas.width = photo.w; canvas.height = photo.h;
          canvas.getContext('2d').drawImage(photo.canvas, 0, 0);
        }
        results[view] = { reg, cands };
        canvas.hidden = false;
        remove.hidden = false;
        btn.textContent = 'Retake';
        if (reg.ok) {
          status.className = 'small ok-text';
          status.textContent = `✓ Face found · ${cands.length} possible ${cands.length === 1 ? 'arrow' : 'arrows'}`;
        } else {
          status.className = 'small err-text';
          status.textContent = reg.error;
        }
      } catch (e) {
        console.error(e);
        status.className = 'small err-text';
        status.textContent = e.message || 'Could not analyse the photo.';
      }
      btn.disabled = false;
      recompute();
    });
    const el = h('div', { class: 'card photo-slot' }, h('strong', {}, label), status, canvas, btn, remove, input);
    slotEls[view] = el;
    slots.append(el);
  }

  // ---------- result ----------
  const resultBox = h('div', { hidden: true });
  const target = createTarget({
    kind: ss.face, size: ss.size, interactive: true, diameter: shaftDiameter(ss),
    onPlace: (key, x, y) => {
      const a = arrows.find((q) => q.key === key);
      if (a) Object.assign(a, { x, y, seen: a.seen });
      else if (arrows.length < perEnd) arrows.push({ key, x, y, seen: 0 });
      else toast(`This end already has ${perEnd} arrows`);
      edited = true;
      drawResult();
    },
    onRemove: (key) => { arrows = arrows.filter((q) => q.key !== key); edited = true; drawResult(); },
  });
  const tray = h('div', { class: 'arrow-chips', style: 'justify-content:center;margin:6px 0' });
  const chips = h('div', { class: 'card', style: 'padding:10px 14px' });
  const saveBtn = h('button', { class: 'btn primary block' }, `Save as end ${endNo}`);
  resultBox.append(
    h('div', { class: 'section-title' }, 'Check the result'),
    h('p', { class: 'small muted', style: 'margin:0 0 8px' }, 'Drag arrows to correct them, drag them off the face to remove, or drag in missing arrows from below. Orange ring = seen in only one photo – check these first.'),
    target.el, tray, chips, saveBtn,
  );

  function recompute() {
    const ok = Object.entries(results).filter(([, r]) => r.reg?.ok);
    if (!ok.length) {
      resultBox.hidden = true;
      return;
    }
    if (edited && !confirm('Update the arrows from the photos? Your manual corrections will be replaced.')) return;
    edited = false;
    const fused = combineViews(Object.fromEntries(ok.map(([v, r]) => [v, r.cands])), L, perEnd);
    arrows = fused.map((f, i) => ({ key: 'a' + i, x: f.x, y: f.y, seen: f.seenIn }));
    const first = resultBox.hidden;
    resultBox.hidden = false;
    drawResult();
    if (first) setTimeout(() => resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  function drawResult() {
    const multi = Object.values(results).filter((r) => r.reg?.ok).length > 1;
    target.setArrows(arrows.map((a, i) => ({
      key: a.key, x: a.x, y: a.y, label: ss.numbered ? String(i + 1) : '',
      stroke: multi && a.seen < 2 ? '#ff9f1a' : undefined,
    })));
    const free = perEnd - arrows.length;
    tray.replaceChildren(...Array.from({ length: Math.max(0, free) }, (_, i) => {
      const key = 'm' + Date.now().toString(36) + i;
      const c = h('span', { class: 'chip', style: `background:transparent;color:${ringColor()};border:3px solid ${ringColor()};min-width:44px;height:44px;border-radius:50%;touch-action:none;font-weight:800` }, '➶');
      c.addEventListener('touchstart', (e) => target.dragFromTray(key, '', e), { passive: false });
      c.addEventListener('mousedown', (e) => target.dragFromTray(key, '', e));
      return c;
    }));
    const scored = arrows.map((a) => scoreAt(L, a.x, a.y, shaftDiameter(ss), inner)).sort((a, b) => b.value - a.value || (b.label === 'X') - (a.label === 'X'));
    const sum = scored.reduce((t, s) => t + s.value, 0);
    chips.replaceChildren(
      h('div', { class: 'arrow-chips' }, scored.map((s) => h('span', { class: `chip s-${s.label.toLowerCase()}` }, s.label)),
        ...Array.from({ length: Math.max(0, free) }, () => h('span', { class: 'chip ghost' }, '·'))),
      h('div', { style: 'margin-top:8px' }, h('span', { class: 'muted small' }, 'End total '), h('b', { style: 'font-size:20px' }, sum),
        free > 0 ? h('span', { class: 'muted small' }, `  · ${free} arrow(s) not found – drag them in or save without`) : ''),
    );
  }

  saveBtn.addEventListener('click', () => {
    if (!arrows.length) return toast('No arrows to save');
    const fresh = store.find(COL, ss.id) || ss;
    if (!Array.isArray(fresh.ends) || !fresh.ends.length) fresh.ends = [[]];
    const last = fresh.ends[fresh.ends.length - 1];
    if (last.length) {
      if (fresh.ends.length >= MAX_ENDS) return toast('Maximum 200 ends reached');
      fresh.ends.push([]);
    }
    const end = fresh.ends[fresh.ends.length - 1];
    arrows.forEach((a, i) => {
      const k = fresh.numbered ? 'n' + (i + 1) : 's' + i;
      end.push({ k, n: fresh.numbered ? i + 1 : null, x: a.x, y: a.y, auto: true });
    });
    fresh.current = fresh.ends.length - 1;
    fresh.done = false;
    store.save(COL, fresh);
    toast(`End ${fresh.ends.length} saved`);
    ctx.navigate(`score/${fresh.id}`);
  });

  root.append(
    betaBanner(),
    h('p', { class: 'small muted', style: 'margin:4px 2px 10px' }, `${ss.name} · ${ss.size} cm ${ss.face === 'full' ? 'face' : ss.face === 'vertical' ? 'vertical triple' : 'Vegas triple'} · end ${endNo}`),
    h('div', { class: 'card small' },
      h('strong', {}, 'How to take the photos'),
      h('ul', { style: 'margin:6px 0 0;padding-left:18px' },
        h('li', {}, 'Leave the arrows in the target.'),
        h('li', {}, 'Take three photos: from the left, the middle and the right. Left and right are the most precise; an arrow seen in two or three photos is the most reliable.'),
        h('li', {}, 'Get the whole face (all spots) in the photo and fill the frame. Hold the phone upright.'),
        h('li', {}, 'Avoid strong shadows and glare.'))),
    slots,
    resultBox,
    ss.numbered ? h('p', { class: 'muted small' }, 'Arrow numbers can’t be read from photos – they are numbered in order. Correct them in Score Logger if needed.') : '',
  );
  return () => target.destroy();
}

export default {
  id: 'autoscore',
  title: 'Auto Scoring',
  badge: 'BETA',
  short: 'Take photos of the target – the app finds your arrows.',
  icon,
  render(root, [sub], ctx) {
    if (!sub) return renderPick(root, ctx);
    const ss = store.find(COL, sub);
    if (!ss) return void root.append(h('div', { class: 'empty' }, 'Session not found.'));
    if (!Array.isArray(ss.ends) || !ss.ends.length) ss.ends = [[]];
    if (migrateVegas(ss)) store.save('scoreSessions', ss);
    ctx.setBack(sub ? 'autoscore' : '');
    return renderCapture(root, ctx, ss);
  },
};
