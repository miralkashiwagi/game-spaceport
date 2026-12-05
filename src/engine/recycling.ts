/**
 * リビルド副産物とG系再生加工の共通ルール。
 */
import { RECYCLING_CONFIG, SCAVENGE_CONFIG } from '../config/balance.ts';
import { GENRES, getItem } from '../data/registry.ts';
import type { GameState, GenreId, MorningScavengeNotice, RngFn } from '../types.ts';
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

export function tryMorningAutoScavenge(
  state: GameState,
  rng: RngFn = Math.random
): MorningScavengeNotice | null {
  if (state.cr >= SCAVENGE_CONFIG.triggerCreditsThreshold) return null;

  const candidates = GENRES.map((genre) => getItem(`${genre.id}_g_by1`))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .filter((item) => canStoreItem(state, item.id));

  if (candidates.length === 0) return null;

  const idx = Math.min(candidates.length - 1, Math.max(0, Math.floor(rng() * candidates.length)));
  const chosen = candidates[idx];

  const [minQty, maxQty] = SCAVENGE_CONFIG.qtyRange;
  let qty = minQty;
  if (maxQty > minQty) {
    const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
    qty = minQty + Math.floor(clampedRoll * (maxQty - minQty + 1));
  }

  const grant = grantItemWithDestination(state, chosen.id, qty);
  if (!grant.ok) return null;
  const placedOnShelf = grant.destination === 'shelf_new';
  appendLog(
    state,
    placedOnShelf ? `ゴミ回収: ${chosen.name} ×${qty}（陳列棚へ配置）` : `ゴミ回収: ${chosen.name} ×${qty}`,
    'sys'
  );

  return {
    itemId: chosen.id,
    itemName: chosen.name,
    qty,
    placedOnShelf,
  };
}