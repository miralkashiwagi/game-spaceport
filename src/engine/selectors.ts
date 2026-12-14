/**
 * 状態から派生値を計算する純粋関数群（DOM非依存）。
 */
import {
  ANALYZE_TP_CONFIG,
  BUSTLE_CONFIG,
  DEBT_CONFIG,
  GATE_CONFIG,
  GATE_STAGES,
  MARKET_CONFIG,
  MARKET_STOCK_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  SHOP_CONFIG,
  SUPPLY_CONFIG,
  TRADER_CONFIG,
  WAREHOUSE_CONFIG,
} from '../config/balance.ts';
import {
  AUTO_PRODUCERS,
  GENRES,
  ITEMS,
  NEWS_EVENTS,
  TP_UPGRADES,
  getAutoProducer,
  getFacility,
  getItem,
  getNews,
  getTpUpgrade,
} from '../data/registry.ts';
import type {
  AutoProducerId,
  FacilityId,
  GameState,
  GatePartRequirement,
  GateStage,
  GateStageDef,
  GenreId,
  ItemDef,
  ItemUseKind,
  NewsEventDef,
  SalvagePolicy,
  SalvageZoneId,
  ShelfSlot,
  ShopId,
  TpUpgradeId,
  TraderRoute,
} from '../types.ts';

export interface GatePartStatus {
  readonly index: number;
  readonly requirement: GatePartRequirement;
  readonly label: string;
  readonly delivered: number;
  readonly owned: number;
  readonly current: number;
  readonly required: number;
  readonly remaining: number;
  readonly deliverable: number;
  readonly deliveredComplete: boolean;
  readonly fulfilled: boolean;
  readonly matchingItemIds: readonly string[];
}

export interface GateRepairProgressInfo {
  readonly mode: 'debt' | 'gate' | 'complete';
  readonly pct: number;
  readonly ready: boolean;
  readonly badge: string;
  readonly summary: string;
  readonly callout: string | null;
  readonly calloutTone: 'default' | 'subtle' | null;
  readonly gateStage: GateStage;
  readonly nextStage: GateStageDef | null;
  readonly requiredCredits: number;
  readonly creditsPaidAmount: number;
  readonly creditsPaid: boolean;
  readonly remainingCredits: number;
  readonly creditsReady: boolean;
  readonly parts: readonly GatePartStatus[];
  readonly partsReady: boolean;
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

// ===========================================================================
// 在庫・倉庫・棚・一時保管ドック
// ===========================================================================

export function getSoldCount(state: GameState, itemId: string): number {
  return state.sold[itemId] || 0;
}

export function getInventoryCount(state: GameState, itemId: string): number {
  return state.inv[itemId] || 0;
}

export function hasStorageSlot(state: GameState, itemId: string): boolean {
  return Object.prototype.hasOwnProperty.call(state.inv, itemId);
}

export function getStorageUsed(state: GameState): number {
  return Object.keys(state.inv).length;
}

export function getStorageCapacity(state: GameState): number {
  return WAREHOUSE_CONFIG.baseSlots + (state.lv.store || 0) * WAREHOUSE_CONFIG.slotsPerLevel;
}

export function getWarehouseItemIds(state: GameState): string[] {
  return Object.keys(state.inv).filter((id) => hasStorageSlot(state, id));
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

export function getTotalOwnedCount(state: GameState, itemId: string): number {
  const shelfQty = getShelfSlotByItemId(state, itemId)?.q ?? 0;
  return shelfQty + getInventoryCount(state, itemId);
}

export function getOverflowDockCount(state: GameState): number {
  let total = 0;
  for (const qty of Object.values(state.overflowDock)) {
    if (qty > 0) total += Math.floor(qty);
  }
  return total;
}

export function hasOverflowDockItems(state: GameState): boolean {
  return Object.values(state.overflowDock).some((qty) => qty > 0);
}

export function hasExistingItemSlot(state: GameState, itemId: string): boolean {
  return isOnShelf(state, itemId) || hasStorageSlot(state, itemId);
}

export function isMarketPurchaseBlockedByDock(state: GameState, itemId: string): boolean {
  return hasOverflowDockItems(state) && !hasExistingItemSlot(state, itemId);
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

// ===========================================================================
// 販売マイルストーン（全商品共通 30/60/150/300）
// ===========================================================================

export function isMorningAutoUnlocked(state: GameState, itemId: string): boolean {
  return Boolean(getItem(itemId)) && getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoMorningUnlockSold;
}

export function isRebuildUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  return Boolean(item?.rebuild) && getSoldCount(state, itemId) >= SUPPLY_CONFIG.rebuildUnlockSold;
}

export function isProtectedFromAutoShelf(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item) return true;
  if (Boolean(state.autoShelfLock?.[itemId])) return true;

  const progress = getGateRepairProgress(state);
  if (
    progress.mode === 'gate' &&
    progress.parts.some(
      (part) => !part.deliveredComplete && part.matchingItemIds.includes(itemId)
    )
  ) {
    return true;
  }

  if (state.end || state.gateStage >= 5 || item.route !== 'f3') return false;
  if (item.tier === 'mut') return true;

  if (
    (item.tier === 'base' || item.tier === 'mid') &&
    isRebuildUnlocked(state, itemId)
  ) {
    const mutationId = `${item.genre}_f3_mut`;
    const mutationDelivered =
      progress.mode === 'gate' &&
      progress.parts.some(
        (part) => part.deliveredComplete && part.matchingItemIds.includes(mutationId)
      );
    return getTotalOwnedCount(state, mutationId) <= 0 && !mutationDelivered;
  }

  return false;
}

export function isRebuildEfficient(state: GameState, itemId: string): boolean {
  return (
    Boolean(getItem(itemId)) &&
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.rebuildEfficiencyUnlockSold
  );
}

export function isRealtimeAutoUnlocked(state: GameState, itemId: string): boolean {
  return (
    Boolean(getItem(itemId)) &&
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold
  );
}

export function isWholesaleUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item || item.wholesalePrice <= 0) return false;
  return getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
}

