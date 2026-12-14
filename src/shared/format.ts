/**
 * UI・エンジン共通の数値・通貨・時刻フォーマッタ。
 */
import { BUSINESS_DAY_CONFIG } from '../config/balance.ts';

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString();
}

export function formatCr(n: number): string {
  return formatNumber(n);
}

export function formatClock(tick: number): string {
  const totalMinutes = BUSINESS_DAY_CONFIG.startMinute + tick * BUSINESS_DAY_CONFIG.minutesPerTick;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
