/**
 * Web Audio API による軽量な合成SEモジュール。
 * 外部音声ファイルに依存せず、ミュート設定を localStorage に永続化する。
 */

const MUTE_STORAGE_KEY = 'starport_rebuilder_muted';
const SALE_THROTTLE_MS = 65;

let audioCtx: AudioContext | null = null;
let cachedMuted: boolean | null = null;
let lastSalePlayedAt = 0;

function readMutedSetting(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMutedSetting(muted: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // ストレージ不可環境では無視する
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  try {
    if (!audioCtx) {
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

interface ToneStep {
  readonly freq: number;
  readonly delay: number;
  readonly duration: number;
  readonly type: OscillatorType;
  readonly gain: number;
  readonly slideTo?: number;
}

function playSequence(steps: readonly ToneStep[]): void {
  if (isMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const baseTime = ctx.currentTime;
  for (const step of steps) {
    const start = baseTime + step.delay;
    const end = start + step.duration;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = step.type;
    osc.frequency.setValueAtTime(step.freq, start);
    if (step.slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, step.slideTo), end);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(step.gain, start + Math.min(0.012, step.duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.01);
  }
}

export function isMuted(): boolean {
  if (cachedMuted === null) {
    cachedMuted = readMutedSetting();
  }
  return cachedMuted;
}

export function setMuted(muted: boolean): void {
  cachedMuted = Boolean(muted);
  writeMutedSetting(cachedMuted);
}

export function toggleMute(): boolean {
  const next = !isMuted();
  setMuted(next);
  return next;
}

export function playSaleSound(): void {
  if (isMuted()) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastSalePlayedAt < SALE_THROTTLE_MS) return;
  lastSalePlayedAt = now;

  playSequence([
    { freq: 1174.66, delay: 0, duration: 0.065, type: 'triangle', gain: 0.075 },
    { freq: 1567.98, delay: 0.045, duration: 0.11, type: 'sine', gain: 0.085 },
  ]);
}

export function playRebuildSound(): void {
  playSequence([
    { freq: 440, delay: 0, duration: 0.07, type: 'sawtooth', gain: 0.05, slideTo: 660 },
    { freq: 880, delay: 0.06, duration: 0.12, type: 'triangle', gain: 0.07 },
  ]);
}

export function playMutationSound(): void {
  playSequence([
    { freq: 523.25, delay: 0, duration: 0.09, type: 'triangle', gain: 0.075 },
    { freq: 659.25, delay: 0.07, duration: 0.09, type: 'triangle', gain: 0.075 },
    { freq: 783.99, delay: 0.14, duration: 0.1, type: 'triangle', gain: 0.08 },
    { freq: 1046.5, delay: 0.21, duration: 0.22, type: 'sine', gain: 0.095 },
  ]);
}

export function playUnlockSound(): void {
  playSequence([
    { freq: 587.33, delay: 0, duration: 0.1, type: 'sine', gain: 0.08 },
    { freq: 880, delay: 0.08, duration: 0.18, type: 'triangle', gain: 0.085 },
  ]);
}

export function playFanfareSound(): void {
  playSequence([
    { freq: 523.25, delay: 0, duration: 0.12, type: 'triangle', gain: 0.08 },
    { freq: 659.25, delay: 0.09, duration: 0.12, type: 'triangle', gain: 0.08 },
    { freq: 783.99, delay: 0.18, duration: 0.12, type: 'triangle', gain: 0.085 },
    { freq: 1046.5, delay: 0.27, duration: 0.36, type: 'triangle', gain: 0.095 },
    { freq: 523.25, delay: 0.27, duration: 0.36, type: 'sine', gain: 0.06 },
    { freq: 783.99, delay: 0.27, duration: 0.36, type: 'sine', gain: 0.06 },
  ]);
}

export function playSoldOutPauseSound(): void {
  playSequence([
    { freq: 659.25, delay: 0, duration: 0.09, type: 'sine', gain: 0.065 },
    { freq: 493.88, delay: 0.09, duration: 0.14, type: 'sine', gain: 0.065 },
  ]);
}

export function playDayEndSound(): void {
  playSequence([
    { freq: 659.25, delay: 0, duration: 0.11, type: 'sine', gain: 0.055 },
    { freq: 523.25, delay: 0.09, duration: 0.12, type: 'sine', gain: 0.055 },
    { freq: 392.0, delay: 0.18, duration: 0.22, type: 'sine', gain: 0.06 },
  ]);
}