export function isAnyAutoUnlocked(state: GameState, itemId: string): boolean {
  return isMorningAutoUnlocked(state, itemId) || isRealtimeAutoUnlocked(state, itemId);
}

export function isItemAnalysisComplete(state: GameState, itemId: string): boolean {
  return (
    Boolean(getItem(itemId)) &&
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold
  );
}

export interface RebuildCostReductionNotice {
  readonly remainingSold: number;
  readonly nextCost: number;
}

export function getRebuildCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  const baseCost = item?.rebuild
    ? SUPPLY_CONFIG.rebuildMaterialCountByDifficulty[item.rebuild.difficulty]
    : SUPPLY_CONFIG.rebuildMaterialCountBase;
  const sold = getSoldCount(state, itemId);
  const craftLv = state.tpLv.techCraft || 0;

  let reduction = 0;
  if (sold >= SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) reduction += 1;
  if (sold >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold) reduction += 1;
  for (const threshold of SUPPLY_CONFIG.rebuildCraftReductionLevels) {
    if (craftLv >= threshold) reduction += 1;
  }

  return Math.max(SUPPLY_CONFIG.rebuildMaterialCountMin, baseCost - reduction);
}

export function getNextRebuildCostReductionBySold(
  state: GameState,
  itemId: string
): RebuildCostReductionNotice | null {
  const item = getItem(itemId);
  if (!item?.rebuild) return null;

  const currentCost = getRebuildCost(state, itemId);
  if (currentCost <= SUPPLY_CONFIG.rebuildMaterialCountMin) return null;

  const sold = getSoldCount(state, itemId);
  let target: number | null = null;
  if (sold < SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) {
    target = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  } else if (sold < SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold) {
    target = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  }
  if (target === null) return null;

  return {
    remainingSold: target - sold,
    nextCost: Math.max(SUPPLY_CONFIG.rebuildMaterialCountMin, currentCost - 1),
  };
}

export function getEffectiveBuyPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const basePrice = isWholesaleUnlocked(state, itemId) ? item.wholesalePrice : item.buyPrice;
  const mult = isNewsEffectActive(state)
    ? (getCurrentNews(state).buyPriceMultipliers?.[item.genre] ?? 1)
    : 1;
  return Math.max(1, Math.round(basePrice * mult));
}

export function getCurrentBuyPrice(state: GameState, itemId: string): number {
  return getEffectiveBuyPrice(state, itemId);
}

export function getEffectiveAutoBuyPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  return isWholesaleUnlocked(state, itemId) ? item.wholesalePrice : item.buyPrice;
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
  return resolveAutoTargetQty(state.autoMorningQty[itemId], SUPPLY_CONFIG.defaultTargetQty);
}

export function getRealtimeAutoTargetQty(state: GameState, itemId: string): number {
  return resolveAutoTargetQty(state.autoRealtimeQty[itemId], SUPPLY_CONFIG.defaultTargetQty);
}

