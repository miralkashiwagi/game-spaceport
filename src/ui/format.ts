/**
 * 表示用フォーマッタ＆HTMLエスケープ。
 */
import { BUSINESS_DAY_CONFIG } from '../config/balance.ts';

const ESCAPE_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(str: string | number): string {
  return String(str).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch] ?? ch);
}

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString();
}

export function formatClock(tick: number): string {
  const totalMinutes = BUSINESS_DAY_CONFIG.startMinute + tick * BUSINESS_DAY_CONFIG.minutesPerTick;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
