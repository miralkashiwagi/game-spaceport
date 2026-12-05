/**
 * リビルド副産物とG系再生加工の共通ルール。
 */
import { RECYCLING_CONFIG } from '../config/balance.ts';
import { getItem } from '../data/registry.ts';
import type { GameState, GenreId, RngFn } from '../types.ts';
import { canStoreItem } from './selectors.ts';
import { grantItemWithDestination } from './inventory.ts';
import { appendLog } from './state.ts';

export type ByproductResult = 'none' | 'gained' | 'skipped';

export function getByproductChance(_state?: GameState): number {
  return RECYCLING_CONFIG.byproductChance;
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

  if (!canStoreItem(state, itemId)) {
    const displayName = state.disc[itemId] ? item.name : '？？？';
    appendLog(state, `副産物: ${displayName} は倉庫・陳列棚満杯のため回収を見送りました`, 'sys');
    return 'skipped';
  }

  const grant = grantItemWithDestination(state, itemId, 1);
  if (!grant.ok) return 'none';
  const logSuffix = grant.destination === 'shelf_new' ? '（陳列棚へ配置）' : '';
  appendLog(state, `副産物回収: ${item.name} ×1${logSuffix}`, 'sys');
  return 'gained';
}