export function getItemAnalysisProgress(state: GameState, itemId: string): ItemAnalysisProgress {
  const item = getItem(itemId);
  if (!item) {
    return {
      current: 0,
      target: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
      nextGoal: '',
      completed: false,
    };
  }

  const sold = getSoldCount(state, itemId);
  if (sold < SUPPLY_CONFIG.autoMorningUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.autoMorningUnlockSold,
      nextGoal: '朝イチ自動仕入れ解放',
      completed: false,
    };
  }

  if (item.rebuild && sold < SUPPLY_CONFIG.rebuildUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.rebuildUnlockSold,
      nextGoal: 'リビルド解放',
      completed: false,
    };
  }

  if (item.rebuild && sold < SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
      nextGoal: 'リビルド効率化（素材-1個）',
      completed: false,
    };
  }

  if (sold < SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
      nextGoal: '随時自動仕入れ・卸割引解放',
      completed: false,
    };
  }

  return {
    current: sold,
    target: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
    nextGoal: '解析完了',
    completed: true,
  };
}

// ===========================================================================
// リビルド成功率・消費EN・変異率
// ===========================================================================

export function getReactorEnergyBonus(reactorLv: number): number {
  const clampedLv = Math.max(
    0,
    Math.min(REBUILD_ENERGY_CONFIG.reactorBonusByLevel.length, Math.floor(reactorLv || 0))
  );
  let total = 0;
  for (let i = 0; i < clampedLv; i += 1) {
    total += REBUILD_ENERGY_CONFIG.reactorBonusByLevel[i];
  }
  return total;
}

export function getDailyEnergyMax(state: GameState): number {
  const techEnergyBonus =
    (state.tpLv.techEnergy || 0) * (getTpUpgrade('techEnergy')?.effectPerLevel ?? 10);
  return (
    REBUILD_ENERGY_CONFIG.baseMaxEn +
    getReactorEnergyBonus(state.lv.reactor || 0) +
    techEnergyBonus +
    (state.nextDayMaxEnBonus || 0)
  );
}

export function getRebuildEnergyCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const baseCost = item.rebuild.difficulty * REBUILD_ENERGY_CONFIG.enCostPerDifficulty;
  const newsMult = isNewsEffectActive(state)
    ? (getCurrentNews(state).rebuildEnergyMultiplier ?? 1)
    : 1;
  const buffMult = state.dayMedBuff?.enCostMultiplier ?? 1;
  return Math.max(1, Math.ceil(baseCost * newsMult * buffMult));
}

export function isRebuildEnergyReduced(state: GameState): boolean {
  const newsReduced =
    isNewsEffectActive(state) && (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
  const buffReduced = (state.dayMedBuff?.enCostMultiplier ?? 1) < 1;
  return newsReduced || buffReduced;
}

export function getRebuildSuccessRate(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  if (state.dayMedBuff?.guaranteeSuccess) {
    return REBUILD_CONFIG.maxSuccessRate;
  }
  const craftBonusPerLv = getTpUpgrade('techCraft')?.effectPerLevel ?? 2;
  const raw =
    REBUILD_CONFIG.baseSuccessRateAtDifficulty1 -
    (item.rebuild.difficulty - 1) * REBUILD_CONFIG.successRatePenaltyPerDifficulty +
    (state.tpLv.techCraft || 0) * craftBonusPerLv +
    (state.dayMedBuff?.successBonus ?? 0);
  return Math.max(REBUILD_CONFIG.minSuccessRate, Math.min(REBUILD_CONFIG.maxSuccessRate, raw));
}

export function getMutationProbability(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild?.mutationIds?.length) return 0;
  if (state.mutOff) return REBUILD_CONFIG.baseMutationRate;
  const baseRate = item.rebuild.mutationBaseRate ?? REBUILD_CONFIG.baseMutationRate;
  const mutationPerLv = getTpUpgrade('techMutation')?.effectPerLevel ?? 0.01;
  const newsBonus = isNewsEffectActive(state)
    ? (getCurrentNews(state).mutationBonus[item.genre] ?? 0)
    : 0;
  const raw =
    baseRate +
    (state.lv.scan || 0) * REBUILD_CONFIG.scannerBonusPerLevel +
    (state.tpLv.techMutation || 0) * mutationPerLv +
    newsBonus;
  return Math.max(0, Math.min(1, raw));
}

