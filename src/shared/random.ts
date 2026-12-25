/**
 * 決定論的テスト対応の乱数整数ロール・シャッフル共通ユーティリティ。
 */
import type { RngFn } from '../types.ts';

export function rollInt(min: number, max: number, rng: RngFn = Math.random): number {
  if (max <= min) return min;
  const clamped = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  return min + Math.floor(clamped * (max - min + 1));
}

export function shuffleInPlace<T>(items: T[], rng: RngFn = Math.random): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = rollInt(0, i, rng);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

export function pickRandom<T>(items: readonly T[], rng: RngFn = Math.random): T | undefined {
  if (items.length === 0) return undefined;
  const clamped = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  return items[Math.floor(clamped * items.length)];
}
