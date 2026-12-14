import { h, num, field } from '../ui.js';
import { store } from '../store.js';
import { unlock, say, beep, keepAwake, stopSpeech, canSpeak } from '../audio.js';

const KEY = 'shotTimerSettings';
const DEFAULTS = { prep: 7, draw: 3, minExp: 2, maxExp: 3, release: 2, rest: 10, chance: 50 };
const FIELDS = [
  ['prep', 'Prepare time (seconds)'],
  ['draw', 'Draw time (seconds)'],
  ['minExp', 'Minimum expand time (seconds)'],
  ['maxExp', 'Maximum expand time (seconds)'],
  ['release', 'Shoot / let-down time (seconds)'],
  ['rest', 'Rest time (seconds)'],
  ['chance', 'Shoot chance (%)'],
];

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5M19 6.5l1.5-1.5"/></svg>`;

export default {
  id: 'shot-timer',
  title: 'Shot Control Timer',
  short: 'Prepare, draw, then a random “shoot” or “let down”.',
  icon,
  render(root) {
    const cfg = { ...DEFAULTS, ...store.get(KEY, {}) };
    const inputs = {};
    const form = h('div', { class: 'card' },
      h('div', { class: 'grid2' }, FIELDS.map(([k, label]) => {
        const el = h('input', { type: 'number', inputmode: 'decimal', min: 0, max: k === 'chance' ? 100 : 600, step: k === 'chance' ? 5 : 0.5, value: cfg[k] });
        el.addEventListener('change', () => {
          cfg[k] = Math.max(0, num(el.value, DEFAULTS[k]));
          if (k === 'chance') cfg[k] = Math.min(100, cfg[k]);
          el.value = cfg[k];
          store.set(KEY, cfg);
        });
        inputs[k] = el;
        return field(label, el);
      })),
      h('p', { class: 'muted small', style: 'margin:0' }, 'The draw phase lasts the draw time plus a random expand time between the minimum and maximum. Then you hear “shoot” or “let down”, based on the shoot chance.'),
      h('button', { class: 'btn small ghost', style: 'margin-top:8px', onclick: () => {
        Object.assign(cfg, DEFAULTS);
        store.set(KEY, cfg);
        for (const [k] of FIELDS) inputs[k].value = cfg[k];
      } }, 'Reset to defaults'),
    );

    const face = h('div', { class: 'timer-face' }, h('div', { class: 'phase' }, 'Ready'), h('div', { class: 'big' }, '–'), h('div', { class: 'sub' }, 'Press start'));
    const [phaseEl, bigEl, subEl] = face.children;
    const counts = h('p', { class: 'center muted small', style: 'margin:0 0 12px' });
    const btn = h('button', { class: 'big-btn' }, 'START');

    root.append(face, counts, btn, h('div', { style: 'height:16px' }), form,
      canSpeak() ? '' : h('p', { class: 'muted small' }, 'Voice is not available in this browser – beeps are used instead.'),
      h('p', { class: 'muted small' }, 'Tip: turn off silent mode and turn the volume up. The screen stays on while the timer runs.'));

    let running = false;
    let phase = null;
    let endAt = 0;
    let timer = null;
    let stats = { cycles: 0, shoot: 0, letdown: 0 };

    const setFace = (cls, name, big, sub) => {
      face.className = 'timer-face ' + (cls || '');
      phaseEl.textContent = name;
      bigEl.textContent = big;
      subEl.textContent = sub || '';
    };
    const showCounts = () => {
      counts.textContent = stats.cycles ? `Cycles ${stats.cycles} · Shoot ${stats.shoot} · Let down ${stats.letdown}` : '';
    };

    function enter(p) {
      phase = p;
      const now = performance.now();
      if (p === 'prepare') {
        endAt = now + cfg.prep * 1000;
        say('prepare');
      } else if (p === 'draw') {
        const lo = Math.min(cfg.minExp, cfg.maxExp);
        const hi = Math.max(cfg.minExp, cfg.maxExp);
        endAt = now + (cfg.draw + lo + Math.random() * (hi - lo)) * 1000;
        say('draw');
      } else if (p === 'shoot' || p === 'letdown') {
        endAt = now + cfg.release * 1000;
        stats.cycles++;
        stats[p]++;
        say(p === 'shoot' ? 'shoot' : 'let down');
        showCounts();
      } else if (p === 'rest') {
        endAt = now + cfg.rest * 1000;
        say('rest');
      }
      tick();
    }

    function next() {
      if (phase === 'prepare') enter('draw');
      else if (phase === 'draw') enter(Math.random() * 100 < cfg.chance ? 'shoot' : 'letdown');
      else if (phase === 'shoot' || phase === 'letdown') enter('rest');
      else enter('prepare');
    }

    function tick() {
      if (!running) return;
      const left = Math.max(0, endAt - performance.now());
      const secs = Math.ceil(left / 1000);
      if (phase === 'prepare') setFace('prep', 'Prepare', secs, 'Get ready');
      else if (phase === 'draw') setFace('hold', 'Draw', '•••', 'Draw and expand – wait for the call');
      else if (phase === 'shoot') setFace('ok', 'Shoot', 'SHOOT', '');
      else if (phase === 'letdown') setFace('warn', 'Let down', 'LET DOWN', '');
      else if (phase === 'rest') setFace('rest', 'Rest', secs, 'Relax');
      if (left <= 0) next();
    }

    function start() {
      unlock();
      running = true;
      stats = { cycles: 0, shoot: 0, letdown: 0 };
      showCounts();
      btn.textContent = 'STOP';
      btn.classList.add('stop');
      form.style.opacity = 0.5;
      form.style.pointerEvents = 'none';
      keepAwake(true);
      timer = setInterval(tick, 100);
      enter('prepare');
    }
    function stop() {
      running = false;
      clearInterval(timer);
      stopSpeech();
      keepAwake(false);
      btn.textContent = 'START';
      btn.classList.remove('stop');
      form.style.opacity = '';
      form.style.pointerEvents = '';
      setFace('', 'Stopped', '–', 'Press start to go again');
      if (!canSpeak()) beep(440, 200);
    }
    btn.addEventListener('click', () => (running ? stop() : start()));

    return () => {
      if (running) stop();
    };
  },
};