// ===========================================================================
// 「使う」・TP強化
// ===========================================================================

export function getItemUseActions(_state: GameState, itemId: string): ItemUseKind[] {
  const item = getItem(itemId);
  if (!item?.useEffect) return [];
  return [item.useEffect.kind];
}

export function getItemAnalyzeTp(itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const baseTp = Math.max(
    ANALYZE_TP_CONFIG.minTp,
    Math.round(item.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor)
  );
  const mult =
    item.analyzeTpMultiplier ??
    (item.isMutation ? ANALYZE_TP_CONFIG.mutationMultiplier : 1);
  return Math.max(ANALYZE_TP_CONFIG.minTp, Math.round(baseTp * mult));
}

export function getTpUpgradeCost(id: TpUpgradeId, currentLv: number): number {
  const upgrade = getTpUpgrade(id);
  if (!upgrade) return 0;
  const lv = Math.max(0, Math.floor(currentLv));
  return upgrade.baseCost + lv * upgrade.costStep;
}

export function shouldShowTpUpgradeCallout(state: GameState): boolean {
  let maxRequiredTp = 0;
  let hasUnmaxed = false;
  for (const upgrade of TP_UPGRADES) {
    const lv = state.tpLv[upgrade.id] || 0;
    if (lv >= upgrade.maxLevel) continue;
    hasUnmaxed = true;
    const cost = getTpUpgradeCost(upgrade.id, lv);
    if (cost > maxRequiredTp) {
      maxRequiredTp = cost;
    }
  }
  if (!hasUnmaxed) return false;
  return state.tp >= maxRequiredTp * 5;
}

// ===========================================================================
// 店舗・行商・サルベージ・自動生産・設備
// ===========================================================================

export function isShopUnlocked(state: GameState, shopId: ShopId): boolean {
  return shopId === 'junk' || Boolean(state.unlockedShops[shopId]);
}

export function canBuyFromMarket(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || item.source !== 'shop' || item.buyPrice <= 0 || !item.shopId) {
    return false;
  }
  return isShopUnlocked(state, item.shopId);
}

export function getShopItems(state: GameState, shopId: ShopId): readonly ItemDef[] {
  return ITEMS.filter((item) => item.shopId === shopId && canBuyFromMarket(state, item));
}

export function getMarketDailyStock(state: GameState): number {
  if (!state.debtCleared) {
    return MARKET_STOCK_CONFIG.debtRepayingDailyStock;
  }
  return (
    MARKET_STOCK_CONFIG.dailyStockByGateStage[state.gateStage] ??
    MARKET_STOCK_CONFIG.dailyStockByGateStage[0]
  );
}

export function getMarketStock(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || !canBuyFromMarket(state, item)) return 0;
  if (Object.prototype.hasOwnProperty.call(state.marketStock, item.id)) {
    const raw = state.marketStock[item.id];
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : getMarketDailyStock(state);
  }
  return getMarketDailyStock(state);
}

export function getTraderCycleDays(state: GameState): number {
  return TRADER_CONFIG.cycleDaysByGateStage[state.gateStage] ?? TRADER_CONFIG.cycleDaysByGateStage[0];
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
  if (!item) return false;
  const hasActiveRoute = state.trader.route !== null || state.trader.activeRoutes.length > 0;
  return hasActiveRoute && getTraderStock(state, item) > 0;
}

export function getCurrentTraderPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const basePrice = state.trader.prices?.[itemId] ?? item.buyPrice;
  if (basePrice <= 0) return 0;
  const mult = isNewsEffectActive(state)
    ? (getCurrentNews(state).traderPriceMultiplier ?? 1)
    : 1;
  return Math.max(1, Math.round(basePrice * mult));
}

export interface SalvageLevelProgress {
  readonly level: number;
  readonly maxLevel: number;
  readonly exp: number;
  readonly currentThreshold: number;
  readonly nextThreshold: number | null;
  readonly expInLevel: number;
  readonly expNeededForNext: number;
  readonly isMax: boolean;
}

export function getSalvageLevel(state: GameState): number {
  const exp = Math.max(0, Math.floor(state.salvageExp || 0));
  const thresholds = SALVAGE_CONFIG.levelThresholds;
  let level = 1;
  for (let i = 0; i < thresholds.length && i < SALVAGE_CONFIG.maxLevel; i += 1) {
    if (exp >= thresholds[i]) {
      level = i + 1;
    } else {
      break;
    }
  }
  return Math.min(SALVAGE_CONFIG.maxLevel, Math.max(1, level));
}

