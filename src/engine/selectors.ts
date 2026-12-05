/**
 * 状態から派生値を計算する純粋関数群（DOM非依存）。
 */
import {
  BUSTLE_CONFIG,
  CLEAR_PHASE_CONFIG,
  INITIAL_STATE_CONFIG,
  PHASE_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  RECYCLING_CONFIG,
  SALVAGE_CONFIG,
  SUPPLY_CONFIG,
  type EffectivePhaseConfig,
  type PhaseConfig,
} from '../config/balance.ts';
import { GENRES, ITEMS, NEWS_EVENTS, getItem, getNews } from '../data/registry.ts';
import type {
  FacilityDef,
  GameState,
  GenreId,
  ItemDef,
  NewsEventDef,
  PhaseNumber,
  SalvageZoneId,
  ShelfSlot,
  ShopId,
  TraderRoute,
} from '../types.ts';

export interface RankProgressInfo {
  readonly pct: number;
  readonly ready: boolean;
  readonly badge: string;
  readonly summary: string;
  readonly callout: string | null;
  readonly calloutTone: 'default' | 'subtle' | null;
}

export interface ZeroStockShelfSlotWarning {
  readonly slotIndex: number;
  readonly itemId: string;
  readonly itemName: string;
}

export interface StartDayShelfWarnings {
  readonly emptySlots: readonly number[];
  readonly zeroStockSlots: readonly ZeroStockShelfSlotWarning[];
}

export interface ItemAnalysisProgress {
  readonly current: number;
  readonly target: number;
  readonly nextGoal: string;
  readonly completed: boolean;
}

export function getSoldCount(state: GameState, itemId: string): number {
  return state.sold[itemId] || 0;
}

export function getInventoryCount(state: GameState, itemId: string): number {
  return state.inv[itemId] || 0;
}

export function hasStorageSlot(state: GameState, itemId: string): boolean {
  return Object.prototype.hasOwnProperty.call(state.inv, itemId);
}

export function getCurrentNews(state: GameState): NewsEventDef {
  return getNews(state.news);
}

export function isNewsEligibleForState(news: NewsEventDef, state: GameState): boolean {
  if (news.isCalm) return false;
  const effectivePhase = state.end ? 8 : state.phase;
  const minPhase = news.minPhase ?? 1;
  if (effectivePhase < minPhase) return false;
  if (news.maxPhase !== undefined && effectivePhase > news.maxPhase) return false;
  return true;
}

export function getEligibleNewsEvents(state: GameState): readonly NewsEventDef[] {
  return NEWS_EVENTS.filter((news) => isNewsEligibleForState(news, state));
}

export function getCurrentPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const news = getCurrentNews(state);
  const mult = news.priceMultipliers[item.genre] ?? 1;
  return Math.round(item.sellPrice * mult);
}

export function getCurrentBuyPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  if (item.source !== 'shop') return item.buyPrice;
  const news = getCurrentNews(state);
  const mult = news.buyPriceMultipliers?.[item.genre] ?? 1;
  return Math.max(1, Math.round(item.buyPrice * mult));
}

export function getCurrentTraderPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const basePrice = state.trader.prices?.[itemId] ?? item.buyPrice;
  if (basePrice <= 0) return 0;
  const news = getCurrentNews(state);
  const mult = news.traderPriceMultiplier ?? 1;
  return Math.max(1, Math.round(basePrice * mult));
}

export function getCurrentSalvageDispatchCost(state: GameState, zoneId: SalvageZoneId): number {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return 0;
  const news = getCurrentNews(state);
  const mult = news.salvageCostMultiplier ?? 1;
  return Math.max(1, Math.round(zone.dispatchCost * mult));
}

export function getNewsCustomerMultiplier(state: GameState): number {
  return getCurrentNews(state).customerMultiplier ?? 1;
}

export function isGenreNewsDebuffed(state: GameState, genreId: GenreId): boolean {
  const news = getCurrentNews(state);
  return (news.priceMultipliers[genreId] ?? 1) < 1 || (news.turnoverMultipliers[genreId] ?? 1) < 1;
}

