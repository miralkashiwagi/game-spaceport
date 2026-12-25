/**
 * 表示用フォーマッタ＆HTMLエスケープ。
 */
export { formatClock, formatNumber, formatPercentValue } from '../shared/format.ts';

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
