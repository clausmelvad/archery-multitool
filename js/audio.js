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