export function getBustle(state: GameState): number {
  return Math.max(
    BUSTLE_CONFIG.bustleMin,
    Math.min(BUSTLE_CONFIG.bustleMax, state.bustle || 0)
  );
}

export function getBustleCustomerMultiplier(state: GameState): number {
  return 1 + (getBustle(state) / BUSTLE_CONFIG.bustleMax) * BUSTLE_CONFIG.bustleMaxCustomerBonus;
}

export function getBustleBuyProbBonus(state: GameState): number {
  return (getBustle(state) / BUSTLE_CONFIG.bustleMax) * BUSTLE_CONFIG.bustleMaxBuyProbBonus;
}

export function getTurnover(state: GameState, genreId: GenreId): number {
  const news = getCurrentNews(state);
  return news.turnoverMultipliers[genreId] ?? 1;
}

export function getDiscoveredCount(state: GameState): number {
  return Object.keys(state.disc).length;
}

export function getSoldItemCount(state: GameState): number {
  let count = 0;
  for (const qty of Object.values(state.sold)) {
    if (qty > 0) count += 1;
  }
  return count;
}

export function getSoldGenres(state: GameState): GenreId[] {
  const genres = new Set<GenreId>();
  for (const [itemId, qty] of Object.entries(state.sold)) {
    if (qty > 0) {
      const item = getItem(itemId);
      if (item) genres.add(item.genre);
    }
  }
  return GENRES.map((genre) => genre.id).filter((id) => genres.has(id));
}

export function getStorageUsed(state: GameState): number {
  return Object.keys(state.inv).length;
}

export function getStorageCapacity(state: GameState): number {
  return INITIAL_STATE_CONFIG.baseStorageSlots + (state.lv.store || 0);
}

export function isOnShelf(state: GameState, itemId: string): boolean {
  return state.shelf.some((slot) => slot.id === itemId);
}

export function getShelfSlotByItemId(state: GameState, itemId: string): ShelfSlot | undefined {
  return state.shelf.find((slot) => slot.id === itemId);
}

export function getEmptyShelfSlotCount(state: GameState): number {
  return state.shelf.filter((slot) => slot.id === null).length;
}

export function hasEmptyShelfSlot(state: GameState): boolean {
  return state.shelf.some((slot) => slot.id === null);
}

export function getFirstEmptyShelfSlot(state: GameState): ShelfSlot | undefined {
  return state.shelf.find((slot) => slot.id === null);
}

export function getTotalFreeItemSlots(state: GameState): number {
  const freeStorage = Math.max(0, getStorageCapacity(state) - getStorageUsed(state));
  return freeStorage + getEmptyShelfSlotCount(state);
}

export function canStoreItem(state: GameState, itemId: string): boolean {
  return isOnShelf(state, itemId) || hasStorageSlot(state, itemId) || getTotalFreeItemSlots(state) > 0;
}

export function canReturnShelfSlotToStorage(state: GameState, slotIndex: number): boolean {
  const slot = state.shelf[slotIndex];
  if (!slot?.id) return false;
  return hasStorageSlot(state, slot.id) || getStorageUsed(state) < getStorageCapacity(state);
}

export function getOwnedStockForRebuild(state: GameState, itemId: string): number {
  const shelfSlot = getShelfSlotByItemId(state, itemId);
  return shelfSlot ? shelfSlot.q : getInventoryCount(state, itemId);
}

export function getRemovableZeroStockStorageItemIds(state: GameState): string[] {
  return Object.entries(state.inv)
    .filter(([itemId, qty]) => qty <= 0 && !isAnyAutoEnabled(state, itemId))
    .map(([itemId]) => itemId);
}

export function getRemovableZeroStockShelfSlotIndices(state: GameState): number[] {
  const indices: number[] = [];
  for (let i = 0; i < state.shelf.length; i += 1) {
    const slot = state.shelf[i];
    if (slot.id !== null && slot.q <= 0 && !isAnyAutoEnabled(state, slot.id)) {
      indices.push(i);
    }
  }
  return indices;
}

export function getPhaseConfig(phase: PhaseNumber): PhaseConfig {
  return PHASE_CONFIG[phase] ?? PHASE_CONFIG[8];
}

