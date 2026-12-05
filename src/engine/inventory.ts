/**
 * 共通の商品付与・図鑑登録処理。
 */
import { getItem } from '../data/registry.ts';
import type { GameState } from '../types.ts';
import {
  getFirstEmptyShelfSlot,
  getStorageCapacity,
  getStorageUsed,
  hasStorageSlot,
} from './selectors.ts';
import { appendLog } from './state.ts';

export type GrantDestination = 'shelf_existing' | 'storage_existing' | 'storage_new' | 'shelf_new';

export interface GrantItemResult {
  readonly ok: boolean;
  readonly destination?: GrantDestination;
}

export function grantItemWithDestination(
  state: GameState,
  itemId: string,
  qty: number
): GrantItemResult {
  if (qty <= 0) return { ok: false };
  const item = getItem(itemId);
  if (!item) return { ok: false };

  let destination: GrantDestination;
  const existingShelfSlot = state.shelf.find((entry) => entry.id === itemId);
  if (existingShelfSlot) {
    existingShelfSlot.q += qty;
    destination = 'shelf_existing';
  } else if (hasStorageSlot(state, itemId)) {
    state.inv[itemId] = (state.inv[itemId] || 0) + qty;
    destination = 'storage_existing';
  } else if (getStorageUsed(state) < getStorageCapacity(state)) {
    state.inv[itemId] = (state.inv[itemId] || 0) + qty;
    destination = 'storage_new';
  } else {
    const emptyShelfSlot = getFirstEmptyShelfSlot(state);
    if (!emptyShelfSlot) return { ok: false };
    emptyShelfSlot.id = itemId;
    emptyShelfSlot.q = qty;
    destination = 'shelf_new';
  }

  if (!state.disc[itemId]) {
    state.disc[itemId] = 1;
    appendLog(state, `図鑑登録: ${item.name}`, 'sys');
  }
  return { ok: true, destination };
}

export function grantItemToInventory(state: GameState, itemId: string, qty: number): boolean {
  return grantItemWithDestination(state, itemId, qty).ok;
}