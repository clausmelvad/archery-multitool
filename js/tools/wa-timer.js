import { h, num, field, select, seg } from '../ui.js';
import { store } from '../store.js';
import { unlock, signals, beep, keepAwake } from '../audio.js';

// World Archery timing (Book 3, art. 13):
//  • 40 s per arrow when athletes shoot at the same time (3 arrows = 2 min, 6 arrows = 4 min),
//    also for individual shoot-offs (1 arrow, 40 s).
//  • 20 s per arrow for individual alternate shooting and for all team and mixed team rounds:
//    team 6 arrows in 2 min, mixed team 4 arrows in 80 s; shoot-off team 3 arrows in 1 min, mixed 2 arrows in 40 s.
//  • 10 s walk-up after 2 signals, 1 signal starts shooting, 3 signals end the shooting, 5+ signals = emergency stop.
const KEY = 'waTimer';
const WALK = 10;
const EVENTS = [['individual', 'Individual'], ['team', 'Team (3)'], ['mixed', 'Mixed team']];
const ROUNDS = [['qualification', 'Qualification'], ['elimination', 'Elimination'], ['finals', 'Finals (alternate)'], ['shootoff', 'Shoot-off']];
const TEAM_SIZE = { individual: 1, team: 3, mixed: 2 };

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="3"/><circle cx="12" cy="7" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="17" r="1.8"/></svg>`;

/** Arrows and seconds for one shooting turn. */
function turnSpec(c) {
  const alt = c.round === 'finals' || (c.round === 'shootoff' && c.shootoffAlt);
  if (c.round === 'shootoff') {
    if (c.event === 'individual') return { alt, arrows: 1, secs: alt ? 20 : 40, turns: alt ? 2 : 1 };
    if (c.event === 'team') return { alt, arrows: 3, secs: 60, turns: alt ? 2 : 1 };
    return { alt, arrows: 2, secs: 40, turns: alt ? 2 : 1 };
  }
  if (c.event === 'individual') {
    if (alt) return { alt, arrows: 1, secs: 20, turns: 6 }; // 3 arrows each, one at a time
    const arrows = c.round === 'qualification' && c.venue === 'outdoor' ? 6 : 3;
    return { alt, arrows, secs: 40 * arrows, turns: 1 };
  }
  if (c.event === 'team') return alt ? { alt, arrows: 3, secs: 60, turns: 4 } : { alt, arrows: 6, secs: 120, turns: 1 };
  return alt ? { alt, arrows: 2, secs: 40, turns: 4 } : { alt, arrows: 4, secs: 80, turns: 1 };
}
function defaultEnds(c) {
  if (c.round === 'qualification') return c.venue === 'indoor' ? 10 : 6;
  if (c.round === 'shootoff') return 1;
  return c.event === 'individual' ? 5 : 4;
}
const warnAt = (secs) => (secs >= 80 ? 30 : 10);
const mmss = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s));

export default {
  id: 'wa-timer',
  title: 'WA Tournament Timer',
  short: 'Competition timing with horn signals and traffic lights.',
  icon,
  render(root) {
    const c = { event: 'individual', round: 'qualification', venue: 'indoor', lines: 'AB', ends: 10, sound: 'horn', first: 'A', shootoffAlt: false, ...store.get(KEY, {}) };
    const persist = () => store.set(KEY, c);

    // ---------- settings ----------
    const settings = h('div', { class: 'card' });
    const drawSettings = () => {
      if (c.event !== 'individual' && c.round === 'qualification') c.round = 'elimination';
      const spec = turnSpec(c);
      const endsIn = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 40, value: c.ends });
      endsIn.addEventListener('change', () => { c.ends = Math.max(1, Math.min(40, Math.round(num(endsIn.value, c.ends)))); endsIn.value = c.ends; persist(); resetRun(); });
      const set = (k) => (v) => { c[k] = v; if (k !== 'sound' && k !== 'first') c.ends = defaultEnds(c); persist(); drawSettings(); resetRun(); };
      const roundOpts = ROUNDS.filter(([v]) => !(v === 'qualification' && c.event !== 'individual'));
      const sim = !spec.alt;
      const desc = spec.alt
        ? `${c.event === 'individual' ? 'Archers' : 'Teams'} alternate: ${spec.arrows} ${spec.arrows === 1 ? 'arrow' : 'arrows'} in ${spec.secs} s per turn, ${spec.turns} turns per end.`
        : `${spec.arrows} ${spec.arrows === 1 ? 'arrow' : 'arrows'} in ${mmss(spec.secs)}${spec.secs >= 60 ? ' min' : ' s'} per end${c.event !== 'individual' ? ` (${spec.arrows / TEAM_SIZE[c.event]} per archer)` : ''}.`;
      settings.replaceChildren(...[
        h('div', { class: 'small muted', style: 'margin-bottom:4px' }, 'Event'), seg(EVENTS, c.event, set('event')),
        h('div', { class: 'small muted', style: 'margin-bottom:4px' }, 'Round'),
        h('div', { class: 'seg wrap' }, roundOpts.map(([v, t]) => h('button', { type: 'button', class: v === c.round ? 'on' : '', onclick: () => set('round')(v) }, t))),
        c.event === 'individual' && c.round === 'qualification'
          ? [h('div', { class: 'small muted', style: 'margin-bottom:4px' }, 'Venue'), seg([['indoor', 'Indoor · 3 arrows'], ['outdoor', 'Outdoor · 6 arrows']], c.venue, set('venue'))]
          : '',
        c.round === 'shootoff'
          ? [h('div', { class: 'small muted', style: 'margin-bottom:4px' }, 'Shoot-off'), seg([['sim', 'Simultaneous'], ['alt', 'Alternate']], c.shootoffAlt ? 'alt' : 'sim', (v) => { c.shootoffAlt = v === 'alt'; persist(); drawSettings(); resetRun(); })]
          : '',
        sim && c.round !== 'shootoff'
          ? [h('div', { class: 'small muted', style: 'margin-bottom:4px' }, 'Shooting lines'), seg([['AB', 'One line (AB)'], ['ABCD', 'AB / CD rotation']], c.lines, set('lines'))]
          : '',
        spec.alt ? [h('div', { class: 'small muted', style: 'margin-bottom:4px' }, 'First to shoot'), seg([['A', c.event === 'individual' ? 'Archer A' : 'Team A'], ['B', c.event === 'individual' ? 'Archer B' : 'Team B']], c.first, set('first'))] : '',
        h('div', { class: 'grid2' }, field('Number of ends', endsIn), field('Sound', (() => { const s = select([['horn', 'Horn'], ['beep', 'Beep']], c.sound); s.addEventListener('change', () => { c.sound = s.value; persist(); unlock(); signals(1, c.sound); }); return s; })())),
        h('p', { class: 'small', style: 'margin:0' }, desc),
      ].flat());
    };

    // ---------- display ----------
    const face = h('div', { class: 'timer-face' }, h('div', { class: 'phase' }, 'Ready'), h('div', { class: 'big' }, '–'), h('div', { class: 'sub' }, ''), h('div', { class: 'progress' }, h('div')));
    const [phaseEl, bigEl, subEl, prog] = face.children;
    const bar = prog.firstChild;
    const lights = h('div', { class: 'lights' }, h('span', { class: 'l red' }), h('span', { class: 'l yellow' }), h('span', { class: 'l green' }));
    const mainBtn = h('button', { class: 'big-btn' }, 'START END 1');
    const stopBtn = h('button', { class: 'btn danger', disabled: true }, 'Emergency stop');
    const resetBtn = h('button', { class: 'btn' }, 'Reset');
    const testBtn = h('button', { class: 'btn ghost' }, 'Test sound');

    root.append(face, lights, mainBtn, h('div', { class: 'btn-row', style: 'margin:10px 0 16px' }, stopBtn, resetBtn, testBtn), settings,
      h('div', { class: 'card small' },
        h('strong', {}, 'Signals'),
        h('ul', { style: 'margin:6px 0 0;padding-left:18px' },
          h('li', {}, '2 signals – archers to the shooting line (10 s, red light)'),
          h('li', {}, '1 signal – start shooting (green light; yellow near the end)'),
          h('li', {}, '3 signals – end of shooting, go and score'),
          h('li', {}, '5 signals – emergency stop'))),
      h('p', { class: 'muted small' }, 'Keep the phone unmuted and the volume up. The screen stays on while the timer runs.'));

    // ---------- engine ----------
    let steps = [];
    let si = -1;
    let endAt = 0;
    let dur = 1;
    let timer = null;
    let paused = null; // remaining ms while stopped
    let endNo = 1;
    let state = 'idle'; // idle | running | paused | collect | done
    let first = c.first;

    const light = (which) => {
      lights.querySelectorAll('.l').forEach((l) => l.classList.toggle('on', l.classList.contains(which)));
    };

    function buildEnd() {
      const spec = turnSpec(c);
      const who = (x) => (c.event === 'individual' ? `Archer ${x}` : `Team ${x}`);
      const st = [];
      if (spec.alt) {
        st.push({ kind: 'walk', secs: WALK, sig: 2, label: 'To the line' });
        let x = first;
        for (let t = 0; t < spec.turns; t++) {
          st.push({ kind: 'shoot', secs: spec.secs, sig: t === 0 ? 1 : 0, beep: t > 0, label: who(x), arrows: spec.arrows, alt: true });
          x = x === 'A' ? 'B' : 'A';
        }
      } else {
        const lines = c.lines === 'ABCD' && c.round !== 'shootoff' ? (endNo % 2 ? ['AB', 'CD'] : ['CD', 'AB']) : ['AB'];
        for (const ln of lines) {
          st.push({ kind: 'walk', secs: WALK, sig: 2, label: `Line ${ln} to the line`, line: ln });
          st.push({ kind: 'shoot', secs: spec.secs, sig: 1, label: `Line ${ln} shoot`, line: ln, arrows: spec.arrows });
        }
      }
      st.push({ kind: 'end', sig: 3 });
      return st;
    }

    function enter(i) {
      si = i;
      const s = steps[i];
      if (s.sig) signals(s.sig, c.sound);
      else if (s.beep) beep(1200, 160, 0.3);
      if (s.kind === 'end') {
        clearInterval(timer);
        keepAwake(false);
        const last = endNo >= c.ends;
        state = last ? 'done' : 'collect';
        face.className = 'timer-face over';
        phaseEl.textContent = 'Stop';
        bigEl.textContent = 'SCORE';
        subEl.textContent = last ? `Round finished – ${c.ends} ${c.ends === 1 ? 'end' : 'ends'}` : `End ${endNo} of ${c.ends} finished. Go and score.`;
        bar.style.width = '100%';
        light('red');
        mainBtn.textContent = last ? 'NEW ROUND' : `START END ${endNo + 1}`;
        mainBtn.classList.remove('stop');
        stopBtn.disabled = true;
        settings.style.opacity = '';
        settings.style.pointerEvents = '';
        return;
      }
      dur = s.secs * 1000;
      endAt = performance.now() + dur;
      mainBtn.textContent = s.kind === 'walk' ? 'SKIP WALK-UP' : s.alt ? 'SHOT ✓ – NEXT' : 'LINE CLEAR';
      mainBtn.classList.toggle('stop', s.kind === 'shoot');
      tick();
    }

    function tick() {
      if (state !== 'running') return;
      const s = steps[si];
      const left = Math.max(0, endAt - performance.now());
      const secs = Math.ceil(left / 1000);
      const spec = turnSpec(c);
      if (s.kind === 'walk') {
        face.className = 'timer-face over';
        light('red');
        phaseEl.textContent = s.label;
      } else {
        const warn = secs <= warnAt(s.secs);
        face.className = 'timer-face ' + (warn ? 'warn' : 'ok');
        light(warn ? 'yellow' : 'green');
        phaseEl.textContent = s.label;
      }
      bigEl.textContent = mmss(secs);
      const lineInfo = s.line ? ` · line ${s.line}` : '';
      subEl.textContent = `End ${endNo} of ${c.ends}${lineInfo} · ${s.arrows || spec.arrows} ${(s.arrows || spec.arrows) === 1 ? 'arrow' : 'arrows'}`;
      bar.style.width = `${100 * (1 - left / dur)}%`;
      if (left <= 0) enter(si + 1);
    }

    function startEnd() {
      unlock();
      if (state === 'done') { endNo = 1; first = c.first; }
      else if (state === 'collect') {
        endNo++;
        if (turnSpec(c).alt) first = first === 'A' ? 'B' : 'A'; // the other archer/team starts the next end
      }
      steps = buildEnd();
      state = 'running';
      paused = null;
      keepAwake(true);
      clearInterval(timer);
      timer = setInterval(tick, 100);
      stopBtn.disabled = false;
      stopBtn.textContent = 'Emergency stop';
      settings.style.opacity = 0.5;
      settings.style.pointerEvents = 'none';
      enter(0);
    }

    function resetRun() {
      clearInterval(timer);
      keepAwake(false);
      state = 'idle';
      endNo = 1;
      first = c.first;
      paused = null;
      face.className = 'timer-face';
      phaseEl.textContent = 'Ready';
      bigEl.textContent = '–';
      const spec = turnSpec(c);
      subEl.textContent = `${c.ends} ${c.ends === 1 ? 'end' : 'ends'} · ${spec.alt ? `${spec.secs} s per turn` : `${mmss(spec.secs)}${spec.secs >= 60 ? ' min' : ' s'} per end`}`;
      bar.style.width = '0';
      light('');
      mainBtn.textContent = 'START END 1';
      mainBtn.classList.remove('stop');
      stopBtn.disabled = true;
      stopBtn.textContent = 'Emergency stop';
      settings.style.opacity = '';
      settings.style.pointerEvents = '';
    }

    mainBtn.addEventListener('click', () => {
      if (state === 'running') enter(si + 1); // line clear / next turn / skip walk-up
      else if (state === 'paused') return;
      else startEnd();
    });
    stopBtn.addEventListener('click', () => {
      if (state === 'running') {
        paused = Math.max(0, endAt - performance.now());
        state = 'paused';
        signals(5, c.sound);
        face.className = 'timer-face over';
        phaseEl.textContent = 'Emergency stop';
        light('red');
        stopBtn.textContent = 'Resume';
      } else if (state === 'paused') {
        state = 'running';
        endAt = performance.now() + paused;
        paused = null;
        signals(1, c.sound);
        stopBtn.textContent = 'Emergency stop';
        tick();
      }
    });
    resetBtn.addEventListener('click', resetRun);
    testBtn.addEventListener('click', () => { unlock(); signals(2, c.sound); });

    drawSettings();
    resetRun();
    return () => { clearInterval(timer); keepAwake(false); };
  },
};