export function getEffectivePhaseConfig(state: GameState): EffectivePhaseConfig {
  return state.end ? CLEAR_PHASE_CONFIG : getPhaseConfig(state.phase);
}

export function getNextPhaseConfig(state: GameState): EffectivePhaseConfig | null {
  if (state.end) return null;
  if (state.phase === 8) return CLEAR_PHASE_CONFIG;
  return PHASE_CONFIG[(state.phase + 1) as PhaseNumber];
}

export function canBuyFromMarket(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return false;
  return item.source === 'shop' && item.buyPrice > 0 && state.phase >= item.unlockPhase;
}

export function isMarketItemRotating(itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || item.source !== 'shop') return false;
  const [, group] = item.id.split('_');
  return group !== 'r1';
}

export function isMarketItemAvailableOnDay(day: number, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || item.source !== 'shop') return false;
  const [, group] = item.id.split('_');
  if (group === 'r1') return true;
  const isOddDay = day % 2 === 1;
  if (group === 'sp' || group === 'r2') {
    return isOddDay
      ? item.genre === 'food' || item.genre === 'med'
      : item.genre === 'arm' || item.genre === 'gad';
  }
  if (group === 'd1') return isOddDay;
  if (group === 'd2') return !isOddDay;
  return true;
}

export function isMarketItemAvailableToday(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return false;
  return canBuyFromMarket(state, item) && isMarketItemAvailableOnDay(state.day, item);
}

export function isMarketItemAvailableTomorrow(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return false;
  return canBuyFromMarket(state, item) && isMarketItemAvailableOnDay(state.day + 1, item);
}

export function getShopItems(state: GameState, shopId: ShopId): readonly ItemDef[] {
  return ITEMS.filter((item) => item.shopId === shopId && canBuyFromMarket(state, item));
}

export function getTraderRouteLabel(route: TraderRoute): string {
  return route === 'e2' ? '深域便' : '外縁便';
}

export function getTraderStock(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return 0;
  return Math.max(0, Math.floor(state.trader.stock[item.id] || 0));
}

export function canBuyFromTrader(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || state.trader.route === null) return false;
  return getTraderStock(state, item) > 0;
}

export function getMarketDailyCap(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || !isMarketItemAvailableToday(state, item)) return 0;
  return getEffectivePhaseConfig(state).marketCaps[item.route];
}

export function getMarketStock(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return 0;
  const cap = getMarketDailyCap(state, item);
  if (cap <= 0) return 0;
  const raw = state.marketStock[item.id];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return cap;
  return Math.max(0, Math.min(cap, Math.floor(raw)));
}

export function isWholesaleUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item || item.wholesalePrice <= 0) return false;
  return getSoldCount(state, itemId) >= SUPPLY_CONFIG.wholesaleUnlockSold;
}

export function isAutoEligibleItem(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item || item.autoBuyPrice <= 0 || !state.disc[itemId]) {
    return false;
  }
  if (item.rebuild !== null) {
    return true;
  }
  return isWholesaleUnlocked(state, itemId);
}

export function isItemAnalysisComplete(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item) return false;
  return getSoldCount(state, itemId) >= SUPPLY_CONFIG.wholesaleUnlockSold;
}

export function getAutoBuyFeeMultiplier(state: GameState, itemId: string): number {
  const sold = getSoldCount(state, itemId);
  if (sold >= SUPPLY_CONFIG.wholesaleUnlockSold) return 0;
  if (sold >= SUPPLY_CONFIG.feeDiscountStep2Sold) return 1 - SUPPLY_CONFIG.feeDiscountStep2Rate;
  if (sold >= SUPPLY_CONFIG.feeDiscountStep1Sold) return 1 - SUPPLY_CONFIG.feeDiscountStep1Rate;
  return 1;
}

export function getEffectiveAutoBuyPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item || item.autoBuyPrice <= 0) return 0;
  const basePrice = item.buyPrice > 0 ? item.buyPrice : item.wholesalePrice;
  const fee = Math.max(0, item.autoBuyPrice - basePrice);
  return Math.round(basePrice + fee * getAutoBuyFeeMultiplier(state, itemId));
}

