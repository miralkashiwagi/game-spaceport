/**
 * リビルド副産物とG系再生加工の共通ルール。
 */
import { RECYCLING_CONFIG } from '../config/balance.ts';
import { getItem } from '../data/registry.ts';
import type { GameState, GenreId, RngFn } from '../types.ts';
import { getStorageCapacity, getStorageUsed, hasStorageSlot, isOnShelf } from './selectors.ts';
import { grantItemToInventory } from './inventory.ts';
import { appendLog } from './state.ts';

export type ByproductResult = 'none' | 'gained' | 'skipped';

export function getByproductChance(state: GameState): number {
  const rates = RECYCLING_CONFIG.byproductChanceByScannerLevel;
  const level = Math.max(0, Math.min(rates.length - 1, state.lv.scan || 0));
  return rates[level];
}

export function tryGenerateByproduct(
  state: GameState,
  genre: GenreId,
  rng: RngFn = Math.random
): ByproductResult {
  if (rng() >= getByproductChance(state)) return 'none';

  const variant = Math.min(1, Math.max(0, Math.floor(rng() * 2))) + 1;
  const itemId = `${genre}_g_by${variant}`;
  const item = getItem(itemId);
  if (!item) return 'none';

  const alreadyStored = isOnShelf(state, itemId) || hasStorageSlot(state, itemId);
  if (!alreadyStored && getStorageUsed(state) >= getStorageCapacity(state)) {
    appendLog(state, `副産物: ${item.name} は倉庫満杯のため回収を見送りました`, 'sys');
    return 'skipped';
  }

  grantItemToInventory(state, itemId, 1);
  appendLog(state, `副産物回収: ${item.name} ×1`, 'sys');
  return 'gained';
}