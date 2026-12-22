/**
 * Web Audio API による軽量な合成SEモジュール（v2）。
 * 外部音声ファイルに依存せず、ミュート設定を localStorage に永続化する。
 */
import type { MutationKind } from '../types.ts';

const MUTE_STORAGE_KEY = 'starport_rebuilder_muted';
const SALE_THROTTLE_MS = 65;
const IDLE_SUSPEND_MS = 4000;

let audioCtx: AudioContext | null = null;
let cachedMuted: boolean | null = null;
let lastSalePlayedAt = 0;
let idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
let visibilityListenerBound = false;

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

function suspendAudioContext(): void {
  if (idleSuspendTimer !== null) {
    clearTimeout(idleSuspendTimer);
    idleSuspendTimer = null;
  }
  if (audioCtx && audioCtx.state === 'running') {
    void audioCtx.suspend().catch(() => {});
  }
}

function scheduleIdleSuspend(delayMs: number): void {
  if (idleSuspendTimer !== null) {
    clearTimeout(idleSuspendTimer);
  }
  idleSuspendTimer = setTimeout(() => {
    idleSuspendTimer = null;
    suspendAudioContext();
  }, delayMs);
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
    if (!visibilityListenerBound && typeof document !== 'undefined') {
      visibilityListenerBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          suspendAudioContext();
        }
      });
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

  const maxEndSec = steps.reduce((max, s) => Math.max(max, s.delay + s.duration), 0);
  scheduleIdleSuspend(Math.ceil(maxEndSec * 1000) + IDLE_SUSPEND_MS);
}

export function isMuted(): boolean {
  if (cachedMuted === null) {
    cachedMuted = readMutedSetting();
  }
  return cachedMuted;
}

function setMuted(muted: boolean): void {
  cachedMuted = Boolean(muted);
  writeMutedSetting(cachedMuted);
  if (cachedMuted) {
    suspendAudioContext();
  }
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

export function playBigSaleSound(): void {
  if (isMuted()) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastSalePlayedAt < SALE_THROTTLE_MS) return;
  lastSalePlayedAt = now;

  playSequence([
    { freq: 1046.5, delay: 0, duration: 0.055, type: 'triangle', gain: 0.08 },
    { freq: 1318.51, delay: 0.045, duration: 0.06, type: 'triangle', gain: 0.08 },
    { freq: 1567.98, delay: 0.09, duration: 0.07, type: 'sine', gain: 0.085 },
    { freq: 2093.0, delay: 0.135, duration: 0.19, type: 'sine', gain: 0.095 },
    { freq: 1567.98, delay: 0.135, duration: 0.17, type: 'triangle', gain: 0.045 },
  ]);
}

export function playUseItemSound(): void {
  playSequence([
    { freq: 659.25, delay: 0, duration: 0.06, type: 'sine', gain: 0.075, slideTo: 783.99 },
    { freq: 987.77, delay: 0.055, duration: 0.11, type: 'triangle', gain: 0.08 },
  ]);
}

export function playRebuildSound(): void {
  playSequence([
    { freq: 440, delay: 0, duration: 0.07, type: 'sawtooth', gain: 0.05, slideTo: 660 },
    { freq: 880, delay: 0.06, duration: 0.12, type: 'triangle', gain: 0.07 },
  ]);
}

export function playGreatSuccessSound(): void {
  playSequence([
    { freq: 587.33, delay: 0, duration: 0.06, type: 'triangle', gain: 0.07 },
    { freq: 880, delay: 0.05, duration: 0.065, type: 'triangle', gain: 0.075 },
    { freq: 1174.66, delay: 0.1, duration: 0.14, type: 'sine', gain: 0.085 },
    { freq: 1760, delay: 0.1, duration: 0.13, type: 'sine', gain: 0.035 },
  ]);
}

export function playRebuildFailSound(): void {
  playSequence([
    { freq: 349.23, delay: 0, duration: 0.08, type: 'triangle', gain: 0.055, slideTo: 293.66 },
    { freq: 246.94, delay: 0.07, duration: 0.13, type: 'sine', gain: 0.05 },
  ]);
}

export function playMutationSound(kind?: MutationKind): void {
  if (kind === 'use') {
    playSequence([
      { freq: 587.33, delay: 0, duration: 0.07, type: 'sine', gain: 0.075 },
      { freq: 783.99, delay: 0.055, duration: 0.08, type: 'triangle', gain: 0.08 },
      { freq: 1174.66, delay: 0.11, duration: 0.09, type: 'sine', gain: 0.085 },
      { freq: 1567.98, delay: 0.165, duration: 0.22, type: 'sine', gain: 0.095 },
    ]);
    return;
  }

  if (kind === 'key') {
    playSequence([
      { freq: 523.25, delay: 0, duration: 0.09, type: 'triangle', gain: 0.08 },
      { freq: 659.25, delay: 0.07, duration: 0.09, type: 'triangle', gain: 0.08 },
      { freq: 783.99, delay: 0.14, duration: 0.09, type: 'triangle', gain: 0.085 },
      { freq: 987.77, delay: 0.21, duration: 0.1, type: 'sine', gain: 0.09 },
      { freq: 1318.51, delay: 0.28, duration: 0.28, type: 'sine', gain: 0.1 },
      { freq: 659.25, delay: 0.28, duration: 0.28, type: 'triangle', gain: 0.055 },
    ]);
    return;
  }

  // profit or default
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

export function playPaymentSound(completed = false): void {
  if (completed) {
    playSequence([
      { freq: 783.99, delay: 0, duration: 0.06, type: 'triangle', gain: 0.085 },
      { freq: 1046.5, delay: 0.05, duration: 0.07, type: 'triangle', gain: 0.085 },
      { freq: 1567.98, delay: 0.105, duration: 0.2, type: 'sine', gain: 0.095 },
      { freq: 783.99, delay: 0.105, duration: 0.18, type: 'triangle', gain: 0.045 },
    ]);
    return;
  }
  playSequence([
    { freq: 880, delay: 0, duration: 0.055, type: 'triangle', gain: 0.085 },
    { freq: 1318.51, delay: 0.042, duration: 0.11, type: 'sine', gain: 0.09 },
  ]);
}

export function playDeliverSound(completed = false): void {
  if (completed) {
    playSequence([
      { freq: 523.25, delay: 0, duration: 0.06, type: 'triangle', gain: 0.08 },
      { freq: 659.25, delay: 0.05, duration: 0.065, type: 'triangle', gain: 0.085 },
      { freq: 1046.5, delay: 0.105, duration: 0.21, type: 'sine', gain: 0.095 },
      { freq: 523.25, delay: 0.105, duration: 0.19, type: 'triangle', gain: 0.045 },
    ]);
    return;
  }
  playSequence([
    { freq: 440, delay: 0, duration: 0.055, type: 'sawtooth', gain: 0.05, slideTo: 587.33 },
    { freq: 880, delay: 0.045, duration: 0.11, type: 'triangle', gain: 0.085 },
  ]);
}

export function playGateReadySound(): void {
  playSequence([
    { freq: 587.33, delay: 0, duration: 0.065, type: 'triangle', gain: 0.08 },
    { freq: 880, delay: 0.055, duration: 0.075, type: 'triangle', gain: 0.085 },
    { freq: 1174.66, delay: 0.115, duration: 0.09, type: 'sine', gain: 0.09 },
    { freq: 1567.98, delay: 0.175, duration: 0.26, type: 'sine', gain: 0.095 },
    { freq: 783.99, delay: 0.175, duration: 0.24, type: 'triangle', gain: 0.05 },
  ]);
}