export function getItemAnalysisProgress(state: GameState, itemId: string): ItemAnalysisProgress {
  const item = getItem(itemId);
  if (!item) {
    return {
      current: 0,
      target: SUPPLY_CONFIG.wholesaleUnlockSold,
      nextGoal: '',
      completed: false,
    };
  }

  const sold = getSoldCount(state, itemId);
  if (item.rebuild && sold < item.rebuild.unlockSold) {
    return {
      current: sold,
      target: item.rebuild.unlockSold,
      nextGoal: 'リビルド解放',
      completed: false,
    };
  }

  if (sold < SUPPLY_CONFIG.feeDiscountStep1Sold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.feeDiscountStep1Sold,
      nextGoal: '自動仕入れ手数料30%減',
      completed: false,
    };
  }

  if (sold < SUPPLY_CONFIG.feeDiscountStep2Sold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.feeDiscountStep2Sold,
      nextGoal: '自動仕入れ手数料60%減',
      completed: false,
    };
  }

  if (sold < SUPPLY_CONFIG.wholesaleUnlockSold) {
    const nextGoal = item.rebuild
      ? 'メーカー卸契約・手数料無料'
      : item.isMutation
        ? '特注量産卸・自動仕入れ解放'
        : 'メーカー卸契約・自動仕入れ解放';
    return {
      current: sold,
      target: SUPPLY_CONFIG.wholesaleUnlockSold,
      nextGoal,
      completed: false,
    };
  }

  return {
    current: sold,
    target: SUPPLY_CONFIG.wholesaleUnlockSold,
    nextGoal: '解析完了',
    completed: true,
  };
}

export function isMorningAutoUnlocked(state: GameState, itemId: string): boolean {
  return (state.lv.autoSupply || 0) >= 1 && isAutoEligibleItem(state, itemId);
}

export function isRealtimeAutoUnlocked(state: GameState, itemId: string): boolean {
  return (state.lv.autoSupply || 0) >= 2 && isAutoEligibleItem(state, itemId);
}

export function isAnyAutoUnlocked(state: GameState, itemId: string): boolean {
  return isMorningAutoUnlocked(state, itemId) || isRealtimeAutoUnlocked(state, itemId);
}

export function isAnyAutoEnabled(state: GameState, itemId: string): boolean {
  return (
    (isMorningAutoUnlocked(state, itemId) && Boolean(state.autoMorning[itemId])) ||
    (isRealtimeAutoUnlocked(state, itemId) && Boolean(state.autoRealtime[itemId]))
  );
}

function resolveAutoTargetQty(rawQty: number | undefined, fallback: number): number {
  if (typeof rawQty !== 'number' || !Number.isFinite(rawQty)) return fallback;
  return Math.max(
    SUPPLY_CONFIG.minTargetQty,
    Math.min(SUPPLY_CONFIG.maxTargetQty, Math.floor(rawQty))
  );
}

export function getMorningAutoTargetQty(state: GameState, itemId: string): number {
  return resolveAutoTargetQty(state.autoMorningQty[itemId], SUPPLY_CONFIG.morningTargetQty);
}

export function getRealtimeAutoTargetQty(state: GameState, itemId: string): number {
  return resolveAutoTargetQty(state.autoRealtimeQty[itemId], SUPPLY_CONFIG.realtimeTargetQty);
}

export function isRebuildUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item?.rebuild) return false;
  return getSoldCount(state, itemId) >= item.rebuild.unlockSold;
}

export function getReactorLevelBonus(level: number): number {
  if (!Number.isInteger(level) || level < 1) return 0;
  return REBUILD_ENERGY_CONFIG.reactorBonusByLevel[level - 1] ?? 0;
}

export function getReactorEnergyBonus(reactorLevel: number): number {
  const maxLv = REBUILD_ENERGY_CONFIG.reactorBonusByLevel.length;
  const clampedLv = Number.isFinite(reactorLevel)
    ? Math.max(0, Math.min(maxLv, Math.floor(reactorLevel)))
    : 0;
  let total = 0;
  for (let i = 0; i < clampedLv; i += 1) {
    total += REBUILD_ENERGY_CONFIG.reactorBonusByLevel[i];
  }
  return total;
}

