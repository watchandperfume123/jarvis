// Synthesized futuristic HUD sound effects using Web Audio API (100% offline, no MP3s needed)

let audioCtx = null;
let sfxEnabled = true;

export function setSfxEnabled(enabled) {
  sfxEnabled = Boolean(enabled);
}

function getCtx() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freqStart, freqEnd, duration, type = 'sine', volume = 0.08, delay = 0) {
  if (!sfxEnabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playListenStart() {
  playTone(520, 920, 0.14, 'sine', 0.07, 0);
  playTone(780, 1240, 0.12, 'triangle', 0.04, 0.07);
}

export function playListenStop() {
  playTone(760, 420, 0.13, 'sine', 0.06, 0);
}

export function playCommandOk() {
  playTone(660, 660, 0.07, 'sine', 0.05, 0);
  playTone(990, 1180, 0.11, 'sine', 0.05, 0.06);
}

export function playReplyReady() {
  playTone(880, 660, 0.08, 'sine', 0.04, 0);
}

export function playError() {
  playTone(240, 170, 0.18, 'sawtooth', 0.04, 0);
  playTone(180, 140, 0.16, 'sawtooth', 0.03, 0.12);
}

export function playAlarm() {
  for (let i = 0; i < 4; i++) {
    const t = i * 0.34;
    playTone(880, 1320, 0.14, 'triangle', 0.09, t);
    playTone(1174, 880, 0.14, 'sine', 0.07, t + 0.15);
  }
}

export function playBootChime() {
  playTone(180, 520, 0.35, 'sine', 0.05, 0);
  playTone(520, 1040, 0.25, 'triangle', 0.035, 0.18);
}

export function unlockAudio() {
  getCtx();
}
