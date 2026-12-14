import { h, num, field } from '../ui.js';
import { store } from '../store.js';
import { unlock, say, keepAwake, stopSpeech } from '../audio.js';

const KEY = 'sptSettings';
const DEFAULTS = { work: 10, rest: 10, reps: 10 };

const icon = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h3l2-6 4 12 3-9 2 3h4"/></svg>`;

const mmss = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s));

export default {
  id: 'spt',
  title: 'SPT Interval Timer',
  short: 'Work and rest intervals with voice cues.',
  icon,
  render(root) {
    const cfg = { ...DEFAULTS, ...store.get(KEY, {}) };
    const mk = (k, label, max) => {
      const el = h('input', { type: 'number', inputmode: 'numeric', min: 1, max, value: cfg[k] });
      el.addEventListener('change', () => {
        cfg[k] = Math.max(1, Math.min(max, Math.round(num(el.value, DEFAULTS[k]))));
        el.value = cfg[k];
        store.set(KEY, cfg);
        showTotal();
      });
      return field(label, el);
    };
    const total = h('p', { class: 'muted small', style: 'margin:0' });
    const showTotal = () => {
      const t = cfg.reps * cfg.work + (cfg.reps - 1) * cfg.rest;
      total.textContent = `Total time: ${mmss(t)}${t >= 60 ? ' min' : ' s'}`;
    };
    const form = h('div', { class: 'card' },
      h('div', { class: 'grid3' }, mk('work', 'Work (s)', 600), mk('rest', 'Rest (s)', 600), mk('reps', 'Repetitions', 200)),
      total,
    );
    showTotal();

    const face = h('div', { class: 'timer-face' }, h('div', { class: 'phase' }, 'Ready'), h('div', { class: 'big' }, '–'), h('div', { class: 'sub' }, ''), h('div', { class: 'progress' }, h('div')));
    const [phaseEl, bigEl, subEl, prog] = face.children;
    const bar = prog.firstChild;
    const btn = h('button', { class: 'big-btn' }, 'START');
    root.append(face, btn, h('div', { style: 'height:16px' }), form, h('p', { class: 'muted small' }, 'You hear “start” at each work interval and “rest” at each rest. The screen stays on while the timer runs.'));

    let running = false;
    let phase = null;
    let rep = 0;
    let endAt = 0;
    let dur = 1;
    let timer = null;

    function enter(p) {
      phase = p;
      dur = (p === 'work' ? cfg.work : cfg.rest) * 1000;
      endAt = performance.now() + dur;
      if (p === 'work') rep++;
      say(p === 'work' ? 'start' : 'rest');
      tick();
    }
    function tick() {
      if (!running) return;
      const left = Math.max(0, endAt - performance.now());
      face.className = 'timer-face ' + (phase === 'work' ? 'hold' : 'rest');
      phaseEl.textContent = phase === 'work' ? 'Work' : 'Rest';
      bigEl.textContent = mmss(Math.ceil(left / 1000));
      subEl.textContent = `Repetition ${rep} of ${cfg.reps}`;
      bar.style.width = `${100 * (1 - left / dur)}%`;
      if (left > 0) return;
      if (phase === 'work' && rep >= cfg.reps) return finish();
      enter(phase === 'work' ? 'rest' : 'work');
    }
    function setIdle(name, big, sub, cls = '') {
      face.className = 'timer-face ' + cls;
      phaseEl.textContent = name;
      bigEl.textContent = big;
      subEl.textContent = sub;
      bar.style.width = '0';
    }
    function cleanupRun() {
      running = false;
      clearInterval(timer);
      keepAwake(false);
      btn.textContent = 'START';
      btn.classList.remove('stop');
      form.style.opacity = '';
      form.style.pointerEvents = '';
    }
    function finish() {
      cleanupRun();
      say('finished');
      setIdle('Done', '✓', `${cfg.reps} repetitions completed`, 'done');
    }
    function start() {
      unlock();
      running = true;
      rep = 0;
      btn.textContent = 'STOP';
      btn.classList.add('stop');
      form.style.opacity = 0.5;
      form.style.pointerEvents = 'none';
      keepAwake(true);
      timer = setInterval(tick, 100);
      enter('work');
    }
    function stop() {
      cleanupRun();
      stopSpeech();
      setIdle('Stopped', '–', `Stopped at repetition ${rep} of ${cfg.reps}`);
    }
    btn.addEventListener('click', () => (running ? stop() : start()));
    return () => running && stop();
  },
};