export function getDailyEnergyMax(state: GameState): number {
  return (
    REBUILD_ENERGY_CONFIG.baseByPhase[state.phase] +
    getReactorEnergyBonus(state.lv.reactor || 0)
  );
}

export function getMasteryLevel(state: GameState): number {
  return Math.min(
    REBUILD_ENERGY_CONFIG.maxMasteryLevel,
    Math.floor(state.xp / REBUILD_ENERGY_CONFIG.masteryXpPerLevel)
  );
}

export function getRebuildEnergyCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const mastery = getMasteryLevel(state);
  const reduction = Math.min(
    REBUILD_ENERGY_CONFIG.maxMasteryEnergyReduction,
    mastery * REBUILD_ENERGY_CONFIG.masteryEnergyReductionPerLevel
  );
  const newsMult = getCurrentNews(state).rebuildEnergyMultiplier ?? 1;
  return Math.max(
    1,
    Math.ceil(
      item.rebuild.difficulty *
        REBUILD_ENERGY_CONFIG.baseCostPerDifficulty *
        (1 - reduction) *
        newsMult
    )
  );
}

export function getRebuildMaxCost(itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 1;
  const target = getItem(item.rebuild.to);
  if (!target) return 1;
  const raw = Math.max(2, Math.floor(target.sellPrice / item.sellPrice + 1e-9));
  if (itemId.endsWith('_g_by1')) {
    return Math.min(RECYCLING_CONFIG.byproductMaxRebuildCost.by1, raw);
  }
  if (itemId.endsWith('_g_by2')) {
    return Math.min(RECYCLING_CONFIG.byproductMaxRebuildCost.by2, raw);
  }
  return raw;
}

export function getRebuildCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 1;
  const kmax = getRebuildMaxCost(itemId);
  const stepSold = item.rebuild.difficulty * REBUILD_CONFIG.efficiencyStepPerDifficulty;
  const soldOver = Math.max(0, getSoldCount(state, itemId) - item.rebuild.unlockSold);
  const soldReduction = Math.floor(soldOver / stepSold);
  const masteryReduction = Math.floor(
    getMasteryLevel(state) / REBUILD_CONFIG.masteryLevelsPerCostReduction
  );
  return Math.max(1, kmax - soldReduction - masteryReduction);
}