export function getSalvageLevelProgress(state: GameState): SalvageLevelProgress {
  const exp = Math.max(0, Math.floor(state.salvageExp || 0));
  const level = getSalvageLevel(state);
  const maxLevel = SALVAGE_CONFIG.maxLevel;
  const isMax = level >= maxLevel;
  const currentThreshold = SALVAGE_CONFIG.levelThresholds[level - 1] ?? 0;
  const nextThreshold = isMax ? null : (SALVAGE_CONFIG.levelThresholds[level] ?? null);
  const expInLevel = Math.max(0, exp - currentThreshold);
  const expNeededForNext =
    nextThreshold !== null ? Math.max(1, nextThreshold - currentThreshold) : 0;
  return {
    level,
    maxLevel,
    exp,
    currentThreshold,
    nextThreshold,
    expInLevel,
    expNeededForNext,
    isMax,
  };
}

function getSalvageZoneGrowthProgress(state: GameState, zoneId: SalvageZoneId): number {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return 0;
  const level = getSalvageLevel(state);
  const span = Math.max(1, zone.qtyCapLevel - zone.unlockLevel);
  return Math.max(0, Math.min(1, (level - zone.unlockLevel) / span));
}

export function getSalvageQtyMultiplier(
  state: GameState,
  zoneId: SalvageZoneId = 'f1'
): number {
  const progress = getSalvageZoneGrowthProgress(state, zoneId);
  return 1 + progress * (SALVAGE_CONFIG.maxQtyMultiplier - 1);
}

export function getSalvageQtyRange(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy
): [number, number] {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return [1, 1];
  const progress = getSalvageZoneGrowthProgress(state, zoneId);
  if (policy === 'deep') {
    const [baseMin, baseMax] = zone.deepQtyRange;
    const [capMin, capMax] = SALVAGE_CONFIG.maxDeepQtyRange;
    return [
      Math.max(1, Math.round(baseMin + (capMin - baseMin) * progress)),
      Math.max(1, Math.round(baseMax + (capMax - baseMax) * progress)),
    ];
  }
  const [baseMin, baseMax] = zone.normalQtyRange;
  const [capMin, capMax] = SALVAGE_CONFIG.maxNormalQtyRange;
  const gateBonus =
    zoneId === 'f1' && state.gateStage >= 1
      ? SALVAGE_CONFIG.gateStage1F1NormalQtyBonus
      : zoneId === 'f3' && state.gateStage >= 4
        ? SALVAGE_CONFIG.gateStage4F3NormalQtyBonus
        : 0;
  return [
    Math.max(1, Math.round(baseMin + (capMin - baseMin) * progress)) + gateBonus,
    Math.max(1, Math.round(baseMax + (capMax - baseMax) * progress)) + gateBonus,
  ];
}

export function getSalvageMaxSlots(state: GameState): number {
  return Math.min(
    SALVAGE_CONFIG.maxMissionSlots,
    SALVAGE_CONFIG.baseMissionSlots +
      Math.max(0, state.lv.probe || 0) * SALVAGE_CONFIG.slotsPerProbeLevel
  );
}

export function isSalvageZoneUnlocked(state: GameState, zoneId: SalvageZoneId): boolean {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return false;
  return getSalvageLevel(state) >= zone.unlockLevel;
}

export function isValidSalvageTargetItem(
  zoneId: SalvageZoneId,
  itemId: string | null | undefined
): itemId is string {
  if (!itemId) return false;
  const item = getItem(itemId);
  return Boolean(
    item && item.source === 'salvage' && item.route === zoneId && item.tier === 'base'
  );
}

export function getSalvageBaseItems(zoneId: SalvageZoneId): ItemDef[] {
  return ITEMS.filter(
    (item) => item.source === 'salvage' && item.route === zoneId && item.tier === 'base'
  );
}

export function getSalvageBaseItemCount(zoneId: SalvageZoneId): number {
  return getSalvageBaseItems(zoneId).length;
}

export function getDiscoveredSalvageBaseItems(
  state: GameState,
  zoneId: SalvageZoneId
): ItemDef[] {
  return getSalvageBaseItems(zoneId).filter((item) => Boolean(state.salvageDiscovered?.[item.id]));
}

