/**
 * 共通の商品付与・図鑑登録処理。
 */
import { getItem } from '../data/registry.ts';
import type { GameState } from '../types.ts';
import { appendLog } from './state.ts';

export function grantItemToInventory(state: GameState, itemId: string, qty: number): boolean {
  if (qty <= 0) return false;
  const item = getItem(itemId);
  if (!item) return false;

  const slot = state.shelf.find((entry) => entry.id === itemId);
  if (slot) {
    slot.q += qty;
  } else {
    state.inv[itemId] = (state.inv[itemId] || 0) + qty;
  }

  if (!state.disc[itemId]) {
    state.disc[itemId] = 1;
    appendLog(state, `図鑑登録: ${item.name}`, 'sys');
  }
  return true;
}