export function getRebuildRemainingToImprove(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const k = getRebuildCost(state, itemId);
  if (k <= 1) return 0;
  const stepSold = item.rebuild.difficulty * REBUILD_CONFIG.efficiencyStepPerDifficulty;
  const soldOver = Math.max(0, getSoldCount(state, itemId) - item.rebuild.unlockSold);
  const soldReduction = Math.floor(soldOver / stepSold);
  const nextThreshold = item.rebuild.unlockSold + (soldReduction + 1) * stepSold;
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

export function getMassProdBonusChance(state: GameState): number {
  const rates = REBUILD_CONFIG.massProdBonusChanceByLevel;
  const level = Math.max(0, Math.min(rates.length - 1, state.lv.massProd || 0));
  return rates[level];
}

export function canPromoteToNextRank(state: GameState): boolean {
  if (state.end) return false;
  const cfg = getPhaseConfig(state.phase);
  if (cfg.kind !== 'exam') return false;
  return (
    state.total >= cfg.requiredTotalSales &&
    getSoldItemCount(state) >= cfg.requiredDiscovered &&
    state.cr >= cfg.examFee
  );
}

export function canBuyInterstellarRoute(state: GameState): boolean {
  const cfg = PHASE_CONFIG[8];
  return state.phase === 8 && !state.end && state.cr >= cfg.routePrice;
}

export function getRankProgress(state: GameState): RankProgressInfo {
  const cfg = getEffectivePhaseConfig(state);
  if (cfg.kind === 'clear') {
    const disc = getDiscoveredCount(state);
    const pct = Math.min(100, Math.round((disc / ITEMS.length) * 100));
    return {
      pct,
      ready: false,
      badge: cfg.code,
      summary: `図鑑 ${disc}/${ITEMS.length}`,
      callout: null,
      calloutTone: null,
    };
  }
  if (cfg.kind === 'debt') {
    const pct = Math.min(100, Math.max(0, Math.round(((cfg.debtTotal - state.debt) / cfg.debtTotal) * 100)));
    const canFullRepay = state.cr >= state.debt && state.debt > 0;
    const ready = state.cr >= Math.min(cfg.partialRepayStep, state.debt) && state.debt > 0;
    const canShowRepayCallout =
      !canFullRepay &&
      state.debt === cfg.debtTotal &&
      state.day >= cfg.repayCalloutMinDay &&
      state.cr >= Math.min(cfg.partialRepayStep, state.debt) + cfg.repayCalloutBuffer;
    const callout = canFullRepay ? '昇格可能!' : canShowRepayCallout ? '返済可能' : null;
    const calloutTone = canFullRepay ? 'default' : canShowRepayCallout ? 'subtle' : null;
    return {
      pct,
      ready,
      badge: cfg.code,
      summary: `借金残 ${state.debt.toLocaleString()}CR (${pct}%)`,
      callout,
      calloutTone,
    };
  }
  if (cfg.kind === 'exam') {
    const salesRatio = Math.min(1, state.total / cfg.requiredTotalSales);
    const discRatio = Math.min(1, getSoldItemCount(state) / cfg.requiredDiscovered);
    const ready = canPromoteToNextRank(state);
    const rawPct = Math.round(((salesRatio + discRatio) / 2) * 100);
    const pct = ready ? 100 : Math.min(99, rawPct);
    const nextShort = cfg.nextRankLabel?.replace('ランク', '') ?? '';
    return {
      pct,
      ready,
      badge: cfg.code,
      summary: ready ? `次(${nextShort})へ昇格可能!` : `次(${nextShort})まで ${pct}%`,
      callout: ready ? '昇格可能!' : null,
      calloutTone: ready ? 'default' : null,
    };
  }
  // buyout (phase 8)
  const pct = Math.min(100, Math.round((state.cr / cfg.routePrice) * 100));
  const ready = canBuyInterstellarRoute(state);
  return {
    pct,
    ready,
    badge: cfg.code,
    summary: ready ? 'ルート買収可能!' : `買収まで ${pct}%`,
    callout: ready ? '買収可能!' : null,
    calloutTone: ready ? 'default' : null,
  };
}

export function getStartDayShelfWarnings(state: GameState): StartDayShelfWarnings {
  const emptySlots: number[] = [];
  const zeroStockSlots: ZeroStockShelfSlotWarning[] = [];

  for (let index = 0; index < state.shelf.length; index += 1) {
    const slot = state.shelf[index];
    if (slot.id === null) {
      emptySlots.push(index);
      continue;
    }

    if (slot.q <= 0) {
      const item = getItem(slot.id);
      zeroStockSlots.push({
        slotIndex: index,
        itemId: slot.id,
        itemName: item?.name ?? slot.id,
      });
    }
  }

  return { emptySlots, zeroStockSlots };
}

export function getFacilityUnlockPhase(facility: FacilityDef): PhaseNumber {
  // 設備を段階解禁し、借金完済直後に全機能が一度に開かないようにする。
  const unlockPhase: Partial<Record<FacilityDef['id'], PhaseNumber>> = {
    reactor: 2,
    autoSupply: 2,
    salvage: SALVAGE_CONFIG.unlockPhase,
    scan: 3,
    drone: 4,
    mkt: 5,
    massProd: 7,
  };
  return unlockPhase[facility.id] ?? 2;
}

export function isFacilityLocked(state: GameState, facility: FacilityDef): boolean {
  const lv = state.lv[facility.id] || 0;
  if (state.phase === 1) {
    return !(facility.allowPhase1FirstLevel && lv === 0);
  }
  return state.phase < getFacilityUnlockPhase(facility);
}

export function getDaysUntilNewsUpdate(state: GameState): number {
  return Math.max(1, Math.floor(state.newsDaysLeft || 1));
}