export function getCurrentSalvageDispatchCost(state: GameState, zoneId: SalvageZoneId): number {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return 0;
  const mult = isNewsEffectActive(state)
    ? (getCurrentNews(state).salvageCostMultiplier ?? 1)
    : 1;
  return Math.max(1, Math.round(zone.dispatchCost * mult));
}

export function getAutoProducerPrice(id: AutoProducerId, _count = 0): number {
  const producer = getAutoProducer(id);
  if (!producer) return 0;
  return producer.baseCost;
}

export function getAutoProducerMaxCount(state: GameState, id: AutoProducerId): number {
  const producer = getAutoProducer(id);
  if (!producer) return 0;
  if (!state.debtCleared && producer.maxCountWhileInDebt !== undefined) {
    return producer.maxCountWhileInDebt;
  }
  return producer.maxCount;
}

export function isAutoProducerUnlocked(state: GameState, id: AutoProducerId): boolean {
  const producer = getAutoProducer(id);
  if (!producer) return false;
  return state.gateStage >= producer.requiredGateStage;
}

export function isFacilityLevelUnlocked(
  state: GameState,
  facilityId: FacilityId,
  nextLv: number
): boolean {
  const facility = getFacility(facilityId);
  if (!facility) return false;
  if (!Number.isInteger(nextLv) || nextLv < 1 || nextLv > facility.costs.length) return false;
  if (facility.requiresDebtCleared && !state.debtCleared) return false;
  const reqStage = facility.requiredGateStageByLevel?.[nextLv - 1] ?? 0;
  return state.gateStage >= reqStage;
}

// ===========================================================================
// 星間ゲート修復・進捗
// ===========================================================================

function getMatchingItemsForPool(
  part: Extract<GatePartRequirement, { kind: 'pool' }>
): ItemDef[] {
  return ITEMS.filter(
    (item) =>
      part.routes.includes(item.route) &&
      part.tiers.includes(item.tier) &&
      (part.genre === undefined || item.genre === part.genre)
  );
}

export function getGatePartRequirementStatus(
  state: GameState,
  stage: Exclude<GateStage, 0>
): GatePartStatus[] {
  const stageDef = GATE_STAGES.find((entry) => entry.stage === stage);
  if (!stageDef) return [];

  const isCurrentTargetStage = state.debtCleared && state.gateStage < 5 && stage === state.gateStage + 1;

  return stageDef.parts.map((part, index) => {
    const rawDelivered = isCurrentTargetStage ? (state.gateRepair?.partsDelivered?.[index] ?? 0) : 0;
    const delivered = Math.max(
      0,
      Math.min(part.qty, Math.floor(Number.isFinite(rawDelivered) ? rawDelivered : 0))
    );
    const matchingItemIds =
      part.kind === 'specific' ? [part.itemId] : getMatchingItemsForPool(part).map((item) => item.id);
    let owned = 0;
    for (const itemId of matchingItemIds) {
      owned += getTotalOwnedCount(state, itemId);
    }
    const remaining = Math.max(0, part.qty - delivered);
    const deliverable = Math.min(owned, remaining);
    const current = delivered + owned;
    const deliveredComplete = delivered >= part.qty;
    const fulfilled = current >= part.qty;

    return {
      index,
      requirement: part,
      label: part.label,
      delivered,
      owned,
      current,
      required: part.qty,
      remaining,
      deliverable,
      deliveredComplete,
      fulfilled,
      matchingItemIds,
    };
  });
}

export interface DebtDeadlineStatus {
  readonly dueDay: number;
  readonly isOverdue: boolean;
  readonly daysRemaining: number;
}

export function getDebtDeadlineStatus(state: GameState): DebtDeadlineStatus {
  return {
    dueDay: state.debtDueDay,
    isOverdue: !state.debtCleared && state.debt > 0 && state.day > state.debtDueDay,
    daysRemaining: Math.max(0, state.debtDueDay - state.day),
  };
}

export function getEarlyRepayBonusTp(
  repaidDay: number,
  dueDay: number = DEBT_CONFIG.dueDay
): number {
  if (repaidDay > dueDay) return 0;
  const daysRemaining = dueDay - repaidDay;
  for (const tier of DEBT_CONFIG.earlyRepayBonusTiers) {
    if (daysRemaining >= tier.minDaysRemaining) {
      return tier.bonusTp;
    }
  }
  return 0;
}

export function getGatePartialPayStep(requiredCredits: number): number {
  return Math.max(1000, Math.round(requiredCredits * GATE_CONFIG.partialPayRatio));
}

