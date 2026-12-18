// Synthesized table sounds — WebAudio only, no audio files.
// The context is created lazily on the first user gesture so the
// browser never blocks it; every call is safe before that.

let ctx = null;
let muted = false;

export function setMuted(value) {
  muted = value;
}

export function isMuted() {
  return muted;
}

function ensureCtx() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, { at = 0, dur = 0.15, type = 'sine', gain = 0.12, slideTo = null } = {}) {
  const ac = ensureCtx();
  if (!ac || muted) return;
  const t0 = ac.currentTime + at;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst({ at = 0, dur = 0.08, gain = 0.08, freq = 1800 } = {}) {
  const ac = ensureCtx();
  if (!ac || muted) return;
  const t0 = ac.currentTime + at;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 0.8;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  unlock() {
    ensureCtx();
  },
  deal() {
    noiseBurst({ dur: 0.06, gain: 0.05, freq: 2400 });
  },
  play() {
    noiseBurst({ dur: 0.07, gain: 0.09, freq: 1400 });
    tone(210, { dur: 0.09, type: 'triangle', gain: 0.07, slideTo: 140 });
  },
  flip() {
    noiseBurst({ dur: 0.09, gain: 0.06, freq: 3000 });
  },
  winTrick() {
    tone(523.25, { dur: 0.14, type: 'triangle', gain: 0.1 });
    tone(783.99, { at: 0.09, dur: 0.2, type: 'triangle', gain: 0.1 });
  },
  kindle() {
    // A little flame of notes for the underdog bonus.
    [659.25, 830.61, 987.77, 1318.5].forEach((f, i) =>
      tone(f, { at: i * 0.07, dur: 0.22, type: 'sine', gain: 0.09 }),
    );
  },
  loseTrick() {
    tone(330, { dur: 0.16, type: 'triangle', gain: 0.07, slideTo: 247 });
  },
  illegal() {
    tone(160, { dur: 0.12, type: 'square', gain: 0.04 });
  },
  fanfare() {
    [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach((f, i) =>
      tone(f, { at: i * 0.14, dur: 0.34, type: 'triangle', gain: 0.11 }),
    );
  },
  defeat() {
    [392, 349.23, 311.13, 261.63].forEach((f, i) =>
      tone(f, { at: i * 0.18, dur: 0.36, type: 'triangle', gain: 0.09 }),
    );
  },
};
