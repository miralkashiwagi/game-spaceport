/**
 * 状態から派生値を計算する純粋関数群（DOM非依存）。
 */
import {
  INITIAL_STATE_CONFIG,
  MARKET_CONFIG,
  PHASE_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SUPPLY_CONFIG,
  type PhaseConfig,
} from '../config/balance.ts';
import { getItem, getNews } from '../data/registry.ts';
import type { FacilityDef, GameState, GenreId, ItemDef, NewsEventDef, PhaseNumber } from '../types.ts';

export function getSoldCount(state: GameState, itemId: string): number {
  return state.sold[itemId] || 0;
}

export function getInventoryCount(state: GameState, itemId: string): number {
  return state.inv[itemId] || 0;
}

export function getCurrentNews(state: GameState): NewsEventDef {
  return getNews(state.news);
}

export function getCurrentPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const news = getCurrentNews(state);
  const mult = news.priceMultipliers[item.genre] ?? 1;
  return Math.round(item.sellPrice * mult);
}

export function getTurnover(state: GameState, genreId: GenreId): number {
  const sat = state.sat[genreId] ?? 0;
  const base = Math.max(
    MARKET_CONFIG.turnoverMin,
    1 - sat * MARKET_CONFIG.turnoverSaturationFactor
  );
  const news = getCurrentNews(state);
  const newsMult = news.turnoverMultipliers[genreId] ?? 1;
  return base * newsMult;
}

export function getDiscoveredCount(state: GameState): number {
  return Object.keys(state.disc).length;
}

export function getStorageUsed(state: GameState): number {
  let used = 0;
  for (const qty of Object.values(state.inv)) {
    if (qty > 0) used += 1;
  }
  return used;
}

export function getStorageCapacity(state: GameState): number {
  return INITIAL_STATE_CONFIG.baseStorageSlots + (state.lv.store || 0);
}

export function getShelfCapacity(state: GameState): number {
  return INITIAL_STATE_CONFIG.baseShelfSlots + (state.lv.shelf || 0);
}

export function isOnShelf(state: GameState, itemId: string): boolean {
  return state.shelf.some((slot) => slot.id === itemId);
}

export function canBuyFromMarket(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return false;
  return item.buyPrice > 0 && state.phase >= item.unlockPhase;
}

export function isWholesaleUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item || !item.wholesaleEligible) return false;
  return (
    state.phase >= SUPPLY_CONFIG.wholesaleUnlockPhase &&
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.wholesaleUnlockSold
  );
}

export function getOrderUnitCost(itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  return item.buyPrice > 0
    ? item.buyPrice
    : Math.round(item.sellPrice * SUPPLY_CONFIG.wholesalePriceRate);
}

export function canOrderItem(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item) return false;
  if (item.buyPrice > 0) return canBuyFromMarket(state, item);
  return state.phase >= SUPPLY_CONFIG.wholesaleUnlockPhase && item.wholesaleEligible;
}

export function isAutoOrderUnlocked(state: GameState, itemId: string): boolean {
  return (
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoOrderUnlockSold &&
    canOrderItem(state, itemId)
  );
}

export function isRebuildUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item?.rebuild) return false;
  return getSoldCount(state, itemId) >= item.rebuild.unlockSold;
}

export function getDailyEnergyMax(state: GameState): number {
  return REBUILD_ENERGY_CONFIG.baseByPhase[state.phase] + (state.lv.reactor || 0) * REBUILD_ENERGY_CONFIG.reactorBonusPerLevel;
}

export function getMasteryLevel(state: GameState): number {
  return Math.min(REBUILD_ENERGY_CONFIG.maxMasteryLevel, Math.floor(state.xp / REBUILD_ENERGY_CONFIG.masteryXpPerLevel));
}

export function getRebuildEnergyCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const mastery = getMasteryLevel(state);
  const reduction = Math.min(REBUILD_ENERGY_CONFIG.maxMasteryEnergyReduction, mastery * REBUILD_ENERGY_CONFIG.masteryEnergyReductionPerLevel);
  return Math.max(1, Math.ceil(item.rebuild.difficulty * REBUILD_ENERGY_CONFIG.baseCostPerDifficulty * (1 - reduction)));
}

export function getRebuildMaxCost(itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 1;
  const target = getItem(item.rebuild.to);
  if (!target) return 1;
  return Math.max(1, Math.floor(target.sellPrice / item.sellPrice + 1e-9));
}

export function getRebuildCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 1;
  const kmax = getRebuildMaxCost(itemId);
  const soldOver = Math.max(0, getSoldCount(state, itemId) - item.rebuild.unlockSold);
  const reduction = Math.floor(soldOver / REBUILD_CONFIG.efficiencyStepSold);
  return Math.max(1, kmax - reduction);
}

export function getRebuildEfficiency(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const target = getItem(item.rebuild.to);
  if (!target) return 0;
  const k = getRebuildCost(state, itemId);
  return target.sellPrice / (k * item.sellPrice);
}

export function getRebuildRemainingToImprove(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const k = getRebuildCost(state, itemId);
  if (k <= 1) return 0;
  const kmax = getRebuildMaxCost(itemId);
  const nextThreshold =
    item.rebuild.unlockSold + (kmax - k + 1) * REBUILD_CONFIG.efficiencyStepSold;
  return Math.max(0, nextThreshold - getSoldCount(state, itemId));
}

export function getMutationProbability(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild?.mutation) return 0;
  const scannerLv = state.mutOff ? 0 : state.lv.scan || 0;
  const scannerMult =
    REBUILD_CONFIG.scannerMultipliers[scannerLv] ??
    REBUILD_CONFIG.scannerMultipliers[REBUILD_CONFIG.scannerMultipliers.length - 1];
  const news = getCurrentNews(state);
  const newsBonus = news.mutationBonus[item.genre] ?? 0;
  return Math.min(1, item.rebuild.mutation.baseRate * scannerMult + newsBonus);
}

export function getPhaseConfig(phase: PhaseNumber): PhaseConfig {
  return PHASE_CONFIG[phase] ?? PHASE_CONFIG[3];
}

export function canPromoteToRankA(state: GameState): boolean {
  const p2 = PHASE_CONFIG[2];
  return (
    state.phase === 2 &&
    state.total >= p2.requiredTotalSales &&
    getDiscoveredCount(state) >= p2.requiredDiscovered &&
    state.cr >= p2.examFee
  );
}

export function canBuyInterstellarRoute(state: GameState): boolean {
  const p3 = PHASE_CONFIG[3];
  return state.phase === 3 && !state.end && state.cr >= p3.routePrice;
}

export function isFacilityLocked(state: GameState, facility: FacilityDef): boolean {
  const lv = state.lv[facility.id] || 0;
  if (state.phase === 1) {
    return !(facility.allowPhase1FirstLevel && lv === 0);
  }
  return false;
}

export function getDaysUntilNewsUpdate(state: GameState): number {
  return MARKET_CONFIG.newsIntervalDays - ((state.day - 1) % MARKET_CONFIG.newsIntervalDays);
}
