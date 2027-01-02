/**
 * 銀河ニュース・店の賑わい・営業シミュレーション・看板名称の派生値計算（DOM非依存）。
 */
import {
  BONUS_BANQUET_CONFIG,
  BUSTLE_CONFIG,
  GATE_MAX_STAGE,
  MARKET_CONFIG,
} from '../../config/balance.ts';
import { GENRES, NEWS_EVENTS, getItem, getNews } from '../../data/registry.ts';
import type { GameState, GenreId, ItemDef, NewsEventDef } from '../../types.ts';
import { getWorkshopReputationBonus } from './rebuild.ts';
import { isTraderInPort } from './trader.ts';

export function getCurrentNews(state: GameState): NewsEventDef {
  return getNews(state.news);
}

export function isNewsEffectActive(state: GameState): boolean {
  return state.newsPhase === 'active' || state.newsPhase === 'surprise';
}

export function isNewsEligibleForState(
  news: NewsEventDef,
  state: GameState,
  targetPhase?: 'active' | 'surprise'
): boolean {
  if (news.phase === 'calm') return false;
  if (targetPhase !== undefined && news.phase !== targetPhase) return false;
  if (news.requiresTraderPresent && !isTraderInPort(state)) {
    return false;
  }
  return state.gateStage >= (news.minGateStage ?? 0);
}

export function getEligibleNewsEvents(
  state: GameState,
  targetPhase?: 'active' | 'surprise'
): readonly NewsEventDef[] {
  return NEWS_EVENTS.filter((news) => isNewsEligibleForState(news, state, targetPhase));
}

export function getNewsCustomerMultiplier(state: GameState): number {
  if (!isNewsEffectActive(state)) return 1;
  return getCurrentNews(state).customerMultiplier ?? 1;
}

export function getNewsPriceMultiplier(state: GameState, genreId: GenreId): number {
  if (!isNewsEffectActive(state)) return 1;
  return getCurrentNews(state).priceMultipliers[genreId] ?? 1;
}

export function isBonusBanquetCleared(state: GameState): boolean {
  return Boolean(state.bonusProgress?.banquet?.cleared);
}

export function isBonusBanquetBuffTarget(item: ItemDef): boolean {
  return (
    item.genre === BONUS_BANQUET_CONFIG.buff.genre &&
    BONUS_BANQUET_CONFIG.buff.routes.includes(item.route)
  );
}

export function hasBonusBanquetPriceBuff(state: GameState, itemId: string): boolean {
  if (!isBonusBanquetCleared(state)) return false;
  const item = getItem(itemId);
  return item ? isBonusBanquetBuffTarget(item) : false;
}

export function getCurrentPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const newsPrice = Math.round(item.sellPrice * getNewsPriceMultiplier(state, item.genre));
  if (hasBonusBanquetPriceBuff(state, item.id)) {
    return Math.floor(newsPrice * BONUS_BANQUET_CONFIG.buff.priceMultiplier);
  }
  return newsPrice;
}

export function getNewsDemandMultiplier(state: GameState, genreId: GenreId): number {
  if (!isNewsEffectActive(state)) return 1;
  return getCurrentNews(state).demandMultipliers[genreId] ?? 1;
}

export function isGenreNewsDebuffed(state: GameState, genreId: GenreId): boolean {
  if (!isNewsEffectActive(state)) return false;
  const news = getCurrentNews(state);
  return (news.priceMultipliers[genreId] ?? 1) < 1 || (news.demandMultipliers[genreId] ?? 1) < 1;
}

export function getDaysUntilNewsUpdate(state: GameState): number {
  return Math.max(1, Math.floor(state.newsDaysLeft || 1));
}

export function isBustleBoomActive(state: GameState): boolean {
  return (state.boomDaysLeft || 0) > 0;
}

export function getBoomDaysLeft(state: GameState): number {
  return Math.max(0, Math.floor(state.boomDaysLeft || 0));
}

export function getBustle(state: GameState): number {
  if (isBustleBoomActive(state)) {
    return BUSTLE_CONFIG.bustleMax;
  }
  return Math.max(
    BUSTLE_CONFIG.bustleMin,
    Math.min(BUSTLE_CONFIG.bustleMax, state.bustle || 0)
  );
}

