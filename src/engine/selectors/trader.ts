/**
 * 定期行商の入港判定セレクタ（DOM非依存）。
 */
import type { GameState } from '../../types.ts';

export function isTraderInPort(state: GameState): boolean {
  return state.trader.activeRoutes.length > 0;
}