export function getGateRepairProgress(state: GameState): GateRepairProgressInfo {
  if (!state.debtCleared && state.debt > 0) {
    const pct = Math.min(
      100,
      Math.max(0, Math.round(((DEBT_CONFIG.total - state.debt) / DEBT_CONFIG.total) * 100))
    );
    const { dueDay, isOverdue, daysRemaining } = getDebtDeadlineStatus(state);
    const overduePct = Math.round(DEBT_CONFIG.overdueDeductionRate * 100);
    const interestPct = Math.round(DEBT_CONFIG.overdueInterestRate * 100);
    const interestCap = DEBT_CONFIG.overdueInterestDailyCap.toLocaleString();
    const canFullRepay = state.cr >= state.debt;
    const ready = state.cr >= Math.min(DEBT_CONFIG.partialRepayStep, state.debt);
    const canShowRepayCallout =
      !canFullRepay &&
      state.debt === DEBT_CONFIG.total &&
      state.day >= DEBT_CONFIG.repayCalloutMinDay &&
      state.cr >= Math.min(DEBT_CONFIG.partialRepayStep, state.debt) + DEBT_CONFIG.repayCalloutBuffer;
    const callout = canFullRepay
      ? '完済可能!'
      : isOverdue
        ? '期日超過中'
        : canShowRepayCallout
          ? '返済可能'
          : null;
    const calloutTone =
      canFullRepay || isOverdue ? 'default' : canShowRepayCallout ? 'subtle' : null;
    const summary = isOverdue
      ? `借金残 ${state.debt.toLocaleString()}CR（期日超過中・売上${overduePct}%自動天引き＋日利${interestPct}%・上限${interestCap}CRの延滞利息）`
      : `借金残 ${state.debt.toLocaleString()}CR（返済期日：Day ${dueDay} / 残り${daysRemaining}日）`;

    return {
      mode: 'debt',
      pct,
      ready,
      badge: '借金返済',
      summary,
      callout,
      calloutTone,
      gateStage: 0,
      nextStage: null,
      requiredCredits: state.debt,
      creditsPaidAmount: 0,
      creditsPaid: false,
      remainingCredits: state.debt,
      creditsReady: canFullRepay,
      parts: [],
      partsReady: true,
    };
  }

  if (state.gateStage >= 5) {
    const disc = getDiscoveredCount(state);
    return {
      mode: 'complete',
      pct: 100,
      ready: false,
      badge: 'GATE 100%',
      summary: `図鑑 ${disc}/${ITEMS.length}`,
      callout: null,
      calloutTone: null,
      gateStage: 5,
      nextStage: null,
      requiredCredits: 0,
      creditsPaidAmount: 0,
      creditsPaid: false,
      remainingCredits: 0,
      creditsReady: true,
      parts: [],
      partsReady: true,
    };
  }

  const currentPct = state.gateStage * 20;
  const nextStageNum = (state.gateStage + 1) as Exclude<GateStage, 0>;
  const nextStage = GATE_STAGES.find((entry) => entry.stage === nextStageNum) ?? null;
  const parts = getGatePartRequirementStatus(state, nextStageNum);
  const partsReady = parts.every((part) => part.fulfilled);
  const hasDeliverableParts = parts.some((part) => part.deliverable > 0);
  const requiredCredits = nextStage?.cost ?? 0;
  const creditsPaidAmount = Math.max(
    0,
    Math.min(requiredCredits, Math.floor(state.gateRepair?.creditsPaid ?? 0))
  );
  const creditsPaid = creditsPaidAmount >= requiredCredits;
  const remainingCredits = Math.max(0, requiredCredits - creditsPaidAmount);
  const creditsReady = creditsPaid || state.cr >= remainingCredits;
  const ready = Boolean(nextStage) && creditsReady && partsReady;
  const callout = ready ? '修復可能!' : hasDeliverableParts ? '納品可能' : null;
  const calloutTone = ready ? 'default' : hasDeliverableParts ? 'subtle' : null;

  return {
    mode: 'gate',
    pct: currentPct,
    ready,
    badge: `GATE ${currentPct}%`,
    summary: nextStage
      ? ready
        ? `${nextStage.name} 修復可能!`
        : `次: ${nextStage.name} (${nextStage.repairPercent}%)`
      : 'ゲート修復',
    callout,
    calloutTone,
    gateStage: state.gateStage,
    nextStage,
    requiredCredits,
    creditsPaidAmount,
    creditsPaid,
    remainingCredits,
    creditsReady,
    parts,
    partsReady,
  };
}