export function getNonBoomBaseCustomerCount(state: GameState): number {
  const repBonus = getWorkshopReputationBonus(state);
  const base = MARKET_CONFIG.baseCustomers + repBonus;
  const mktMult = 1 + (state.lv.mkt || 0) * MARKET_CONFIG.marketingCustomerBonusPerLv;
  const gateMult =
    1 +
    (state.gateStage >= 1 ? MARKET_CONFIG.gateStage1CustomerBonus : 0) +
    (state.gateStage >= 5 ? MARKET_CONFIG.gateStage5CustomerBonus : 0);
  return base * mktMult * gateMult;
}

export function getBustleCustomerMultiplier(state: GameState): number {
  if (isBustleBoomActive(state)) {
    return 1 + BUSTLE_CONFIG.bustleBoomCustomerBonus;
  }
  return (
    1 +
    (getBustle(state) / BUSTLE_CONFIG.bustleMax) * BUSTLE_CONFIG.bustleChargeMaxCustomerBonus
  );
}

export function getBustleBuyProbBonus(state: GameState): number {
  if (isBustleBoomActive(state)) {
    return BUSTLE_CONFIG.bustleBoomBuyProbBonus;
  }
  return (
    (getBustle(state) / BUSTLE_CONFIG.bustleMax) * BUSTLE_CONFIG.bustleChargeMaxBuyProbBonus
  );
}

export function getDayFoodCustomerBonus(state: GameState): number {
  return (state.dayFoodBuff?.customerBonus ?? 0) / 100;
}

export function getDayFoodBuyProbBonus(state: GameState): number {
  return (state.dayFoodBuff?.buyProbBonus ?? 0) / 100;
}

export function isDayFoodBuffMaxed(state: GameState): boolean {
  return (
    (state.dayFoodBuff?.customerBonus ?? 0) >= BUSTLE_CONFIG.maxDayFoodCustomerBonus &&
    (state.dayFoodBuff?.buyProbBonus ?? 0) >= BUSTLE_CONFIG.maxDayFoodBuyProbBonus
  );
}

export function getBaseCustomerCount(state: GameState): number {
  return (
    getNonBoomBaseCustomerCount(state) *
    (getBustleCustomerMultiplier(state) + getDayFoodCustomerBonus(state)) *
    getNewsCustomerMultiplier(state)
  );
}

export function getMaxPurchaseQty(state: GameState): number {
  return (
    MARKET_CONFIG.baseMaxPurchaseQty +
    (state.lv.mkt || 0) * MARKET_CONFIG.marketingMaxQtyBonusPerLv +
    (state.gateStage >= 2 ? MARKET_CONFIG.gateStage2MaxQtyBonus : 0)
  );
}

export function getMaxPurchaseQtyForItem(state: GameState, item: ItemDef): number {
  const baseMax = Math.max(1, getMaxPurchaseQty(state));
  const boomExtra = isBustleBoomActive(state) ? BUSTLE_CONFIG.bustleBoomExtraPurchaseQty : 0;
  if (item.tier === 'base') {
    return baseMax + boomExtra;
  }
  if (item.tier === 'mid') {
    return Math.max(2, Math.round(baseMax * MARKET_CONFIG.midTierMaxPurchaseRatio)) + boomExtra;
  }
  return Math.max(1, Math.round(baseMax * MARKET_CONFIG.finalTierMaxPurchaseRatio)) + boomExtra;
}

const GENRE_SIGN_NAMES: Readonly<Record<GenreId, string>> = Object.freeze({
  food: '辺境ダイナー',
  med: '軌道ファーマシー',
  arm: '軌道アーモリー',
  gad: 'テックガレージ',
});

export function getShopSignName(state: GameState): string {
  const counts: Record<GenreId, number> = { food: 0, med: 0, arm: 0, gad: 0 };
  let occupied = 0;

  for (const slot of state.shelf) {
    if (!slot.id) continue;
    const item = getItem(slot.id);
    if (!item) continue;
    counts[item.genre] += 1;
    occupied += 1;
  }

  let baseName = '総合リビルドショップ';
  if (occupied > 0) {
    let topGenre: GenreId | null = null;
    let topCount = 0;
    let tied = false;

    for (const genre of GENRES) {
      const c = counts[genre.id];
      if (c > topCount) {
        topGenre = genre.id;
        topCount = c;
        tied = false;
      } else if (c === topCount && c > 0) {
        tied = true;
      }
    }

    if (
      topGenre !== null &&
      !tied &&
      (topCount > occupied / 2 || (topCount >= 2 && topCount * 2 >= occupied))
    ) {
      baseName = GENRE_SIGN_NAMES[topGenre];
    }
  }

  const prefix = state.end || state.gateStage >= GATE_MAX_STAGE ? '星間玄関口・' : '';
  return `${prefix}${baseName}`;
}
