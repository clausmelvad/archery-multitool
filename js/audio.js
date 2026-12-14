// Voice cues, beeps and screen wake lock for the timers.
// iOS only allows audio/speech after a user tap, so call unlock() from the Start button handler.

let ctx = null;
let voice = null;

function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  const voices = speechSynthesis.getVoices();
  return (
    voices.find((v) => /en[-_](US|GB)/i.test(v.lang) && /samantha|daniel|karen|alex|google/i.test(v.name)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    null
  );
}
if ('speechSynthesis' in window) {
  voice = pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', () => (voice = pickVoice()));
}

export function unlock() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    // play a silent blip to unlock the audio output on iOS
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.02);
  } catch { /* no web audio */ }
  if ('speechSynthesis' in window) {
    // a near-silent utterance inside the tap unlocks speech on iOS
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }
}

export function beep(freq = 880, ms = 180, volume = 0.25) {
  if (!ctx) return;
  try {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + ms / 1000 + 0.02);
  } catch { /* ignore */ }
}

export const canSpeak = () => 'speechSynthesis' in window;

export function say(text, { rate = 1.05 } = {}) {
  if (!canSpeak()) {
    beep();
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = voice?.lang || 'en-US';
  u.rate = rate;
  u.volume = 1;
  speechSynthesis.speak(u);
}

export function stopSpeech() {
  if (canSpeak()) speechSynthesis.cancel();
}

// ---- screen wake lock ----
let lock = null;
let wantLock = false;

async function acquire() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener?.('release', () => (lock = null));
    }
  } catch { /* not allowed – ignore */ }
}
document.addEventListener('visibilitychange', () => {
  if (wantLock && document.visibilityState === 'visible' && !lock) acquire();
});

export function keepAwake(on) {
  wantLock = on;
  if (on) acquire();
  else if (lock) {
    lock.release().catch(() => {});
    lock = null;
  }
}

// ---- tournament signals ----
// One horn blast: two detuned sawtooth tones through a low-pass filter (sounds like an air horn / buzzer).
function hornBlast(t0, len = 0.7, volume = 0.5) {
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, t0);
  out.gain.exponentialRampToValueAtTime(volume, t0 + 0.02);
  out.gain.setValueAtTime(volume, t0 + len - 0.05);
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1800;
  lp.Q.value = 0.8;
  lp.connect(out).connect(ctx.destination);
  for (const f of [233, 294, 466]) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = f === 466 ? 0.25 : 0.5;
    o.connect(g).connect(lp);
    o.start(t0);
    o.stop(t0 + len + 0.02);
  }
}

/**
 * Play n tournament signals. style: 'horn' or 'beep'.
 * WA: 2 signals = to the shooting line, 1 = start shooting, 3 = stop / go and score, 5+ = emergency stop.
 */
export function signals(n, style = 'horn') {
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume();
  const t = ctx.currentTime + 0.05;
  const len = style === 'horn' ? 0.7 : 0.45;
  const gap = style === 'horn' ? 0.35 : 0.25;
  for (let i = 0; i < n; i++) {
    const at = t + i * (len + gap);
    if (style === 'horn') hornBlast(at, len);
    else {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = 1050;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.25, at + 0.01);
      g.gain.setValueAtTime(0.25, at + len - 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + len + 0.02);
    }
  }
}