export function canRepairGateStage(state: GameState): boolean {
  const progress = getGateRepairProgress(state);
  return progress.mode === 'gate' && progress.ready;
}

const rebuildParentByTargetId = new Map<string, ItemDef>();
for (const item of ITEMS) {
  if (!item.rebuild) continue;
  if (!rebuildParentByTargetId.has(item.rebuild.to)) {
    rebuildParentByTargetId.set(item.rebuild.to, item);
  }
  for (const mutId of item.rebuild.mutationIds ?? []) {
    if (!rebuildParentByTargetId.has(mutId)) {
      rebuildParentByTargetId.set(mutId, item);
    }
  }
}

export function getRootBaseItemForGatePart(itemId: string): ItemDef | null {
  let current = getItem(itemId);
  if (!current) return null;
  const visited = new Set<string>([current.id]);
  while (true) {
    const parent = rebuildParentByTargetId.get(current.id);
    if (!parent || visited.has(parent.id)) {
      return current;
    }
    visited.add(parent.id);
    current = parent;
  }
}

function getGatePartRootSourceLabel(item: ItemDef): string {
  if (item.source === 'shop') {
    return SHOP_CONFIG.find((shop) => shop.id === item.shopId)?.name ?? '常設店舗';
  }
  if (item.source === 'salvage') {
    if (item.route === 'f1' || item.route === 'f2' || item.route === 'f3') {
      return `サルベージ（${SALVAGE_CONFIG.zones[item.route].name}）`;
    }
    return 'サルベージ';
  }
  if (item.source === 'trader') {
    const route: TraderRoute = item.route === 'e2' ? 'e2' : 'e1';
    return `定期行商（${getTraderRouteLabel(route)}）`;
  }
  if (item.source === 'producer') {
    const producer = AUTO_PRODUCERS.find((entry) => entry.outputItemIds.includes(item.id));
    return producer ? `自動生産（${producer.name}）` : '自動生産ユニット';
  }
  if (item.source === 'byproduct') {
    return '失敗副産物 / 回収ドローン';
  }
  return 'リビルド';
}

export function getUndiscoveredGatePartSourceHints(state: GameState): string[] {
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate') return [];

  const hints = new Set<string>();
  for (const part of progress.parts) {
    if (part.deliveredComplete || part.remaining <= 0) continue;
    for (const itemId of part.matchingItemIds) {
      const rootItem = getRootBaseItemForGatePart(itemId);
      if (!rootItem || state.disc[rootItem.id]) continue;
      hints.add(getGatePartRootSourceLabel(rootItem));
    }
  }
  return [...hints];
}

// ===========================================================================
// 営業シミュレーション・看板名称・銀河ニュース
// ===========================================================================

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

export function getCurrentPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  return Math.round(item.sellPrice * getNewsPriceMultiplier(state, item.genre));
}

export function getNewsDemandMultiplier(state: GameState, genreId: GenreId): number {
  if (!isNewsEffectActive(state)) return 1;
  return getCurrentNews(state).demandMultipliers[genreId] ?? 1;
}

export function getTurnover(state: GameState, genreId: GenreId): number {
  return getNewsDemandMultiplier(state, genreId);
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

export function getBustleCustomerMultiplier(state: GameState): number {
  return 1 + (getBustle(state) / BUSTLE_CONFIG.bustleMax) * BUSTLE_CONFIG.bustleMaxCustomerBonus;
}

export function getBustleBuyProbBonus(state: GameState): number {
  return (getBustle(state) / BUSTLE_CONFIG.bustleMax) * BUSTLE_CONFIG.bustleMaxBuyProbBonus;
}

export function getBaseCustomerCount(state: GameState): number {
  const repBonus =
    (state.tpLv.techReputation || 0) * (getTpUpgrade('techReputation')?.effectPerLevel ?? 1);
  const base = MARKET_CONFIG.baseCustomers + repBonus;
  const mktMult = 1 + (state.lv.mkt || 0) * MARKET_CONFIG.marketingCustomerBonusPerLv;
  const gateMult = state.gateStage >= 1 ? 1 + MARKET_CONFIG.gateStage1CustomerBonus : 1;
  return (
    base *
    mktMult *
    gateMult *
    getBustleCustomerMultiplier(state) *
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

  const prefix = state.end || state.gateStage >= 5 ? '星間玄関口・' : '';
  return `${prefix}${baseName}`;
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
