/**
 * 表示用フォーマッタ＆HTMLエスケープ。
 */
import { BUSINESS_DAY_CONFIG } from '../config/balance.js';

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

export function formatNumber(n) {
  return Math.round(n).toLocaleString();
}

export function formatClock(tick) {
  const totalMinutes = BUSINESS_DAY_CONFIG.startMinute + tick * BUSINESS_DAY_CONFIG.minutesPerTick;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
