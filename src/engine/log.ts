/**
 * 営業ログ追記ヘルパー（循環参照回避のため state.ts から分離）。
 */
import { UI_CONFIG } from '../config/balance.ts';
import type { GameState, LogTone } from '../types.ts';

export function appendLog(state: GameState, text: string, tone: LogTone = ''): void {
  state.log.push({ t: text, c: tone });
  if (state.log.length > UI_CONFIG.maxLogEntries) {
    state.log.splice(0, state.log.length - UI_CONFIG.maxLogEntries);
  }
}
