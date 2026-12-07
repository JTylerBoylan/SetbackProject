/**
 * Tiny synthesized sound effects (Web Audio, no files). Browsers only allow audio after the
 * user has interacted with the page, so the context is created/resumed on the first tap.
 */
import { storage } from './storage';

let ctx: AudioContext | null = null;
let muted = storage.getFlag('muted');

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// Unlock audio on the first interaction.
if (typeof window !== 'undefined') {
  const unlock = () => {
    audio();
    window.removeEventListener('pointerdown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
}

export const isMuted = () => muted;
export function setMuted(value: boolean): void {
  muted = value;
  storage.setFlag('muted', value);
}

/** One short tone. */
function tone(
  freq: number,
  start: number,
  duration: number,
  type: OscillatorType = 'sine',
  gain = 0.12,
) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + start;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(amp).connect(ac.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

/** A short burst of filtered noise: a card hitting the table. */
function snap(start = 0, gain = 0.25) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + start;
  const len = Math.floor(ac.sampleRate * 0.06);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 2200;
  const amp = ac.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ac.destination);
  src.start(t);
}

export type Sound =
  'card' | 'deal' | 'turn' | 'trickUs' | 'trickThem' | 'good' | 'bad' | 'win' | 'lose';

export function play(sound: Sound): void {
  if (muted) return;
  switch (sound) {
    case 'card':
      return snap();
    case 'deal':
      for (let i = 0; i < 6; i++) snap(i * 0.07, 0.15);
      return;
    case 'turn':
      tone(660, 0, 0.18);
      tone(880, 0.12, 0.25);
      return;
    case 'trickUs':
      tone(523, 0, 0.15, 'triangle');
      tone(784, 0.08, 0.2, 'triangle');
      return;
    case 'trickThem':
      tone(330, 0, 0.18, 'triangle', 0.08);
      return;
    case 'good':
      [523, 659, 784].forEach((f, i) => tone(f, i * 0.1, 0.25, 'triangle'));
      return;
    case 'bad':
      [392, 330, 262].forEach((f, i) => tone(f, i * 0.12, 0.3, 'sawtooth', 0.05));
      return;
    case 'win':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.4, 'triangle'));
      return;
    case 'lose':
      [392, 370, 349, 330].forEach((f, i) => tone(f, i * 0.15, 0.35, 'sine', 0.08));
      return;
  }
}

/** A little buzz on phones that support it (Android; iOS ignores this). */
export function buzz(): void {
  if (!muted && 'vibrate' in navigator) navigator.vibrate?.(60);
}
