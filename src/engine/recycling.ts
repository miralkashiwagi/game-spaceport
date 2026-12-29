/**
 * リビルド失敗副産物と資材枯渇時のゴミ回収救済（v2）。
 */
import { REBUILD_CONFIG, SCAVENGE_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getItem } from '../data/registry.ts';
import { pickRandom } from '../shared/random.ts';
import type { GameState, GenreId, MorningAutoScavengeNotice, RngFn } from '../types.ts';
import { type GrantOrDockDestination, grantItemOrDock } from './inventory.ts';
import { canBuyFromMarket, getEffectiveBuyPrice, hasOverflowDockItems } from './selectors.ts';
import { appendLog } from './state.ts';

export type { MorningAutoScavengeNotice };

export type FailureByproductTier = 'base' | 'mid';

/** リビルド失敗副産物のティア（base / mid）を難度から判定する。 */
export function getFailureByproductTier(difficulty: number): FailureByproductTier {
  return difficulty <= REBUILD_CONFIG.failByproductLowDifficultyMax ? 'base' : 'mid';
}

/**
 * リビルド失敗時の G 系再生副産物を生成し、棚・倉庫または一時保管ドックへ格納する。
 * 難度1〜3の失敗: `${genre}_g_base`、難度4〜5の失敗: `${genre}_g_mid` を1個生成。
 */
export function generateFailureByproduct(
  state: GameState,
  genre: GenreId,
  difficulty: number
): { itemId: string; destination: GrantOrDockDestination; mergedFromDock?: number } | null {
  const tier = getFailureByproductTier(difficulty);
  const itemId = `${genre}_g_${tier}`;
  const item = getItem(itemId);
  if (!item) return null;

  const grant = grantItemOrDock(state, itemId, 1);
  if (!grant.ok || !grant.destination) return null;

  const suffix =
    grant.destination === 'dock'
      ? '（一時保管ドックへ）'
      : grant.destination === 'shelf_new'
        ? '（陳列棚へ配置）'
        : '';
  appendLog(state, `失敗副産物: ${item.name} ×1${suffix}`, 'sys');
  return grant.mergedFromDock && grant.mergedFromDock > 0
    ? { itemId, destination: grant.destination, mergedFromDock: grant.mergedFromDock }
    : { itemId, destination: grant.destination };
}

function hasAnyOwnedStock(state: GameState): boolean {
  if (state.shelf.some((slot) => slot.id !== null && slot.q > 0)) return true;
  if (Object.values(state.inv).some((qty) => qty > 0)) return true;
  if (hasOverflowDockItems(state)) return true;
  return false;
}

function getMinimumUnlockedShopBuyPrice(state: GameState): number {
  let minPrice = Infinity;
  for (const item of ITEMS) {
    if (!canBuyFromMarket(state, item)) continue;
    const price = getEffectiveBuyPrice(state, item.id);
    if (price > 0 && price < minPrice) {
      minPrice = price;
    }
  }
  return Number.isFinite(minPrice) ? minPrice : 0;
}

/**
 * 資金と在庫が乏しい場合の救済処理。
 * 棚・倉庫・一時保管ドックの在庫がすべて空で、かつ所持金が解禁済み常設市場の
 * 最安仕入れ値 × SCAVENGE_CONFIG.minShopPriceMultiplier 未満のとき、
 * いずれかのジャンルの `${genre}_g_base` を SCAVENGE_CONFIG.grantQty 個回収して格納する。
 */
export function tryMorningAutoScavenge(
  state: GameState,
  rng: RngFn = Math.random
): MorningAutoScavengeNotice | null {
  if (hasAnyOwnedStock(state)) return null;

  const minShopPrice = getMinimumUnlockedShopBuyPrice(state);
  const threshold = minShopPrice * SCAVENGE_CONFIG.minShopPriceMultiplier;
  if (threshold > 0 && state.cr >= threshold) return null;

  const candidates = GENRES.map((genre) => getItem(`${genre.id}_g_base`)).filter(
    (item): item is NonNullable<typeof item> => Boolean(item)
  );
  const chosen = pickRandom(candidates, rng);
  if (!chosen) return null;
  const qty = SCAVENGE_CONFIG.grantQty;

  const grant = grantItemOrDock(state, chosen.id, qty);
  if (!grant.ok || !grant.destination) return null;

  const destination: MorningAutoScavengeNotice['destination'] =
    grant.destination === 'dock'
      ? 'dock'
      : grant.destination === 'shelf_new'
        ? 'shelf_new'
        : 'storage';

  const suffix =
    destination === 'dock'
      ? '（一時保管ドックへ）'
      : destination === 'shelf_new'
        ? '（陳列棚へ配置）'
        : '';
  appendLog(state, `ゴミ回収: ${chosen.name} ×${qty}${suffix}`, 'sys');

  return {
    itemId: chosen.id,
    itemName: chosen.name,
    qty,
    destination,
  };
}
